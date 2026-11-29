import { test, expect } from './test';
import type { Page } from '@playwright/test';

const initial = 'before\nafter';
const read = (page: Page) => page.evaluate(async () => {
  const path = '/src/lib/documents.ts';
  return (await import(path)).documents.get('note.md')!.snapshot.raw;
});
const caret = (page: Page) => page.evaluate(async () => {
  const path = '/src/lib/activeEditor.ts';
  return (await import(path)).getActiveEditor()!.state.selection.main.head;
});
async function select(page: Page, anchor: number, head = anchor) {
  await page.evaluate(async ({ anchor, head }) => {
    const path = '/src/lib/activeEditor.ts';
    const view = (await import(path)).getActiveEditor()!;
    view.dispatch({ selection: { anchor, head } }); view.focus();
  }, { anchor, head });
}
async function setup(page: Page) {
  let raw = initial, revision = 0;
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const uploads: string[] = [];
  await page.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname === '/api/vault-identity' || url.pathname === '/api/writing') return route.fallback();
    if (url.pathname === '/api/files/upload') {
      uploads.push(request.postDataBuffer()!.toString());
      const index = uploads.length;
      await waiting;
      return route.fulfill({ json: { ok: true, path: `assets/image-${index}.png`, size: 7 } });
    }
    if (url.pathname === '/api/files/content') {
      if (request.method() === 'PUT') { raw = request.postDataJSON().content; revision++; }
      return route.fulfill({ json: { path: 'note.md', content: raw, revision: String(revision), vault: 'browser-fixture' } });
    }
    if (url.pathname === '/api/property-types') return route.fulfill({ json: { types: {} } });
    if (url.pathname === '/api/properties') return route.fulfill({ json: { properties: [] } });
    return route.fulfill({ json: { hits: [], matches: [], backlinks: [], enabled: false } });
  });
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
  const open = async () => {
    await page.evaluate(async () => {
      const path = '/src/lib/store.ts';
      const { useStore } = await import(path);
      useStore.setState({ filePaths: ['note.md'], tabs: [], defaultViewMode: 'source', rightOpen: false });
      await window.renderHarness.workspace('note.md');
    });
    await expect(page.locator('.workspace .cm-content[contenteditable=true]')).toBeVisible();
    await page.locator('.workspace .cm-content').click();
  };
  await open();
  return { release, uploads, saved: () => raw, open };
}
async function pasteImages(page: Page, count = 1) {
  await page.evaluate(count => {
    const data = new DataTransfer();
    for (let index = 0; index < count; index++) data.items.add(new File(['fixture'], `photo-${index}.png`, { type: 'image/png' }));
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    document.querySelector('.workspace .cm-content')!.dispatchEvent(event);
    if (!event.defaultPrevented) throw new Error('Image paste was not handled');
  }, count);
}

for (const moved of [false, true]) test(`asynchronous image paste ${moved ? 'preserves a later selection' : 'advances to the complete reference end'}`, async ({ page }) => {
  const fixture = await setup(page);
  try {
    await select(page, 6);
    await pasteImages(page);
    await expect.poll(() => fixture.uploads.length).toBe(1);
    if (moved) await select(page, initial.length);
    fixture.release();
    const expected = 'before\n![[assets/image-1.png]]\nafter';
    await expect.poll(() => read(page)).toBe(expected);
    await expect.poll(() => caret(page)).toBe(moved ? expected.length : 'before\n![[assets/image-1.png]]'.length);
    await page.keyboard.type('X');
    await expect.poll(() => read(page)).toBe(moved ? expected + 'X' : expected.replace(']]', ']]X'));
  } finally { fixture.release(); }
});

test('multi-image paste replaces the selected range, advances once, supports undo/redo and saves/reopens', async ({ page }) => {
  const fixture = await setup(page);
  try {
    await select(page, 0, 6);
    await pasteImages(page, 2);
    await expect.poll(() => fixture.uploads.length).toBe(1);
    fixture.release();
    const expected = '![[assets/image-1.png]]\n![[assets/image-2.png]]\nafter';
    await expect.poll(() => read(page)).toBe(expected);
    await expect.poll(() => caret(page)).toBe(expected.indexOf('\nafter'));
    await page.evaluate(async () => {
      const path = '/src/lib/documents.ts';
      (await import(path)).documents.get('note.md')!.undo();
    });
    await expect.poll(() => read(page)).toBe(initial);
    await page.evaluate(async () => {
      const path = '/src/lib/documents.ts';
      const session = (await import(path)).documents.get('note.md')!;
      session.redo(); await session.save();
    });
    expect(fixture.saved()).toBe(expected);
    await page.reload();
    await page.waitForFunction(() => !!window.renderHarness);
    await fixture.open();
    await expect.poll(() => read(page)).toBe(expected);
  } finally { fixture.release(); }
});
