import { promises as fs } from 'node:fs';
import path from 'node:path';
import { z } from 'zod/v4';
import { read, resolve, type Context } from './agentTools';
import { convertLegacyPpt } from './agentOffice';
import { convertMojian } from './agentMojian';
import { viewBoard } from './agentBoard';

const filePath = z.string().min(1).max(4096).regex(/^[^\0]+$/);
const image = z.strictObject({ path: filePath });
const rect = z.tuple([z.number(), z.number(), z.number(), z.number()]).refine(([x, y, width, height]) =>
  x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 1 && y + height <= 1, '矩形必须是 0 到 1 之间的归一化区域');
const document = z.strictObject({
  path: filePath, action: z.enum(['info', 'search', 'read', 'render', 'objects']),
  query: z.string().trim().min(1).max(500).optional(), case_sensitive: z.boolean().optional(),
  start_page: z.int().positive().optional(), page_count: z.int().min(1).max(100).optional(),
  pages: z.array(z.int().positive()).min(1).max(20).optional(),
  width: z.int().min(320).max(1600).optional(), max_chars_per_page: z.int().min(100).max(10000).optional(),
  rect: rect.describe('单页 render，左上角 x、y 和宽、高，均按页归一化').optional(),
  object: z.string().regex(/^image-[1-9]\d*$/).describe('单页 render 使用 objects 返回的 PDF 图片 ID').optional(),
});
const actions = {
  info: 'shale_get_pdf_metadata', search: 'shale_search_pdf_text',
  objects: 'shale_list_pdf_images', read: 'shale_read_pdf_pages', render: 'shale_render_pdf_pages',
};
function tool(name: string, description: string, schema: z.ZodType) {
  const { $schema, ...parameters } = z.toJSONSchema(schema);
  return { name, description, parameters };
}
export const visualTools = [
  tool('view_image', '按需查看本机 PNG、JPEG 或 WebP 图片。', image),
  tool('view_document', '读取 Shale 白板 .md（整板为第 1 页，read/search 读取文本块，render 查看笔迹和文字，可用 rect 放大局部）、PDF/PPT/PPTX 或 Mac 上已授权的 .mojian 墨笺笔记（通过原生导出分页；手写内容用 render）。页码从 1 开始。path 可以是仓库相对路径、当前仓库内唯一文件名，或已授权的本机绝对路径。外部路径只读，不要改写成 Vault 相对路径。info 大纲、search 按 query 搜索（可用 start_page 和 page_count）。read 按 pages 读文字（最多 20 页），render 看图（最多 3 页）。单页可用 rect=[左,上,宽,高]（0–1），或用 objects 列举单页 PDF 位图再用 object 指定图片渲染。', document),
];

export type DocumentRequest = z.infer<typeof document>;
type Request = { name: string; input: Omit<DocumentRequest, 'action'>; data?: Uint8Array };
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
      // Legacy .ppt parsing and embedded media can take longer on the first
      // request. The agent turn already has an idle deadline, so this guard is
      // deliberately generous and does not turn ordinary slow work into a
      // false tool failure.
      timer = setTimeout(() => reject(Error('文档阅读器长时间无响应，请稍后重试。')), 300000);
      signal.addEventListener('abort', abort, { once: true });
      port1.once('message', ({ data }) => {
        if (data?.result && typeof data.result === 'object') resolve(data.result);
        else reject(Error(data?.error || '文档阅读失败。'));
      });
      port1.once('close', () => reject(Error('文档阅读器已关闭。')));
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

async function readBytes(ctx: Context, file: string, limit?: number) {
  const { size } = await read(ctx, file, 0, 0);
  if (limit !== undefined && size > limit) throw Error('文件超过 ' + (limit / 1024 / 1024) + ' MiB，请缩小后再试。');
  const result = await read(ctx, file, 0, size);
  ctx.signal.throwIfAborted();
  if (result.size !== size || result.bytes.length !== size) throw Error('文件读取不完整，请重试。');
  return result.bytes;
}

async function resolveVisualFile(ctx: Context, input: string) {
  const file = resolve(ctx, input);
  try {
    if ((await fs.stat(file)).isFile()) return file;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  if (input.includes('/') || input.includes('\\')) throw Error('找不到文件：' + input);
  const matches: string[] = [];
  const visit = async (folder: string): Promise<void> => {
    if (matches.length > 1) return;
    for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.isSymbolicLink()) continue;
      const child = path.join(folder, entry.name);
      if (entry.isDirectory()) await visit(child);
      else if (entry.isFile() && entry.name === input) matches.push(child);
      if (matches.length > 1) return;
    }
  };
  await visit(ctx.root);
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) throw Error('找到多个同名文件，请提供完整路径：' + input);
  throw Error('找不到文件：' + input);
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
    const file = await resolveVisualFile(ctx, inputPath);
    const bytes = await readBytes(ctx, file);
    const mime = /\.png$/i.test(file) && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'png'
      : /\.jpe?g$/i.test(file) && bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ? 'jpeg'
      : /\.webp$/i.test(file) && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : '';
    if (!mime) throw Error('请使用格式正确的 PNG、JPEG 或 WebP 图片。');
    return { text: JSON.stringify({ path: inputPath, mime_type: 'image/' + mime, bytes: bytes.length }),
      images: ['data:image/' + mime + ';base64,' + bytes.toString('base64')] };
  }
  if (name !== 'view_document') throw Error('分页文档阅读器不可用。');
  const { action, path: inputPath, ...params } = document.parse(args);
  if (action === 'search' && !params.query) throw Error('搜索文档 时请提供 query。');
  if ((action === 'render' || action === 'read') && !params.pages) throw Error('请指定 pages 页码数组。');
  if (action === 'render' && params.pages!.length > 3) throw Error('一次最多渲染 3 页。');
  if (params.rect && params.object) throw Error('不能同时指定区域和图片对象。');
  if ((params.rect || params.object) && (action !== 'render' || params.pages?.length !== 1)) throw Error('区域与图片对象仅供单页渲染。');
  if (action === 'objects' && params.pages?.length !== 1) throw Error('请指定单页 pages。');
  const file = await resolveVisualFile(ctx, inputPath);
  if (/\.md$/i.test(file)) {
    if (action === 'objects' || params.object) throw Error('仅 PDF 支持图片对象。');
    const bytes = await readBytes(ctx, file);
    return viewBoard(bytes.toString('utf8'), { action, path: inputPath, ...params }, ctx.signal);
  }
  if (!ctx.pdf) throw Error('分页文档阅读器不可用。');
  const mojian = /\.mojian$/i.test(file);
  if (!mojian && !/\.(?:pdf|pptx?)$/i.test(file)) throw Error('请使用 Shale 白板 .md、PDF、PPT、PPTX 或 .mojian 文件。');
  // A Mojian page can reference library-owned hidden assets. Do not bypass
  // the Vault-only permission by letting an external reader follow them.
  if (mojian && ctx.mode === 'vault') throw Error('墨笺页面包含笔记库资产，请使用本机只读或完全访问权限。');
  if (mojian) await read(ctx, file, 0, 0);
  if ((action === 'objects' || params.object) && !/\.pdf$/i.test(file)) throw Error('仅 PDF 支持图片对象。');
  const relative = path.relative(ctx.root, file);
  const inVault = !path.isAbsolute(relative) && relative.split(path.sep).every(p => !p.startsWith('.') && p !== 'node_modules');
  // Preserve PDF.js range loading for Vault documents. Outside that scope
  // pass only the authorized file's bytes, never an arbitrary file URL.
  const converted = mojian ? await convertMojian(file, ctx.signal)
    : /\.ppt$/i.test(file) ? await convertLegacyPpt(file, ctx.signal) : undefined;
  const bytes = converted ?? (inVault ? (await read(ctx, file, 0, 1024)).bytes : await readBytes(ctx, file, 64 * 1024 * 1024));
  const header = Buffer.from(bytes.subarray(0, 1024));
  const valid = converted ? header.includes(Buffer.from('%PDF-')) : /\.pdf$/i.test(file) ? header.includes(Buffer.from('%PDF-'))
    : header.subarray(0, 2).equals(Buffer.from('504b', 'hex')) || header.subarray(0, 8).equals(Buffer.from('d0cf11e0a1b11ae1', 'hex'));
  if (!valid) throw Error('不是有效的分页文档文件。');
  ctx.signal.throwIfAborted();
  const readerPath = converted ? 'document.pdf' : inVault ? relative.split(path.sep).join('/') : 'document' + path.extname(file).toLowerCase();
  const result = await ctx.pdf({
    name: actions[action], input: { path: readerPath, ...params },
    data: converted || !inVault ? new Uint8Array(bytes) : undefined,
  }, ctx.signal);
  ctx.signal.throwIfAborted();
  if (action !== 'render') return { text: JSON.stringify({ ...result, path: inputPath }) };
  const { images, ...metadata } = rendered.parse(result);
  if (images.length !== params.pages!.length) throw Error('页面图片不完整，请重试。');
  return { text: JSON.stringify({ ...metadata, path: inputPath }), images: images.map(i => 'data:image/jpeg;base64,' + i.data) };
}
