import type { DocumentSession } from '@shale/markdown-core';

// A page may have multiple views. End only the contact that left its view.
export const boardContact = new Map<object,DocumentSession>();
export function hasBoardContact(doc:DocumentSession) {
  for (const owner of boardContact.values()) if (owner===doc) return true;
  return false;
}
