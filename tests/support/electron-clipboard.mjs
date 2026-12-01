// Electron 44+ main-process clipboard follows the W3C async model: read(),
// write(), readText() and writeText() return Promises and the old synchronous
// format helpers (availableFormats/readBuffer/writeBuffer/readImage) are gone.
// Native regressions save the developer's clipboard in the app's main process
// and restore it before quitting.

export const saveClipboard = app => app.evaluate(async ({ clipboard }) => {
  const entries = [];
  for (const item of await clipboard.read()) {
    const data = {};
    for (const type of item.types) {
      try { data[type] = await item.getType(type); } catch { /* format not readable */ }
    }
    if (Object.keys(data).length) entries.push(data);
  }
  globalThis.__shaleSavedClipboard = entries;
});

export const restoreClipboard = async app => {
  if (!app) return;
  await app.evaluate(async ({ clipboard, ClipboardItem }) => {
    const entries = globalThis.__shaleSavedClipboard;
    if (!entries) return;
    delete globalThis.__shaleSavedClipboard;
    clipboard.clear();
    if (entries.length) await clipboard.write(entries.map(data => new ClipboardItem(data)));
  });
};

export const readClipboardText = app => app.evaluate(({ clipboard }) => clipboard.readText());

export const writeClipboardText = (app, text) => app.evaluate(({ clipboard }, text) => clipboard.writeText(text), text);

export const clipboardImageSize = app => app.evaluate(async ({ clipboard, nativeImage }) => {
  for (const item of await clipboard.read()) {
    if (!item.types.includes('image/png')) continue;
    const blob = await item.getType('image/png');
    return nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer())).getSize();
  }
  return { width: 0, height: 0 };
});
