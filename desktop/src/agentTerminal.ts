import { spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { homedir } from 'node:os';
import path from 'node:path';
import { workspacePaths } from './agentWorkspace';
import type { Context } from './agentTools';

const windows = process.platform === 'win32';
const system = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
const sessions = new WeakMap<AbortSignal, Map<number, ReturnType<typeof start>>>();
interface Wait { yield_time_ms?: number; max_output_tokens?: number }
interface Command extends Wait { cmd: string; timeout_ms?: number }
interface Input extends Wait { session_id: number; chars: string }

function start(ctx: Context, cwd: string, local: boolean, { cmd, timeout_ms }: Command) {
  const shell = windows ? path.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe') : process.env.SHELL || '/bin/sh';
  const argv = windows ? ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', cmd] : ['-c', cmd];
  const { work, outputs } = workspacePaths(ctx);
  const env: NodeJS.ProcessEnv = { ...process.env, SHALE_VAULT: ctx.root, SHALE_WORK: work, SHALE_OUTPUTS: outputs };
  // Never inherit another instance's address from a parent shell.
  delete env.SHALE_OPERATIONS_URL;
  if (ctx.operationsUrl && /^http:\/\/127\.0\.0\.1:\d+\/api\/operations\/call$/.test(ctx.operationsUrl))
    env.SHALE_OPERATIONS_URL = ctx.operationsUrl;
  if (local) Object.assign(env, {
    TMPDIR: cwd, TMP: cwd, TEMP: cwd, UV_PROJECT_ENVIRONMENT: path.join(cwd, '.venv'),
    MPLCONFIGDIR: path.join(cwd, '.cache', 'matplotlib'), PYTHONPYCACHEPREFIX: path.join(cwd, '.cache', 'pycache'),
  });
  if (!windows) env.PATH = [env.PATH, path.join(homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].filter(Boolean).join(':');
  const child = spawn(shell, argv, { cwd, env, windowsHide: true, detached: !windows, stdio: 'pipe' });
  let output = '', truncated = false, timedOut = false, ended = false, stopping = false;
  let error: Error | undefined;
  let exitCode: number | null = null, exitSignal: NodeJS.Signals | null = null;
  const collect = (chunk: string) => {
    const room = 65536 - output.length;
    output += chunk.slice(0, room);
    if (chunk.length > room) truncated = true;
  };
  child.stdout.setEncoding('utf8').on('data', collect);
  child.stderr.setEncoding('utf8').on('data', collect);
  child.on('error', e => { error = e; });
  child.stdin.on('error', e => { if (!stopping) error = e; });
  const stop = () => {
    if (ended || stopping || !child.pid) return;
    stopping = true;
    if (windows) {
      spawn(path.join(system, 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'],
        { windowsHide: true, stdio: 'ignore' }).once('error', () => child.kill())
        .once('exit', code => { if (code) child.kill(); });
    } else {
      try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill(); }
    }
    child.stdin.destroy();
    child.stdout.destroy();
    child.stderr.destroy();
  };
  const timeout = timeout_ms && setTimeout(() => { timedOut = true; stop(); }, timeout_ms);
  const closed = new Promise<void>(done => child.once('close', (code, signal) => {
    if (timeout) clearTimeout(timeout);
    exitCode = code;
    exitSignal = signal;
    ended = true;
    done();
  }));
  async function poll(chars: string, { yield_time_ms = 1000, max_output_tokens = 4096 }: Wait) {
    if (!ended && chars) {
      if (chars === '\u0003') stop();
      else if (chars === '\u0004') child.stdin.end();
      else if (!child.stdin.writable) throw Error('本次命令的输入流已关闭。');
      else child.stdin.write(chars);
    }
    if (!ended && yield_time_ms) {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([closed, new Promise<void>(done => { timer = setTimeout(done, yield_time_ms); })]);
      clearTimeout(timer);
    }
    ctx.signal.throwIfAborted();
    if (error) throw error;
    // Snapshot first. Any output received while tokenizing belongs to the next poll.
    const text = output, clipped = truncated, finished = ended;
    output = '';
    truncated = false;
    const result = { exit_code: exitCode, signal: exitSignal, timedOut, output: text, truncated: clipped };
    if (Buffer.byteLength(text) > max_output_tokens) {
      const { encode, decode } = await import('gpt-tokenizer/encoding/o200k_base');
      const tokens = encode(text, { disallowedSpecial: new Set<string>() });
      if (tokens.length > max_output_tokens) {
        result.output = decode(tokens.slice(0, max_output_tokens));
        result.truncated = true;
      }
    }
    ctx.signal.throwIfAborted();
    return { finished, result };
  }
  return { cmd, poll, close() { stop(); return closed; } };
}

export async function closeTerminals(signal: AbortSignal) {
  const group = sessions.get(signal);
  if (!group) return;
  await Promise.all([...group.values()].map(s => s.close()));
  sessions.delete(signal);
}

export async function runTerminal(ctx: Context, cwd: string, local: boolean, args: Command) {
  ctx.signal.throwIfAborted();
  let group = sessions.get(ctx.signal);
  if (!group) {
    sessions.set(ctx.signal, group = new Map());
    ctx.signal.addEventListener('abort', () => { void closeTerminals(ctx.signal); }, { once: true });
  }
  let id: number;
  do { id = randomInt(10000, 1000000000); } while (group.has(id));
  group.set(id, start(ctx, cwd, local, args));
  return continueTerminal(ctx, { ...args, session_id: id, chars: '' });
}

export async function continueTerminal(ctx: Context, args: Input) {
  const group = sessions.get(ctx.signal);
  const session = group?.get(args.session_id);
  if (!group || !session) throw Error('终端会话不存在或已结束。');
  if (args.chars && ctx.mode === 'ask' &&
      !await ctx.approve('向命令发送输入\n' + session.cmd + '\n输入 ' + JSON.stringify(args.chars)))
    throw Error('未获授权，未发送输入。');
  ctx.signal.throwIfAborted();
  try {
    const { result, finished } = await session.poll(args.chars, args);
    if (!finished) return { session_id: args.session_id, ...result };
    group.delete(args.session_id);
    return result;
  } catch (e) {
    await session.close();
    group.delete(args.session_id);
    throw e;
  }
}
