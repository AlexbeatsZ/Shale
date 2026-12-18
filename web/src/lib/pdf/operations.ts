import { vaultRequestIdentity } from '../api';
import { acquirePdfResource, PdfResource } from './resource';
import { assertLive } from './queue';
import type { PdfOutlineEntry } from './types';

type PdfInput = { path: string; pages?: number[]; max_chars_per_page?: number; width?: number;
  start_page?: number; page_count?: number; query?: string; case_sensitive?: boolean };
let busy = false;

/** Uses the native reader's resource/worker/queues without changing workspace tabs. */
export async function runPdfOperation(name: string, input: PdfInput, data?: Uint8Array): Promise<object> {
  if (busy) throw new Error('PDF 工具正在处理另一个请求，请稍后重试');
  if (!input || typeof input.path !== 'string' || !/\.pdf$/i.test(input.path)) throw new Error('无效 PDF 请求');
  busy = true;
  const controller = new AbortController(), { signal } = controller;
  const started = performance.now();
  const timeout = setTimeout(() => controller.abort(), 22000);
  let release: (() => void) | undefined;
  const work = async () => {
    const vault = await vaultRequestIdentity();
    const acquired = await acquirePdfResource(input.path, signal, data);
    release = acquired.release;
    const resource = acquired.resource;
    if (!(resource instanceof PdfResource) || resource.vault !== vault) throw new Error('PDF Vault 身份已变化');
    const document = await resource.ready;
    assertLive(signal);
    const total = document.numPages;
    const checkPage = (page: number) => {
      if (!Number.isInteger(page) || page < 1 || page > total) throw new Error(`PDF 页码超出范围：${page}（共 ${total} 页）`);
      return page;
    };
    const base = { page_count: total, text_source: 'pdf-text-layer', ocr: false };
    let result: object;
    if (name === 'shale_read_pdf_pages') {
      const pages = (input.pages ?? []).map(checkPage);
      const output = [];
      let remaining = 50000;
      for (const page of pages) {
        assertLive(signal);
        const model = await resource.text(page);
        const text = model.text.slice(0, Math.min(remaining, input.max_chars_per_page ?? 6000));
        remaining -= text.length;
        output.push({ page, text, truncated: text.length < model.text.length, total_chars: model.text.length });
      }
      result = { ...base, pages: output };
    } else if (name === 'shale_render_pdf_pages') {
      const pages = (input.pages ?? []).map(checkPage), output = [], images = [];
      let remaining = 6 * 1024 * 1024;
      for (const page of pages) {
        assertLive(signal);
        const canvas = window.document.createElement('canvas');
        try {
          await resource.render(page, canvas, input.width ?? 1200, signal, 1);
          const data = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
          if (!data || data.length > remaining || data.length > 3 * 1024 * 1024) throw new Error('PDF 图片超过响应上限，请减小 width 或每次只请求一页');
          remaining -= data.length;
          output.push({ page, width: canvas.width, height: canvas.height, mime_type: 'image/jpeg' });
          images.push({ data, mimeType: 'image/jpeg' });
        } finally { canvas.width = 0; canvas.height = 0; }
      }
      result = { ...base, pages: output, images };
    } else {
      const start = checkPage(input.start_page ?? 1), end = Math.min(total, start + (input.page_count ?? 50) - 1);
      if (name === 'shale_get_pdf_metadata') {
        const metadata = await document.getMetadata();
        const info = Object.fromEntries(Object.entries(metadata.info as Record<string, unknown>).slice(0, 50)
          .map(([key, value]) => [key, typeof value === 'string' ? value.slice(0, 2000) : typeof value === 'number' || typeof value === 'boolean' ? value : null]));
        const labels = await document.getPageLabels(), sizes = [];
        for (let page = start; page <= end; page++) {
          assertLive(signal);
          sizes.push(await resource.withPage(page, async proxy => {
            const viewport = proxy.getViewport({ scale: 1 });
            return { page, width_points: viewport.width, height_points: viewport.height, rotation: proxy.rotate,
              label: labels?.[page - 1]?.slice(0, 200) ?? null };
          }));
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
        if (!needle) throw new Error('PDF 搜索关键词不能为空');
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
          if (count) matches.push({ page, count, excerpts });
          last = page;
          // Return a useful partial batch before the hard request deadline.
          if (performance.now() - started > 18000) break;
        }
        result = { ...base, query, matches, scanned_from: start, scanned_to: last,
          next_page: last < total ? last + 1 : null };
      } else throw new Error('不支持的 PDF 工具');
    }
    assertLive(signal);
    if (await vaultRequestIdentity() !== vault) throw new Error('Vault 已切换，请重新读取 PDF');
    return result;
  };
  try {
    return await Promise.race([work(), new Promise<never>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('PDF 处理超时，请缩小页码范围后重试')), { once: true });
    })]);
  } finally {
    clearTimeout(timeout); controller.abort(); release?.(); busy = false;
  }
}
