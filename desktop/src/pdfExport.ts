import { app, BrowserWindow, dialog } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';

const MAX_PDF_HTML_BYTES = 64 * 1024 * 1024;
const RENDER_TIMEOUT_MS = 20_000;

export interface PdfExportRequest {
  html: string;
  defaultFilename: string;
  backgroundColor?: string;
}

export interface PdfExportResult {
  canceled?: boolean;
  savedPath?: string;
}

let lastExportDir: string | undefined;

export function sanitizePdfFilename(raw: string): string {
  const leaf = raw.split(/[\\/]/).pop() ?? '';
  const stem = leaf
    .replace(/\.(?:md|markdown|pdf)$/i, '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');
  const safe = !stem || stem === '.' || stem === '..' ? 'Shale' : stem.slice(0, 180);
  return `${safe}.pdf`;
}

export function validatePdfExportRequest(input: unknown): PdfExportRequest {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('PDF 导出参数无效');
  }
  const value = input as Record<string, unknown>;
  if (typeof value.html !== 'string' || !value.html.trim()) {
    throw new Error('缺少可导出的文档内容');
  }
  if (Buffer.byteLength(value.html, 'utf8') > MAX_PDF_HTML_BYTES) {
    throw new Error('导出文档体积过大（超过 64 MiB）');
  }
  const defaultFilename = typeof value.defaultFilename === 'string' && value.defaultFilename.trim()
    ? sanitizePdfFilename(value.defaultFilename)
    : 'Shale.pdf';
  const backgroundColor = typeof value.backgroundColor === 'string' && /^#[0-9a-f]{6}$/i.test(value.backgroundColor.trim())
    ? value.backgroundColor.trim().toLowerCase()
    : undefined;
  return { html: value.html, defaultFilename, backgroundColor };
}

export async function exportHtmlToPdf(options: {
  parent: BrowserWindow | null;
  serverUrl: string;
  request: unknown;
}): Promise<PdfExportResult> {
  const { html, defaultFilename, backgroundColor } = validatePdfExportRequest(options.request);
  const baseDir = lastExportDir ?? app.getPath('documents');
  const saveOptions: Electron.SaveDialogOptions = {
    title: '导出为 PDF',
    defaultPath: path.join(baseDir, defaultFilename),
    buttonLabel: '导出',
    filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
    properties: ['createDirectory', 'showOverwriteConfirmation'],
  };
  const picked = options.parent && !options.parent.isDestroyed()
    ? await dialog.showSaveDialog(options.parent, saveOptions)
    : await dialog.showSaveDialog(saveOptions);
  if (picked.canceled || !picked.filePath) return { canceled: true };

  const outputPath = /\.pdf$/i.test(picked.filePath) ? picked.filePath : `${picked.filePath}.pdf`;
  lastExportDir = path.dirname(outputPath);

  const printWindow = new BrowserWindow({
    show: false,
    width: 840,
    height: 1120,
    backgroundColor: backgroundColor ?? '#ffffff',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  try {
    const contents = printWindow.webContents;
    contents.setUserAgent(`${contents.getUserAgent()} ShaleDesktop`);
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const allowedOrigin = new URL(options.serverUrl).origin;
    contents.on('will-navigate', (event, url) => {
      try {
        if (new URL(url).origin !== allowedOrigin) event.preventDefault();
      } catch {
        event.preventDefault();
      }
    });

    await printWindow.loadURL(`${options.serverUrl}/__print-host`);

    await contents.executeJavaScript(`(async () => {
      const html = ${JSON.stringify(html)};
      document.open();
      document.write(html);
      document.close();
      const deadline = Date.now() + ${RENDER_TIMEOUT_MS};
      const remaining = () => Math.max(50, deadline - Date.now());
      const withTimeout = work => Promise.race([
        work,
        new Promise((_, reject) => setTimeout(() => reject(new Error('PDF 导出资源加载超时')), remaining())),
      ]);
      const links = [...document.querySelectorAll('link[rel="stylesheet"]')].map(link => {
        if (link.sheet) return Promise.resolve();
        return new Promise((resolve, reject) => {
          link.addEventListener('load', () => resolve(), { once: true });
          link.addEventListener('error', () => reject(new Error('PDF 导出样式加载失败：' + link.href)), { once: true });
        });
      });
      await withTimeout(Promise.all(links));
      const images = [...document.querySelectorAll('img')].map(img => {
        if (img.complete) return Promise.resolve();
        return new Promise(resolve => {
          img.addEventListener('load', () => resolve(), { once: true });
          img.addEventListener('error', () => resolve(), { once: true });
        });
      });
      await withTimeout(Promise.all(images));
      if (document.fonts) await withTimeout(document.fonts.ready);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return true;
    })()`, false);

    const pdf = await contents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      pageSize: 'A4',
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    });
    await fs.writeFile(outputPath, pdf);
    return { savedPath: outputPath };
  } finally {
    if (!printWindow.isDestroyed()) printWindow.destroy();
  }
}
