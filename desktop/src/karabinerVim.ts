import { spawn } from 'node:child_process';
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
