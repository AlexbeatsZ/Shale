/** Resolve the link once. Older sandbox URLs refer to this conversation's outputs. */
export function localFilePath(target: string, pageId?: string): string | undefined {
  let value = target.trim().split('#', 1)[0];
  if (/^file:/i.test(value)) {
    try { value = new URL(value).pathname; } catch { return; }
    if (/^\/[A-Za-z]:[\\/]/.test(value)) value = value.slice(1);
  }
  try { value = decodeURIComponent(value); } catch { /* literal percent sign */ }
  if (pageId && /^[0-9a-f-]{36}$/i.test(pageId) && /^sandbox:\/mnt\/data\/[^/\\]+$/i.test(value))
    return '.shale-agent/outputs/' + pageId + '/' + value.slice('sandbox:/mnt/data/'.length);
  value = value.replace(/^sandbox:/i, '');
  if (/^\.shale-agent\/(?:outputs|work\.tmp)\/[0-9a-f-]{36}\/[^/\\]+$/i.test(value) ||
      /^(?:~\/|\/(?!\/)|[A-Za-z]:[\\/])/.test(value)) return value;
}
