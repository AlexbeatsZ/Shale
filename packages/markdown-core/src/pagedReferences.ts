export type PageRect = readonly [number, number, number, number];
export interface PagedReference {
  page: number;
  rect?: PageRect;
  object?: string;
}

export function isPagedDocumentPath(path: string): boolean {
  return /\.(?:pdf|pptx?)$/i.test(path);
}

export function validPageRect(rect: unknown): rect is PageRect {
  if (!Array.isArray(rect) || rect.length !== 4 || !rect.every(Number.isFinite)) return false;
  const [x, y, w, h] = rect;
  return x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1 && y + h <= 1;
}

/** Displayed page coordinates, after rotation, measured from the top left. */
export function parsePagedReference(path: string, fragment: string): PagedReference | undefined {
  if (!isPagedDocumentPath(path) || !fragment) return;
  const params = new URLSearchParams(fragment);
  for (const key of params.keys()) {
    if (!['page', 'rect', 'object'].includes(key) || params.getAll(key).length !== 1) return;
  }
  const raw = params.get('page') ?? '', page = Number(raw);
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(page)) return;
  const object = params.get('object'), region = params.get('rect');
  if (object !== null) {
    if (region !== null || !/\.pdf$/i.test(path) || !/^image-[1-9]\d*$/.test(object)) return;
    return { page, object };
  }
  if (region === null) return { page };
  const fields = region.split(',');
  if (!fields.every(value => /^(?:\d+\.?\d*|\.\d+)$/.test(value))) return;
  const rect = fields.map(Number);
  if (validPageRect(rect)) return { page, rect };
}

export function formatPagedReference({ page, rect, object }: PagedReference): string {
  return 'page=' + page + (object ? '&object=' + object : rect ? '&rect=' + rect.join(',') : '');
}

export function pagedEmbed(path: string, ref: PagedReference) {
  const file = path.replace(/[%#|\[\]\r\n]/g, encodeURIComponent);
  return '![[' + file + '#' + formatPagedReference(ref) + ']]';
}
