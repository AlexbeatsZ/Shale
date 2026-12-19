export const referenceMime = 'application/x-shale-reference';
export const webReferenceMime = 'web ' + referenceMime;

export async function writeStructured(text: string, metadata: string) {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({
      'text/plain': new Blob([text], { type: 'text/plain' }),
      [webReferenceMime]: new Blob([metadata], { type: referenceMime }),
    })]);
    return true;
  } catch { return false; }
}

export interface ShaleClipboardData {
  kind: 'reference';
  id: string;
  embed: boolean;
}

/**
 * Write ordinary text for every application and an optional Shale flavor for
 * clients that request it. Custom formats are not a privacy boundary.
 */
export async function writeClipboardText(text: string, shale?: ShaleClipboardData) {
  if (shale && await writeStructured(text, JSON.stringify({ ...shale, text }))) return;
  await navigator.clipboard.writeText(text);
}
