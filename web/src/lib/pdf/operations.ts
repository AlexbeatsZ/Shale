import { vaultRequestIdentity } from '../api';
import { acquirePdfResource, PdfResource } from './resource';
import { assertLive } from './queue';
import type { PdfOutlineEntry } from './types';
import { isPagedDocument, isPresentation } from './documentResource';
import { pagedEmbed, validPageRect, type PagedReference } from '@shale/markdown-core';
import { drawReference, pdfImages } from './projection';

type PdfInput = { path: string; pages?: number[]; max_chars_per_page?: number; width?: number;
  start_page?: number; page_count?: number; query?: string; case_sensitive?: boolean;
  rect?: PagedReference['rect']; object?: string };
let busy = false;

/** Uses the native reader's resource/worker/queues without changing workspace tabs. */
export async function runPdfOperation(name: string, input: PdfInput, data?: Uint8Array): Promise<object> {
  if (busy) throw new Error('文档工具正在处理另一个请求，请稍后重试');
  if (!input || typeof input.path !== 'string' || !isPagedDocument(input.path)) throw new Error('无效分页文档请求');
  busy = true;
  const controller = new AbortController(), { signal } = controller;
  // Opening a legacy .ppt may parse many slides and embedded media on the
  // first request. Keep a generous transport guard and let the agent's idle
  // deadline handle a genuinely stuck renderer.
  const timeout = setTimeout(() => controller.abort(), 300000);
  let release: (() => void) | undefined;
  const work = async () => {
    const vault = await vaultRequestIdentity();
    const acquired = await acquirePdfResource(input.path, signal, data);
    release = acquired.release;
    const resource = acquired.resource;
    if (resource.vault !== vault) throw new Error('分页文档 Vault 身份已变化');
    const document = await resource.ready;
    assertLive(signal);
    const total = document.numPages;
    const checkPage = (page: number) => {
      if (!Number.isInteger(page) || page < 1 || page > total) throw new Error(`页码超出范围：${page}（共 ${total} 页）`);
      return page;
    };
    if (input.rect !== undefined && !validPageRect(input.rect)) throw Error('无效矩形区域');
    if (input.object !== undefined && (input.rect || !/^image-[1-9]\d*$/.test(input.object))) throw Error('无效图片对象');
    if ((input.rect || input.object) && (name !== 'shale_render_pdf_pages' || input.pages?.length !== 1))
      throw Error('请指定单页渲染');
    const base = { page_count: total, text_source: isPresentation(input.path) ? 'slide-text-layer' : 'pdf-text-layer', ocr: false };
    const citation = (ref: PagedReference) => data ? {} : { reference: pagedEmbed(input.path, ref) };
    let result: object;
    if (name === 'shale_list_pdf_images') {
      if (input.pages?.length !== 1) throw Error('请选择一页');
      const page = checkPage(input.pages[0]);
      const objects = await pdfImages(resource, page, signal);
      result = { ...base, page, objects: objects.slice(0, 500).map(object => ({ object, ...citation({ page, object }) })), total: objects.length };
    } else if (name === 'shale_read_pdf_pages') {
      const pages = (input.pages ?? []).map(checkPage);
      const output = [];
      let remaining = 50000;
      for (const page of pages) {
        assertLive(signal);
        const model = await resource.text(page);
        const text = model.text.slice(0, Math.min(remaining, input.max_chars_per_page ?? 6000));
        remaining -= text.length;
        output.push({ page, ...citation({ page }), text, truncated: text.length < model.text.length, total_chars: model.text.length });
      }
      result = { ...base, pages: output };
    } else if (name === 'shale_render_pdf_pages') {
      const pages = (input.pages ?? []).map(checkPage);
      const output = [], images = [];
      let remaining = 6 * 1024 * 1024;
      for (const page of pages) {
        assertLive(signal);
        const canvas = window.document.createElement('canvas');
        try {
          await drawReference(resource, { page, rect: input.rect, object: input.object }, canvas, input.width ?? 1200, signal);
          const data = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
          if (!data || data.length > remaining || data.length > 3 * 1024 * 1024) throw new Error('页面图片超过响应上限，请减小 width 或每次只请求一页');
          remaining -= data.length;
          const ref = { page, ...(input.rect ? { rect: input.rect } : input.object ? { object: input.object } : {}) };
          output.push({ ...ref, ...citation(ref), width: canvas.width, height: canvas.height, mime_type: 'image/jpeg' });
          images.push({ data, mimeType: 'image/jpeg' });
        } finally { canvas.width = 0; canvas.height = 0; }
      }
      result = { ...base, pages: output, images };
    } else {
      const start = checkPage(input.start_page ?? 1), end = Math.min(total, start + (input.page_count ?? 50) - 1);
      if (name === 'shale_get_pdf_metadata') {
        const sizes = [];
        let info: Record<string, unknown> = {};
        if (!(resource instanceof PdfResource)) {
          for (let page = start; page <= end; page++) sizes.push({ page, aspect_ratio: resource.pageRatio ? 1 / resource.pageRatio : undefined });
          info = { format: 'presentation' };
        } else {
          const pdf = resource;
          const source = await pdf.ready;
          const metadata = await source.getMetadata();
          info = Object.fromEntries(Object.entries(metadata.info as Record<string, unknown>).slice(0, 50)
            .map(([key, value]) => [key, typeof value === 'string' ? value.slice(0, 2000) : typeof value === 'number' || typeof value === 'boolean' ? value : null]));
          const labels = await source.getPageLabels();
          for (let page = start; page <= end; page++) {
            assertLive(signal);
            sizes.push(await pdf.withPage(page, async proxy => {
              const viewport = proxy.getViewport({ scale: 1 });
              return { page, width_points: viewport.width, height_points: viewport.height, rotation: proxy.rotate,
                label: labels?.[page - 1]?.slice(0, 200) ?? null };
            }));
          }
        }
        let count = 0, outlineTruncated = false;
        const boundOutline = (items: PdfOutlineEntry[], depth = 0): PdfOutlineEntry[] => {
          const bounded = [];
          for (const item of items) {
            if (count >= 1000 || depth >= 12) { outlineTruncated = true; break; }
            count++;
            bounded.push({ title: item.title.slice(0, 300), page: item.page, children: boundOutline(item.children, depth + 1) });
          }
          return bounded;
        };
        const outline = boundOutline(await resource.outline());
        result = { ...base, info, pages: sizes, outline, outline_truncated: outlineTruncated,
          next_page: end < total ? end + 1 : null };
      } else if (name === 'shale_search_pdf_text') {
        const query = input.query ?? '', needle = input.case_sensitive ? query : query.toLowerCase();
        if (!needle) throw new Error('文档搜索关键词不能为空');
        const matches = [];
        let last = start - 1;
        for (let page = start; page <= end; page++) {
          assertLive(signal);
          const model = await resource.text(page), text = model.text;
          const haystack = input.case_sensitive ? text : text.toLowerCase();
          let cursor = 0, count = 0;
          const excerpts: string[] = [];
          while ((cursor = haystack.indexOf(needle, cursor)) !== -1) {
            count++;
            if (excerpts.length < 3) excerpts.push(text.slice(Math.max(0, cursor - 80), cursor + needle.length + 120));
            cursor += needle.length;
          }
          if (count) matches.push({ page, ...citation({ page }), count, excerpts });
          last = page;
          // Do not cut a valid search at an arbitrary short wall-clock limit.
        }
        result = { ...base, query, matches, scanned_from: start, scanned_to: last,
          next_page: last < total ? last + 1 : null };
      } else throw new Error('不支持的 文档工具');
    }
    assertLive(signal);
    if (await vaultRequestIdentity() !== vault) throw new Error('Vault 已切换，请重新读取文档');
    return result;
  };
  try {
    return await Promise.race([work(), new Promise<never>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('文档处理超时，请缩小页码范围后重试')), { once: true });
    })]);
  } finally {
    clearTimeout(timeout); controller.abort(); release?.(); busy = false;
  }
}
