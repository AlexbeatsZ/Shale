export interface ShaleClipboardData {
  kind: 'reference';
  id: string;
  embed: boolean;
}

/**
 * Write ordinary text for every application and an optional Shale flavor for
 * clients that explicitly understand it. External applications request
 * text/plain and therefore never receive the structured payload by accident.
 */
export async function writeClipboardText(text: string, shale?: ShaleClipboardData) {
  if (shale && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'application/x-shale-reference': new Blob([JSON.stringify(shale)], { type: 'application/x-shale-reference' }),
      })]);
      return;
    } catch { /* Fall back to the universally supported plain-text path. */ }
  }
  await navigator.clipboard.writeText(text);
}
