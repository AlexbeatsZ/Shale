import { spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const cli = '/Library/Application Support/org.pqrs/Karabiner-Elements/bin/karabiner_cli';

// One ordered pipe keeps rapid Esc/i transitions in order. Only a configuration
// that explicitly consumes the variable opts in. No key events or text cross it.
export function karabinerVim(home: string) {
  let desired = false, closed = false, enabled = false;
  let child: ReturnType<typeof spawn> | undefined;
  const send = () => {
    if (!enabled || closed) return;
    if (!child) {
      const proc = child = spawn(cli, ['--set-variables-from-stdin'], { stdio: ['pipe', 'ignore', 'ignore'] });
      const reset = () => { if (child === proc) child = undefined; };
      proc.on('error', reset);
      proc.stdin.on('error', reset);
      proc.once('close', reset);
    }
    child.stdin?.write(JSON.stringify({ shale_vim_command: Number(desired) }) + '\n');
  };
  void readFile(path.join(home, '.config/karabiner/karabiner.json'), 'utf8').then(config => {
    enabled = config.includes('"shale_vim_command"');
    send();
  }, () => {});
  return {
    set(value: boolean) { desired = value; send(); },
    close() {
      closed = true;
      child?.stdin?.end('{"shale_vim_command":0}\n');
    },
  };
}

// The hotkey script verifies both the foreground executable and its PID.
// Keep writes ordered even when Escape and i arrive in the same event loop turn.
export function windowsVim(directory: string) {
  const file = path.join(directory, 'vim-command');
  let last: boolean | undefined;
  function set(command: boolean) {
    if (last === command) return;
    try {
      if (command) writeFileSync(file, String(process.pid));
      else rmSync(file, { force: true });
      last = command;
    } catch { last = undefined; }
  }
  set(false);
  return { set, close: () => set(false) };
}
