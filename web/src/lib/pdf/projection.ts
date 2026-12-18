import type { PDFPageProxy } from 'pdfjs-dist';
import type { PagedReference } from '@shale/markdown-core';
import type { PagedDocumentResource } from './documentResource';
import { PdfResource } from './resource';
import { assertLive, pdfRenderQueue } from './queue';

interface BitmapData {
  width: number; height: number;
  bitmap?: ImageBitmap; data?: Uint8Array | Uint8ClampedArray; kind?: number;
}

// Use page-local paint order, never PDF.js worker/cache IDs in Markdown.
// Read and copy pixels while withPage still owns the decoded objects.
async function pageImages(page: PDFPageProxy) {
  const { OPS } = await import('./runtime');
  const list = await page.getOperatorList();
  const images: (string | BitmapData)[] = [];
  list.fnArray.forEach((op, i) => {
    if (op === OPS.paintImageXObject || op === OPS.paintImageXObjectRepeat || op === OPS.paintInlineImageXObject)
      images.push(list.argsArray[i][0]);
  });
  return images;
}

export async function pdfImages(resource: PagedDocumentResource, page: number, signal: AbortSignal) {
  if (!(resource instanceof PdfResource)) throw Error('仅 PDF 支持图片对象');
  return pdfRenderQueue.run(() => resource.withPage(page, async proxy => {
    const images = await pageImages(proxy);
    assertLive(signal);
    return images.map((_, index) => 'image-' + (index + 1));
  }), signal);
}

async function decode(page: PDFPageProxy, image: BitmapData | string, signal: AbortSignal) {
  if (typeof image !== 'string') return image;
  const objects = image.startsWith('g_') ? page.commonObjs : page.objs;
  assertLive(signal);
  return new Promise<BitmapData>((resolve, reject) => {
    const cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    objects.get(image, (data: BitmapData) => {
      signal.removeEventListener('abort', cancel);
      if (data) resolve(data); else reject(Error('无法读取图片对象'));
    });
  });
}

async function drawObject(page: PDFPageProxy, object: string, canvas: HTMLCanvasElement, width: number, signal: AbortSignal) {
  const { ImageKind } = await import('./runtime');
  const item = (await pageImages(page))[Number(object.slice(6)) - 1];
  if (!item) throw Error('本页找不到该图片对象');
  const image = await decode(page, item, signal);
  assertLive(signal);
  const { width: w, height: h, data, bitmap, kind } = image;
  if (!(w > 0 && h > 0)) throw Error('图片尺寸无效');
  let source: CanvasImageSource;
  if (bitmap) source = bitmap;
  else {
    if (!data || w * h > 16_000_000 || ![ImageKind.RGBA_32BPP, ImageKind.RGB_24BPP, ImageKind.GRAYSCALE_1BPP].includes(kind!))
      throw Error('无法单独解码此图，请框选引用');
    const raw = canvas.ownerDocument.createElement('canvas');
    raw.width = w; raw.height = h;
    const context = raw.getContext('2d')!, pixels = context.createImageData(w, h);
    if (kind === ImageKind.RGBA_32BPP) pixels.data.set(data);
    else for (let i = 0; i < w * h; i++) {
      if (kind === ImageKind.RGB_24BPP) {
        pixels.data[4*i] = data[3*i]; pixels.data[4*i+1] = data[3*i+1]; pixels.data[4*i+2] = data[3*i+2];
      } else {
        const x = i % w, byte = data[Math.floor(i / w) * Math.ceil(w / 8) + (x >> 3)];
        pixels.data[4*i] = pixels.data[4*i+1] = pixels.data[4*i+2] = byte & (128 >> (x % 8)) ? 255 : 0;
      }
      pixels.data[4*i+3] = 255;
    }
    context.putImageData(pixels, 0, 0);
    source = raw;
  }
  const scale = Math.min(width / w, 8192 / h, Math.sqrt(8_000_000 / (w * h)));
  canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'white'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
}

/** Same projection for notes, link previews and the agent. Never writes an attachment. */
export async function drawReference(resource: PagedDocumentResource, ref: PagedReference,
  canvas: HTMLCanvasElement, width: number, signal: AbortSignal) {
  const { page, rect, object } = ref;
  if (page > (await resource.ready).numPages) throw Error('页码超出范围');
  assertLive(signal);
  if (object) {
    if (!(resource instanceof PdfResource)) throw Error('仅 PDF 支持图片对象');
    return pdfRenderQueue.run(() => resource.withPage(page, proxy =>
      drawObject(proxy, object, canvas, width, AbortSignal.any([signal, resource.lifetime.signal]))), signal);
  }
  if (!rect) {
    await resource.render(page, canvas, width, signal, 1);
    return;
  }
  const [x, y, w, h] = rect;
  const full = canvas.ownerDocument.createElement('canvas');
  try {
    await resource.render(page, full, Math.min(4096, width / w), signal, 1);
    assertLive(signal);
    canvas.width = Math.max(1, Math.round(full.width * w));
    canvas.height = Math.max(1, Math.round(full.height * h));
    canvas.getContext('2d')!.drawImage(full, x * full.width, y * full.height, w * full.width, h * full.height,
      0, 0, canvas.width, canvas.height);
  } finally { full.width = full.height = 0; }
}
