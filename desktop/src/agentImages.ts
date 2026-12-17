import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { AgentInput } from './agentTypes';

export const imageLimit = 20 * 1024 * 1024;
export interface ImageInfo { size: number; mtimeMs: number }

async function inspect(root: string, name: string) {
  if (!/\.(png|jpe?g|webp)$/i.test(name) || /[:\\\x00-\x1f]/.test(name) ||
      name.split('/').some(part => !part || part.startsWith('.')))
    throw Error('请使用笔记库内图片的完整相对路径。');
  const file = path.join(root, name);
  const stat = await fs.lstat(file).catch(() => null);
  if (!stat?.isFile() || path.relative(file, await fs.realpath(file)) !== '')
    throw Error('无法读取图片，请检查附件路径或移除引用：' + name);
  if (stat.size > imageLimit) throw Error('图片超过 20 MiB，请缩小后重试：' + name);
  return { size: stat.size, mtimeMs: stat.mtimeMs };
}

// Keep only file metadata while budgeting history. Read bytes just for the outgoing batch.
export async function agentImages(root: string, names: string[], signal: AbortSignal) {
  const info = new Map<string, ImageInfo>();
  for (const name of new Set(names)) {
    signal.throwIfAborted();
    info.set(name, await inspect(root, name));
  }
  async function encode(messages: AgentInput[]) {
    let total = 0;
    const result: AgentInput[] = [];
    for (const m of messages) {
      if (!m.images?.length) { result.push(m); continue; }
      const images: string[] = [];
      for (const name of m.images) {
        signal.throwIfAborted();
        const stat = await inspect(root, name), original = info.get(name);
        if (stat.size !== original?.size || stat.mtimeMs !== original.mtimeMs)
          throw Error('图片已变更，请重新发送：' + name);
        total += stat.size;
        if (total > imageLimit) throw Error('一次请求的图片合计超过 20 MiB。');
        const bytes = await fs.readFile(path.join(root, name), { signal });
        const mime = /\.png$/i.test(name) && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'png'
          : /\.jpe?g$/i.test(name) && bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ? 'jpeg'
          : /\.webp$/i.test(name) && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : '';
        if (!mime || bytes.length !== stat.size) throw Error('图片文件格式不符或内容已变化：' + name);
        images.push('data:image/' + mime + ';base64,' + bytes.toString('base64'));
      }
      result.push({ ...m, images });
    }
    return result;
  }
  return { info, encode };
}
