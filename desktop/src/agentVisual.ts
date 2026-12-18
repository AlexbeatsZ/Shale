import path from 'node:path';
import { z } from 'zod/v4';
import { imageLimit } from './agentImages';
import { read, resolve, type Context } from './agentTools';

const filePath = z.string().min(1).max(4096).regex(/^[^\0]+$/);
const image = z.strictObject({ path: filePath });
const document = z.strictObject({
  path: filePath, action: z.enum(['info', 'search', 'read', 'render']),
  query: z.string().trim().min(1).max(500).optional(), case_sensitive: z.boolean().optional(),
  start_page: z.int().positive().optional(), page_count: z.int().min(1).max(100).optional(),
  pages: z.array(z.int().positive()).min(1).max(20).optional(),
  width: z.int().min(320).max(1600).optional(), max_chars_per_page: z.int().min(100).max(10000).optional(),
});
const actions = {
  info: 'shale_get_pdf_metadata', search: 'shale_search_pdf_text',
  read: 'shale_read_pdf_pages', render: 'shale_render_pdf_pages',
};
function tool(name: string, description: string, schema: z.ZodType) {
  const { $schema, ...parameters } = z.toJSONSchema(schema);
  return { name, description, parameters };
}
export const visualTools = [
  tool('view_image', '直接查看本机 PNG、JPEG 或 WebP 图片，单张最多 20 MiB。', image),
  tool('view_document', '读取 PDF，页码从 1 开始。info 查看元数据与大纲，search 指定 query 搜索文字层，两者可用 start_page 和 page_count 分页。read 指定 pages 提取最多 20 页文字。扫描页、图表或公式请用 render，指定 pages 查看最多 3 页真实图片，width 默认 1200。', document),
];

type Request = { name: string; input: Omit<z.infer<typeof document>, 'action'>; data?: Uint8Array };
export type PdfClient = (request: Request, signal: AbortSignal) => Promise<object>;

// Only the owning window can respond through this per-request port. Never
// register a general-purpose IPC file reader or expose native paths to the web.
export function pdfClient(contents: Electron.WebContents): PdfClient {
  return async (request, signal) => {
    signal.throwIfAborted();
    const { MessageChannelMain } = require('electron') as typeof import('electron');
    const { port1, port2 } = new MessageChannelMain();
    let abort: () => void;
    let timer: ReturnType<typeof setTimeout>;
    return new Promise<object>((resolve, reject) => {
      abort = () => reject(signal.reason);
      timer = setTimeout(() => reject(Error('PDF 阅读超时，请缩小范围重试。')), 25000);
      signal.addEventListener('abort', abort, { once: true });
      port1.once('message', ({ data }) => {
        if (data?.result && typeof data.result === 'object') resolve(data.result);
        else reject(Error(data?.error || 'PDF 阅读失败。'));
      });
      port1.once('close', () => reject(Error('PDF 阅读器已关闭。')));
      port1.start();
      contents.postMessage('agent:pdf', request, [port2]);
    }).finally(() => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      port1.removeAllListeners();
      port1.close();
    });
  };
}

async function readBytes(ctx: Context, file: string, limit: number) {
  const { size } = await read(ctx, file, 0, 0);
  if (size > limit) throw Error('文件超过 ' + (limit / 1024 / 1024) + ' MiB，请缩小后再试。');
  const result = await read(ctx, file, 0, size);
  ctx.signal.throwIfAborted();
  if (result.size !== size || result.bytes.length !== size) throw Error('文件读取不完整，请重试。');
  return result.bytes;
}

const rendered = z.looseObject({
  images: z.array(z.object({
    data: z.string().max(3 * 1024 * 1024).startsWith('/9j/'),
    mimeType: z.literal('image/jpeg'),
  })).min(1).max(3),
});

export async function executeVisual(name: string, args: unknown, ctx: Context & { pdf?: PdfClient }):
  Promise<{ text: string; images?: string[] }> {
  ctx.signal.throwIfAborted();
  if (name === 'view_image') {
    const { path: inputPath } = image.parse(args);
    const file = resolve(ctx, inputPath);
    const bytes = await readBytes(ctx, file, imageLimit);
    const mime = /\.png$/i.test(file) && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'png'
      : /\.jpe?g$/i.test(file) && bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ? 'jpeg'
      : /\.webp$/i.test(file) && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : '';
    if (!mime) throw Error('请使用格式正确的 PNG、JPEG 或 WebP 图片。');
    return { text: JSON.stringify({ path: inputPath, mime_type: 'image/' + mime, bytes: bytes.length }),
      images: ['data:image/' + mime + ';base64,' + bytes.toString('base64')] };
  }
  if (name !== 'view_document' || !ctx.pdf) throw Error('PDF 阅读器不可用。');
  const { action, path: inputPath, ...params } = document.parse(args);
  if (action === 'search' && !params.query) throw Error('搜索 PDF 时请提供 query。');
  if ((action === 'render' || action === 'read') && !params.pages) throw Error('请指定 pages 页码数组。');
  if (action === 'render' && params.pages!.length > 3) throw Error('一次最多渲染 3 页。');
  const file = resolve(ctx, inputPath);
  if (!/\.pdf$/i.test(file)) throw Error('请使用 PDF 文件。');
  const relative = path.relative(ctx.root, file);
  const inVault = !path.isAbsolute(relative) && relative.split(path.sep).every(p => !p.startsWith('.') && p !== 'node_modules');
  // Preserve PDF.js range loading for Vault documents. Outside that scope
  // pass only the authorized file's bytes, never an arbitrary file URL.
  const bytes = inVault ? (await read(ctx, file, 0, 1024)).bytes : await readBytes(ctx, file, 64 * 1024 * 1024);
  if (!bytes.subarray(0, 1024).includes('%PDF-')) throw Error('不是有效的 PDF 文件。');
  ctx.signal.throwIfAborted();
  const result = await ctx.pdf({
    name: actions[action], input: { path: inVault ? relative.split(path.sep).join('/') : 'document.pdf', ...params },
    data: inVault ? undefined : new Uint8Array(bytes),
  }, ctx.signal);
  ctx.signal.throwIfAborted();
  if (action !== 'render') return { text: JSON.stringify({ ...result, path: inputPath }) };
  const { images, ...metadata } = rendered.parse(result);
  if (images.length !== params.pages!.length) throw Error('PDF 页面图片不完整，请重试。');
  return { text: JSON.stringify({ ...metadata, path: inputPath }), images: images.map(i => 'data:image/jpeg;base64,' + i.data) };
}
