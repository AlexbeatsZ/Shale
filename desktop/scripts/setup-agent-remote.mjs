import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

export async function setupRemote({ profile, origin, port = '18749', vault, plus, root }) {
  const hash = input => createHash('sha256').update(input).digest('base64url');
  if (origin) {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:' || parsed.origin !== origin)
      throw Error('Supply the exact HTTPS origin without a path.');
  }
  if (!Number.isInteger(+port) || +port < 1024 || +port > 65535)
    throw Error('Supply a valid loopback port.');
  const dir = path.join(profile, 'agent-remote');
  const raw = vault ?? JSON.parse(await fs.readFile(path.join(profile, 'server-data/settings.json'), 'utf8')).vault.path;
  const name = path.resolve(raw);
  if (!(await fs.stat(name)).isDirectory()) throw Error('Vault missing');
  const settings = { enabled: true, ...(origin ? { origin } : {}), port: +port, vault: hash(process.platform === 'win32' ? name.toLowerCase() : name) };
  const manifest = path.join(dir, 'extensions', 'codex_plus');
  const write = (file, data) => fs.writeFile(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  if (plus) {
    const entry = path.resolve(plus, 'local-tools/dist/cli.js');
    await fs.access(entry);
    const info = { command: process.execPath, args: [entry, '--stdio', '--root', root ?? homedir()],
      env: { PATH: [path.dirname(process.execPath), '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(path.delimiter) },
      label: 'codex-plus', cwd: path.dirname(entry) };
    settings.plusFingerprint = hash(JSON.stringify(info));
    await fs.mkdir(manifest, { recursive: true, mode: 0o700 });
    await write(path.join(manifest, 'tool.json'), info);
  }
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await write(path.join(dir, 'config.json'), settings);
  return settings;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { profile: { type: 'string' }, origin: { type: 'string' },
    port: { type: 'string' }, plus: { type: 'string' } } });
  if (!values.profile) throw Error('Supply --profile and optionally --origin, --plus, --port.');
  const settings = await setupRemote(values);
  console.log('Configured ' + (settings.origin ? settings.origin + '/mcp and ' : '') + 'http://127.0.0.1:' + settings.port + '/mcp. Restart Shale to activate.');
}
