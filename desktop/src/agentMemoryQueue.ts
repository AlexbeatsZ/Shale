import { dialog, shell, type BrowserWindow } from 'electron';
import { promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { MemorySources } from './agentMemorySources';
import { projectName } from './agentFolders';
import { agentVault, MEMORY_DIR } from './agentPrompts';
import { eligible, ensureFolder, maintain, type Exchange, type MemoryInfer } from './agentMemory';
import type { AgentAccess, AgentTurn } from './agentTypes';
import { createAgentSecureStorage, type AgentSecureStorage } from './agentSecureStorage';

type Policy = Pick<AgentAccess, 'memory' | 'mode'>;
type Job = Exchange & { page: string; folder: string; project?: string; model: string; account: string };
export type MemoryWork = (infer: MemoryInfer, signal: AbortSignal) => Promise<void>;
interface Host {
  sources(key: string): MemorySources;
  read(key: string): Promise<Policy>;
  busy(): boolean;
  run(win: BrowserWindow, turn: AgentTurn, page: string, work: MemoryWork): Promise<unknown>;
}
const writable = (p: Policy) => p.memory === 'auto' && (p.mode === 'full' || p.mode === 'ask');
const valid = /^msg-u-[a-f0-9]{32}$/;
const idle = 90000;

async function atomicWrite(file: string, data: string) {
  const temp = file + '.' + randomUUID();
  try {
    await fs.writeFile(temp, data, { mode: 0o600, flag: 'wx' });
    await fs.rename(temp, file);
  } finally { await fs.rm(temp, { force: true }); }
}

export function memoryQueue(root: string, dataDir: string, host: Host, secureStorage: AgentSecureStorage = createAgentSecureStorage()) {
  const tickets = new Map<string, { owner: number; job: Job }>();
  const timers = new Map<string, NodeJS.Timeout>();
  const running = new Set<string>(), initialized = new Set<string>();
  const status = new Map<string, string>();
  const generation = new Map<string, number>();
  const dir = (key: string) => path.join(root, 'memory-jobs', key);
  function offer(owner: number, turn: AgentTurn, page: string, folder: string, answer: string) {
    const question = turn.skillQuestion;
    if (!folder || !question || !turn.pagePath || !eligible(question)) return;
    const project = projectName(folder, turn.pagePath);
    if (!project && path.posix.dirname(turn.pagePath) !== folder) return;
    const date = new Date().toLocaleDateString('sv-SE');
    tickets.set(turn.id, { owner, job: { id: '', page, date, folder, project, model: turn.model, account: turn.account,
      question: question.slice(0, 2400), answer: answer.slice(0, 2400) } });
    setTimeout(() => tickets.delete(turn.id), 120000).unref();
  }
  async function saved(win: BrowserWindow, turn: string, id: string) {
    const ticket = tickets.get(turn);
    if (!ticket || ticket.owner !== win.id || typeof id !== 'string' || !valid.test(id)) return;
    tickets.delete(turn);
    const job = { ...ticket.job, id }, key = job.page.split('.')[0], epoch = generation.get(key);
    try {
      const data = await secureStorage.encrypt(JSON.stringify(job));
      await fs.mkdir(dir(key), { recursive: true, mode: 0o700 });
      if (generation.get(key) !== epoch || !writable(await host.read(key))) return;
      const target = path.join(dir(key), id);
      await fs.writeFile(target, data, { mode: 0o600, flag: 'wx' });
      if (generation.get(key) !== epoch) return fs.rm(target, { force: true });
      status.delete(key);
      schedule(win, key);
    } catch { status.set(key, '未能保存待整理记录'); }
  }
  async function list(key: string) {
    const names = await fs.readdir(dir(key)).catch(e => { if (e.code !== 'ENOENT') throw e; return [] as string[]; });
    const rows = [];
    for (const id of names.filter(name => valid.test(name))) {
      const file = path.join(dir(key), id);
      const stat = await fs.lstat(file).catch(() => undefined);
      if (!stat?.isFile() || stat.nlink !== 1) continue;
      if (Date.now() - stat.mtimeMs > 7 * 86400000) await fs.rm(file, { force: true });
      else rows.push({ id, file, time: stat.mtimeMs });
    }
    return rows.sort((a, b) => a.time - b.time);
  }
  function schedule(win: BrowserWindow, key: string) {
    clearTimeout(timers.get(key));
    timers.set(key, setTimeout(() => {
      timers.delete(key);
      if (!win.isDestroyed()) void drain(win, key);
      else initialized.delete(key);
    }, idle).unref());
  }
  function wake(win: BrowserWindow, key: string) {
    if (!initialized.has(key)) { initialized.add(key); schedule(win, key); }
  }
  async function reset(key: string) {
    generation.set(key, (generation.get(key) ?? 0) + 1);
    clearTimeout(timers.get(key));
    status.delete(key);
    for (const [id, ticket] of tickets) if (ticket.job.page.startsWith(key + '.')) tickets.delete(id);
    if (!writable(await host.read(key))) {
      for (const { file } of await list(key)) await fs.rm(file, { force: true });
    } else initialized.delete(key);
  }
  async function drain(win: BrowserWindow, key: string) {
    if (running.has(key)) return;
    if (host.busy()) { status.set(key, '将在空闲时整理'); schedule(win, key); return; }
    clearTimeout(timers.get(key));
    const epoch = generation.get(key);
    running.add(key);
    status.delete(key);
    try {
      const location = await agentVault(dataDir, key);
      const policy = await host.read(key);
      if (!writable(policy) || !location.folder) return;
      const rows = await list(key), batch: Job[] = [];
      for (const row of rows) {
        const stored = await secureStorage.decrypt(await fs.readFile(row.file, 'utf8'));
        if (stored.legacy) {
          const migrated = await secureStorage.encrypt(stored.result);
          if ((await secureStorage.decrypt(migrated)).result !== stored.result) throw Error('记忆记录迁移校验失败');
          await atomicWrite(row.file, migrated);
        }
        const job: Job = JSON.parse(stored.result);
        if (job.id !== row.id || !job.page.startsWith(key + '.') || job.folder !== location.folder) {
          await fs.rm(row.file, { force: true }); continue;
        }
        const first = batch[0];
        if (first && (job.account !== first.account || job.model !== first.model || job.project !== first.project)) break;
        batch.push(job);
        if (batch.length >= 4) break;
      }
      if (!batch.length || generation.get(key) !== epoch) return;
      if (host.busy()) { schedule(win, key); return; }
      const { page, account, model, project } = batch[0];
      const turn = { id: randomUUID(), account, model, effort: '', messages: [{ role: 'user' as const, text: '' }] };
      await host.run(win, turn, page, async (infer, signal) => {
        async function check() {
          signal.throwIfAborted();
          const current = await agentVault(dataDir, key), now = await host.read(key);
          if (current.root !== location.root || current.folder !== location.folder || !writable(now) ||
              now.mode !== policy.mode || epoch !== generation.get(key)) throw Error('记忆设置已变更。');
          signal.throwIfAborted();
        }
        await check();
        const turns = batch.map(({ id, question, answer, date }) => ({ id, question, answer, date }));
        const message = await maintain(location, project, turns, infer, check, async detail =>
          policy.mode === 'full' || (await dialog.showMessageBox(win, {
            type: 'question', message: '将这些变更保存到长期记忆？', detail, signal,
            buttons: ['跳过', '保存'], defaultId: 0, cancelId: 0,
          })).response === 1, host.sources(key));
        await check();
        status.set(key, message);
      });
      for (const job of batch) await fs.rm(path.join(dir(key), job.id), { force: true });
      if ((await list(key)).length) schedule(win, key);
    } catch (e) {
      if (generation.get(key) === epoch) {
        if (e instanceof Error && e.name === 'AbortError') schedule(win, key);
        else status.set(key, '本次整理未完成，可重试。请检查模型、提示词和记忆文件');
      }
    } finally { running.delete(key); }
  }
  async function action(win: BrowserWindow, key: string, request: string) {
    const { root, folder } = await agentVault(dataDir, key);
    if (!folder) return { pending: 0, running: false, message: '请先设置学习对话文件夹' };
    if (request === 'open') {
      if (await shell.openPath(await ensureFolder(root, folder + '/' + MEMORY_DIR))) throw Error('无法打开记忆目录。');
    } else if (request === 'run') void drain(win, key);
    else if (request !== 'status') throw Error('无效的记忆操作。');
    return { pending: (await list(key)).length, running: running.has(key), message: status.get(key) ?? '' };
  }
  return { offer, saved, wake, reset, action };
}
