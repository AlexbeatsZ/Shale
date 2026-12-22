import { promises as fs } from 'node:fs';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const commonExecutables = [
  process.env.SHALE_SOFFICE,
  '/Applications/LibreOffice.app/Contents/MacOS/soffice',
  '/Applications/LibreOfficeDev.app/Contents/MacOS/soffice',
  path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/bin/override/soffice'),
].filter((value): value is string => !!value);

async function executable(): Promise<string | undefined> {
  for (const candidate of commonExecutables) {
    try { if ((await fs.stat(candidate)).isFile()) return candidate; } catch { /* try the next installation */ }
  }
  return undefined;
}

function run(command: string, args: string[], signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const onAbort = () => { child.kill('SIGTERM'); reject(signal.reason); };
    signal.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', chunk => { output += String(chunk); });
    child.stderr.on('data', chunk => { output += String(chunk); });
    child.once('error', error => { signal.removeEventListener('abort', onAbort); reject(error); });
    child.once('exit', code => {
      signal.removeEventListener('abort', onAbort);
      if (code === 0) resolve();
      else reject(Error(`LibreOffice 转换失败${output.trim() ? `：${output.trim().slice(-500)}` : ''}`));
    });
  });
}

/** Convert legacy binary PowerPoint files through LibreOffice when available.
 * The browser parser remains the fallback for installations without LibreOffice.
 */
export async function convertLegacyPpt(file: string, signal: AbortSignal): Promise<Uint8Array | undefined> {
  if (!/\.ppt$/i.test(file)) return undefined;
  const command = await executable();
  if (!command) return undefined;
  signal.throwIfAborted();
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'shale-ppt-'));
  const profile = path.join(folder, 'profile');
  try {
    await fs.mkdir(profile);
    await run(command, [
      '--headless', '--nologo', '--nodefault', '--nofirststartwizard',
      `-env:UserInstallation=${new URL(`file://${profile}/`).toString()}`,
      '--convert-to', 'pdf:impress_pdf_Export', '--outdir', folder, file,
    ], signal);
    const output = path.join(folder, path.basename(file, path.extname(file)) + '.pdf');
    const bytes = await fs.readFile(output);
    if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw Error('LibreOffice 没有生成有效的 PDF。');
    return new Uint8Array(bytes);
  } finally { await fs.rm(folder, { recursive: true, force: true }); }
}

