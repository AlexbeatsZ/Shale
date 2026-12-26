import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';

const executable = '/Applications/Mojian.app/Contents/MacOS/Mojian';
const maxBytes = 64 * 1024 * 1024;

/** Reuse the installed Mojian application's renderer without writing any files.
 * The caller must enforce the existing machine-read permissions first (the
 * renderer resolves page-owned assets outside the selected file).
 */
export async function convertMojian(file: string, signal: AbortSignal): Promise<Uint8Array> {
  signal.throwIfAborted();
  if (process.platform !== 'darwin') throw Error('墨笺原生笔记阅读目前需要 Mac 上安装的墨笺。');
  if (!(await fs.stat(executable).catch(() => undefined))?.isFile()) {
    throw Error('未找到已安装的墨笺，请安装支持只读 PDF 导出的版本。');
  }
  // The old binary opened its normal UI for unknown arguments. Check a
  // capability marker before launching it, rather than probing it by execution.
  const plist = await fs.readFile('/Applications/Mojian.app/Contents/Info.plist', 'utf8').catch(() => '');
  if (!/<key>MojianReadOnlyPagePDF<\/key>\s*<true\s*\/>/.test(plist)) {
    throw Error('当前墨笺版本不支持只读页面导出，请更新墨笺。');
  }
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    execFile(executable, ['--export-page-pdf', file], {
      encoding: 'buffer', maxBuffer: maxBytes, timeout: 120_000, signal,
    }, (error, stdout, stderr) => {
      if (signal.aborted) { reject(signal.reason); return; }
      if (error) {
        reject(Error('墨笺页面导出失败：' + (stderr.toString().trim().slice(-500) || error.message)));
        return;
      }
      if (!stdout.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
        reject(Error('墨笺未返回有效的 PDF，请更新到支持只读导出的版本。'));
        return;
      }
      resolve(new Uint8Array(stdout));
    });
  });
}
