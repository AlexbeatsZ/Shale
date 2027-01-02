import { test, expect } from './test';
import { makePdfFixture } from './fixtures/pdf';

const longNote = Array.from({ length: 120 }, (_, i) => `## Section ${i + 1}\n\nParagraph ${i + 1} content line for scroll verification.\n`).join('\n');

const makeAgentDoc = () => {
  const turns = Array.from({ length: 8 }, (_, i) => {
    const uid = (i + 1).toString(16).padStart(32, 'a');
    const aid = (i + 1).toString(16).padStart(32, 'b');
    const body = Array.from({ length: 14 }, (_, j) => `Turn ${i + 1} answer paragraph ${j + 1}: detailed derivation and notes.`).join('\n\n');
    return `@我{} ^msg-u-${uid}\n\nQuestion ${i + 1}?\n\n@助手{} ^msg-a-${aid}\n\n${body}`;
  }).join('\n\n');
  return `---\nshale-page: agent\nagent-format: 3\nagent-id: 11111111-2222-3333-4444-555555555555\n---\n\n${turns}\n`;
};

const agentDoc = makeAgentDoc();
const ch1Md = Array.from({ length: 40 }, (_, i) => `Chapter 1 line ${i + 1}`).join('\n\n');
const ch2Md = Array.from({ length: 40 }, (_, i) => `Chapter 2 line ${i + 1}`).join('\n\n');

const virtualConfig = {
  title: '物理化学 课本',
  streams: [
    { title: 'MD', files: ['ch1.md', 'ch2.md'] },
    { title: 'PDF', files: ['part1.pdf', 'part2.pdf'] },
  ],
};

function makeTree() {
  return {
    name: 'Fixture',
    path: '',
    type: 'folder',
    children: [
      { name: 'long.md', path: 'long.md', type: 'file', size: longNote.length },
      { name: 'chat.md', path: 'chat.md', type: 'file', size: agentDoc.length },
      { name: 'short.md', path: 'short.md', type: 'file', size: 32 },
      { name: 'paper.pdf', path: 'paper.pdf', type: 'file', size: 2048 },
      {
        name: 'book',
        path: 'book',
        type: 'folder',
        virtualDocument: {
          path: 'book',
          title: virtualConfig.title,
          revision: 'v1',
          streams: [
            {
              title: 'MD',
              files: [
                { path: 'book/ch1.md', title: 'ch1', kind: 'markdown', headings: [], size: ch1Md.length },
                { path: 'book/ch2.md', title: 'ch2', kind: 'markdown', headings: [], size: ch2Md.length },
              ],
            },
            {
              title: 'PDF',
              files: [
                { path: 'book/part1.pdf', title: 'part1', kind: 'pdf', headings: [], size: 2048 },
                { path: 'book/part2.pdf', title: 'part2', kind: 'pdf', headings: [], size: 2048 },
              ],
            },
          ],
        },
        children: [
          { name: 'ch1.md', path: 'book/ch1.md', type: 'file', size: ch1Md.length },
          { name: 'ch2.md', path: 'book/ch2.md', type: 'file', size: ch2Md.length },
          { name: 'part1.pdf', path: 'book/part1.pdf', type: 'file', size: 2048 },
          { name: 'part2.pdf', path: 'book/part2.pdf', type: 'file', size: 2048 },
        ],
      },
    ],
  };
}

async function mountWorkspace(page: import('@playwright/test').Page) {
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(async tree => {
    const load = (path: string) => import(path);
    const [React, ReactDOM, { default: Workspace }, store, { documents }, maintenance, { materialThemeCss }, { pageColorsCss }] = await Promise.all([
      load('/node_modules/.vite/deps/react.js'),
      load('/node_modules/.vite/deps/react-dom_client.js'),
      load('/src/components/Workspace.tsx'),
      load('/src/lib/store.ts'),
      load('/src/lib/documents.ts'),
      load('/src/lib/vaultMaintenance.ts'),
      load('/src/lib/materialTheme.ts'),
      load('/src/lib/pageColors.ts'),
    ]);
    document.getElementById('root')!.hidden = true;
    const host = document.createElement('div');
    host.id = 'tab-pos-fixture';
    host.style.cssText = 'position:fixed;inset:0';
    document.body.append(host);
    store.useStore.setState({
      tree,
      filePaths: ['long.md', 'chat.md', 'short.md', 'paper.pdf', 'book/ch1.md', 'book/ch2.md', 'book/part1.pdf', 'book/part2.pdf'],
    });
    const { publishVirtualDocuments } = await load('/src/lib/virtualDocuments.ts');
    publishVirtualDocuments(tree);
    await store.useStore.getState().loadUiState();
    maintenance.bindVaultMaintenance(new EventTarget());
    const h = (React.default ?? React).createElement;
    (ReactDOM.createRoot ?? ReactDOM.default.createRoot)(host).render(
      h('div', { className: 'app', style: { height: '100%', gridTemplateRows: '0 1fr', gridTemplateColumns: '1fr' } }, h(Workspace)),
    );
    (window as any).tabPosFixture = { ...store, documents, materialThemeCss, pageColorsCss };
  }, makeTree());
}

test('PDF and virtual document scroll containers reuse default and custom page colors', async ({ page, expectedErrors }, testInfo) => {
  expectedErrors.length = 0;
  let savedUiState: Record<string, unknown> = {};
  await page.route('**/api/**', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname === '/api/vault-identity' || url.pathname === '/api/writing') return route.fallback();
    if (url.pathname.replace(/\/$/, '') === '/api/uistate') {
      if (req.method() === 'PUT') { savedUiState = req.postDataJSON(); return route.fulfill({ json: { ok: true } }); }
      return route.fulfill({ json: savedUiState });
    }
    if (url.pathname === '/api/drafts') return route.fulfill({ json: { ok: true } });
    if (url.pathname === '/api/files/content') {
      const p = url.searchParams.get('path') ?? '';
      if (p.endsWith('.pdf')) {
        const bytes = makePdfFixture({ pages: 4, outline: false });
        return route.fulfill({ contentType: 'application/pdf', headers: { 'Accept-Ranges': 'bytes' }, body: req.method() === 'HEAD' ? Buffer.alloc(0) : bytes });
      }
      if (p === 'book/ch1.md') return route.fulfill({ json: { path: p, content: ch1Md, revision: 'v1', vault: 'browser-fixture' } });
      if (p === 'book/ch2.md') return route.fulfill({ json: { path: p, content: ch2Md, revision: 'v1', vault: 'browser-fixture' } });
      return route.fulfill({ json: { path: p, content: '# Short\n\nBody', revision: 'v1', vault: 'browser-fixture' } });
    }
    if (url.pathname === '/api/property-types') return route.fulfill({ json: { types: {} } });
    return route.fulfill({ json: { hits: [], enabled: false, matches: [], backlinks: [] } });
  });

  await mountWorkspace(page);
  await page.evaluate(async () => {
    const f = (window as any).tabPosFixture;
    document.body.classList.remove('theme-light');
    document.body.classList.add('theme-dark');
    let dyn = document.getElementById('shale-dynamic-theme') as HTMLStyleElement | null;
    if (!dyn) { dyn = document.createElement('style'); dyn.id = 'shale-dynamic-theme'; document.head.append(dyn); }
    dyn.textContent = f.materialThemeCss('#7855a4');
    await f.useStore.getState().openFile('paper.pdf');
  });

  const pdfPages = page.locator('#tab-pos-fixture .main-pane .pdf-pages');
  await expect(pdfPages.locator('.pdf-page-surface.is-ready').first()).toBeVisible();
  // Default dark page color (#1e1e1e = rgb(30, 30, 30)), NOT the purple theme surface.
  await expect(pdfPages).toHaveCSS('background-color', 'rgb(30, 30, 30)');
  await page.screenshot({ path: testInfo.outputPath('pdf-default-dark.png') });

  // Custom dark page color propagates to .pdf-pages and inverted PDF paper.
  await page.evaluate(() => {
    const f = (window as any).tabPosFixture;
    let style = document.getElementById('shale-page-colors') as HTMLStyleElement | null;
    if (!style) { style = document.createElement('style'); style.id = 'shale-page-colors'; document.head.append(style); }
    style.textContent = f.pageColorsCss('#f8f4e8', '#182028');
  });
  await expect(pdfPages).toHaveCSS('background-color', 'rgb(24, 32, 40)');
  await expect.poll(() => pdfPages.locator('.pdf-page-paint canvas').first().evaluate(el => getComputedStyle(el).filter)).toContain('url(');
  await page.screenshot({ path: testInfo.outputPath('pdf-custom-dark.png') });

  // Light mode custom page color.
  await page.evaluate(() => {
    document.body.classList.remove('theme-dark');
    document.body.classList.add('theme-light');
  });
  await expect(pdfPages).toHaveCSS('background-color', 'rgb(248, 244, 232)');

  // Virtual document scroll area also reuses page color.
  await page.evaluate(async () => {
    document.body.classList.remove('theme-light');
    document.body.classList.add('theme-dark');
    await (window as any).tabPosFixture.useStore.getState().openFile('book');
  });
  const virtualScroll = page.locator('#tab-pos-fixture .main-pane .virtual-document-scroll');
  await expect(virtualScroll).toBeVisible();
  await expect(virtualScroll).toHaveCSS('background-color', 'rgb(24, 32, 40)');
});

test('auto-remembers last reading position for Markdown, Agent Page, PDF and Virtual Document tabs and clears on close', async ({ page, expectedErrors }) => {
  expectedErrors.length = 0;
  let savedUiState: Record<string, unknown> = {};
  const pdf12 = makePdfFixture({ pages: 12, outline: false });
  const pdf6 = makePdfFixture({ pages: 6, outline: false });

  await page.route('**/api/**', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname === '/api/vault-identity' || url.pathname === '/api/writing') return route.fallback();
    if (url.pathname.replace(/\/$/, '') === '/api/uistate') {
      if (req.method() === 'PUT') { savedUiState = req.postDataJSON(); return route.fulfill({ json: { ok: true } }); }
      return route.fulfill({ json: savedUiState });
    }
    if (url.pathname === '/api/drafts') return route.fulfill({ json: { ok: true } });
    if (url.pathname === '/api/files/content') {
      const p = url.searchParams.get('path') ?? '';
      if (p === 'paper.pdf') return route.fulfill({ contentType: 'application/pdf', headers: { 'Accept-Ranges': 'bytes' }, body: req.method() === 'HEAD' ? Buffer.alloc(0) : pdf12 });
      if (p === 'book/part1.pdf' || p === 'book/part2.pdf') return route.fulfill({ contentType: 'application/pdf', headers: { 'Accept-Ranges': 'bytes' }, body: req.method() === 'HEAD' ? Buffer.alloc(0) : pdf6 });
      const content = p === 'long.md' ? longNote : p === 'chat.md' ? agentDoc : p === 'book/ch1.md' ? ch1Md : p === 'book/ch2.md' ? ch2Md : '# Short\n\nHi';
      return route.fulfill({ json: { path: p, content, revision: 'v1', vault: 'browser-fixture' } });
    }
    if (url.pathname === '/api/property-types') return route.fulfill({ json: { types: {} } });
    return route.fulfill({ json: { hits: [], enabled: false, matches: [], backlinks: [] } });
  });

  await mountWorkspace(page);

  // 1. Markdown note: scroll deep, flush, reload, verify restored; close tab, reopen -> back to top.
  await page.evaluate(async () => { await (window as any).tabPosFixture.useStore.getState().openFile('long.md'); });
  const mdScroller = page.locator('#tab-pos-fixture .main-pane [data-document-id="long.md"] .cm-scroller');
  await expect(mdScroller).toBeVisible();
  const mdTargetTop = await mdScroller.evaluate(el => {
    el.scrollTop = 2400;
    return el.scrollTop;
  });
  expect(mdTargetTop).toBeGreaterThan(1500);

  // 2. Agent Page: scroll up to Turn 3, flush, verify stays at Turn 3 across reload.
  await page.evaluate(async () => { await (window as any).tabPosFixture.useStore.getState().openFile('chat.md'); });
  const agentLog = page.locator('#tab-pos-fixture .main-pane .agent-log');
  await expect(agentLog.locator('.agent-message')).toHaveCount(16);
  await expect(agentLog.locator('.agent-message .agent-md .cm-editor').first()).toBeVisible();
  const turn3Id = 'msg-a-' + (3).toString(16).padStart(32, 'b');
  await agentLog.evaluate((el, id) => {
    const msg = el.querySelector<HTMLElement>(`[data-message-id="${id}"]`)!;
    el.scrollTop += msg.getBoundingClientRect().top - el.getBoundingClientRect().top + 180;
  }, turn3Id);
  await expect(page.locator('#tab-pos-fixture .main-pane .agent-scroll-bottom')).toBeVisible();

  // 3. Standalone PDF: scroll to page 5 mid-page, switch tab away and back, verify preserved.
  await page.evaluate(async () => { await (window as any).tabPosFixture.useStore.getState().openFile('paper.pdf'); });
  const pdfPages = page.locator('#tab-pos-fixture .main-pane .pdf-pages');
  await expect(pdfPages.locator('.pdf-page-surface.is-ready').first()).toBeVisible();
  await pdfPages.evaluate(el => {
    const slot = el.querySelector<HTMLElement>('[data-page-number="5"]')!;
    el.scrollTop += slot.getBoundingClientRect().top - el.getBoundingClientRect().top + slot.getBoundingClientRect().height * 0.4;
  });
  await expect.poll(() => page.evaluate(() => (window as any).tabPosFixture.useStore.getState().tabPositions['paper.pdf']?.page)).toBe(5);

  // Switch away to short.md and back to paper.pdf (unmounts and remounts PdfViewer).
  await page.evaluate(async () => {
    const s = (window as any).tabPosFixture.useStore.getState();
    await s.openFile('short.md');
    await s.showTab('paper.pdf');
  });
  await expect(pdfPages.locator('.pdf-page-surface.is-ready').first()).toBeVisible();
  await expect.poll(async () => pdfPages.evaluate(el => {
    const slot = el.querySelector<HTMLElement>('[data-page-number="5"]');
    if (!slot) return 9999;
    return Math.abs(el.getBoundingClientRect().top - slot.getBoundingClientRect().top - slot.getBoundingClientRect().height * 0.4);
  })).toBeLessThan(60);

  // 4. Virtual document: switch stream to PDF and scroll to part2.pdf page 3.
  await page.evaluate(async () => {
    const s = (window as any).tabPosFixture.useStore.getState();
    await s.openFile('book');
  });
  const vScroll = page.locator('#tab-pos-fixture .main-pane .virtual-document-scroll');
  await expect(vScroll).toBeVisible();
  await page.evaluate(async () => {
    const { getVirtualReading } = await import('/src/lib/virtualReading.ts');
    const reader = getVirtualReading('book', 'main')!;
    reader.selectStream('PDF');
    reader.go({ path: 'book/part2.pdf', page: 3 });
  });
  await expect(vScroll.locator('[data-virtual-source="book/part2.pdf"] [data-pdf-page="3"].is-ready')).toBeVisible({ timeout: 15000 });
  // Simulate user scroll to unlock navigation target so position captures cleanly.
  await vScroll.dispatchEvent('wheel', { deltaY: 1 });
  await vScroll.evaluate(el => { el.scrollTop += 40; });
  await expect.poll(() => page.evaluate(() => (window as any).tabPosFixture.useStore.getState().tabPositions['book']?.sourcePath)).toBe('book/part2.pdf');

  // Flush all open tab positions and perform a full browser reload (simulating app restart).
  await page.evaluate(async () => { await (window as any).tabPosFixture.flushWorkspaceState(); });
  expect((savedUiState.tabPositions as Record<string, unknown>)['long.md']).toBeTruthy();
  expect((savedUiState.tabPositions as Record<string, unknown>)['chat.md']).toBeTruthy();
  expect((savedUiState.tabPositions as Record<string, unknown>)['paper.pdf']).toBeTruthy();
  expect((savedUiState.tabPositions as Record<string, unknown>)['book']).toBeTruthy();

  await page.reload();
  await mountWorkspace(page);

  // Active tab after reload is 'book': verify PDF stream and part2.pdf page 3 are restored!
  const vScrollAfter = page.locator('#tab-pos-fixture .main-pane .virtual-document-scroll');
  await expect(vScrollAfter.locator('[data-virtual-source="book/part2.pdf"] [data-pdf-page="3"].is-ready')).toBeVisible({ timeout: 15000 });
  await expect.poll(async () => vScrollAfter.evaluate(el => {
    const page3 = el.querySelector<HTMLElement>('[data-virtual-source="book/part2.pdf"] [data-page-number="3"]');
    if (!page3) return 9999;
    return Math.abs(page3.getBoundingClientRect().top - el.getBoundingClientRect().top);
  })).toBeLessThan(120);

  // Switch to background tab 'long.md' after reload: verify restored near scrollTop ~2400.
  await page.evaluate(async () => { await (window as any).tabPosFixture.useStore.getState().showTab('long.md'); });
  const mdScrollerAfter = page.locator('#tab-pos-fixture .main-pane [data-document-id="long.md"] .cm-scroller');
  await expect.poll(() => mdScrollerAfter.evaluate(el => el.scrollTop)).toBeGreaterThan(1500);

  // Switch to background tab 'chat.md' after reload: verify Turn 3 is near viewport top (not yanked to bottom!).
  await page.evaluate(async () => { await (window as any).tabPosFixture.useStore.getState().showTab('chat.md'); });
  const agentLogAfter = page.locator('#tab-pos-fixture .main-pane .agent-log');
  await expect(agentLogAfter.locator(`[data-message-id="${turn3Id}"] .agent-md .cm-editor`)).toBeVisible();
  await expect.poll(async () => agentLogAfter.evaluate((el, id) => {
    const msg = el.querySelector<HTMLElement>(`[data-message-id="${id}"]`);
    if (!msg) return 9999;
    return Math.abs(el.getBoundingClientRect().top - msg.getBoundingClientRect().top - 180);
  }, turn3Id)).toBeLessThan(80);
  const jump = page.locator('#tab-pos-fixture .main-pane .agent-scroll-bottom');
  await expect(jump).toBeVisible();

  // User input releases the saved-position lock before manual scrolling.
  await agentLogAfter.dispatchEvent('wheel', { deltaY: 1 });
  // A small layout change near the threshold must not toggle the button.
  for (const [gap, visible] of [[140, true], [100, false], [140, false], [180, true]] as const) {
    await agentLogAfter.evaluate(async (el, distance) => {
      el.scrollTop = el.scrollHeight - el.clientHeight - distance;
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    }, gap);
    await expect(jump).toBeVisible({ visible });
  }

  // Switch to background tab 'paper.pdf' after reload: verify page 5 mid-page is restored!
  await page.evaluate(async () => { await (window as any).tabPosFixture.useStore.getState().showTab('paper.pdf'); });
  const pdfPagesAfter = page.locator('#tab-pos-fixture .main-pane .pdf-pages');
  await expect(pdfPagesAfter.locator('[data-pdf-page="5"].is-ready')).toBeVisible({ timeout: 15000 });
  await expect.poll(async () => pdfPagesAfter.evaluate(el => {
    const slot = el.querySelector<HTMLElement>('[data-page-number="5"]');
    if (!slot) return 9999;
    return Math.abs(el.getBoundingClientRect().top - slot.getBoundingClientRect().top - slot.getBoundingClientRect().height * 0.4);
  })).toBeLessThan(60);

  // Closing 'long.md' prunes its saved position; reopening starts fresh at top.
  await page.evaluate(async () => {
    const s = (window as any).tabPosFixture.useStore.getState();
    await s.closeTab('long.md');
  });
  expect(await page.evaluate(() => (window as any).tabPosFixture.useStore.getState().tabPositions['long.md'])).toBeUndefined();
  await page.evaluate(async () => { await (window as any).tabPosFixture.useStore.getState().openFile('long.md'); });
  const mdReopened = page.locator('#tab-pos-fixture .main-pane [data-document-id="long.md"] .cm-scroller');
  await expect(mdReopened).toBeVisible();
  expect(await mdReopened.evaluate(el => el.scrollTop)).toBeLessThan(5);
});

test('editing keeps statistics current and reserves stable space only animating sustained disk writes', async ({ page }) => {
  let finish!: () => void;
  const gate = new Promise<void>(resolve => { finish = resolve; });
  let writes = 0;
  await page.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url());
    if (['/api/vault-identity', '/api/writing'].includes(url.pathname)) return route.fallback();
    if (url.pathname === '/api/files/content') {
      if (request.method() === 'PUT') {
        if (++writes === 2) await gate;
        return route.fulfill({ json: { ok: true, revision: String(writes) } });
      }
      return route.fulfill({ json: { path: url.searchParams.get('path'), content: 'abc', revision: '0', vault: 'browser-fixture' } });
    }
    return route.fulfill({ json: { types: {}, hits: [], enabled: false, matches: [], backlinks: [] } });
  });
  await mountWorkspace(page);
  await page.evaluate(async () => { await (window as any).tabPosFixture.useStore.getState().openFile('short.md'); });
  const bar = page.locator('#tab-pos-fixture .status-bar');
  const indicator = bar.locator('.save-activity m3e-loading-indicator');
  await expect(bar).toContainText('3 字符');
  const position = () => bar.locator('.view-mode-trigger').evaluate(button => button.getBoundingClientRect().left);
  const initial = await position();
  const bounds = await bar.evaluate(el => {
    const box = el.getBoundingClientRect(), parent = el.parentElement!.getBoundingClientRect();
    const gap = el.querySelector('.save-activity')!.nextElementSibling!.getBoundingClientRect().left
      - el.querySelector('.view-mode-trigger')!.getBoundingClientRect().right;
    return { right:parent.right-box.right, bottom:parent.bottom-box.bottom, narrow:box.width<parent.width, gap };
  });
  expect(bounds).toEqual({right:0,bottom:0,narrow:true,gap:8});
  await bar.evaluate(el => {
    const f = (window as any).tabPosFixture;
    f.saveIndicators = 0;
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof Element && node.querySelector('m3e-loading-indicator')) f.saveIndicators++;
      }
    }).observe(el.querySelector('.save-activity')!, { childList: true, subtree: true });
    const doc = f.documents.get('short.md');
    for (const text of ['abc西', 'abc中', 'abc中文']) doc.setText(text);
  });
  await expect(bar).toContainText('3 词');
  await expect(bar).toContainText('5 字符');
  await expect.poll(() => writes).toBe(1);
  await page.evaluate(async () => { await (window as any).tabPosFixture.documents.get('short.md').whenSaved(); });
  expect(await page.evaluate(() => (window as any).tabPosFixture.saveIndicators)).toBe(0);
  await page.evaluate(() => { (window as any).tabPosFixture.documents.get('short.md').setText('def中文'); });
  try {
    await expect(indicator).toHaveCount(1);
    expect(await position()).toBe(initial);
    expect(writes).toBe(2);
  } finally { finish(); }
  await expect(indicator).toHaveCount(0);
  expect(await position()).toBe(initial);
});

test('whiteboard reading pans with one or two fingers, rebases pinch zoom and prevents edits', async ({page}) => {
  const content = '---\nshale-board: 1\n---\n\n';
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/vault-identity' || url.pathname === '/api/writing') return route.fallback();
    if (url.pathname === '/api/files/content') return route.fulfill({ json: { path:'short.md', content, revision:'0', vault:'browser-fixture' } });
    return route.fulfill({ json: { types:{}, hits:[], enabled:false, matches:[], backlinks:[] } });
  });
  await mountWorkspace(page);
  await page.evaluate(async () => { await (window as any).tabPosFixture.useStore.getState().openFile('short.md'); });
  const board = page.locator('#tab-pos-fixture .whiteboard');
  const switcher = page.locator('#tab-pos-fixture .view-mode-trigger');
  await expect(board.locator('.board-tools')).toBeVisible();
  await switcher.click();
  await page.getByText('阅读模式',{exact:true}).click();
  await expect(board.locator('.board-tools')).toHaveCount(0);
  await expect(board).toHaveAttribute('data-reading','true');
  const sheet = board.locator('.board-paper');
  const cdp = await page.context().newCDPSession(page);
  const touch = (type:'touchStart'|'touchMove'|'touchEnd', ...xs:number[]) =>
    cdp.send('Input.dispatchTouchEvent',{type,touchPoints:xs.map((x,id)=>({x,y:300,id}))});
  await touch('touchStart',300);
  await touch('touchMove',360);
  await expect(sheet).toHaveCSS('left','60px');
  await touch('touchStart',360,560);
  await touch('touchMove',400,600);
  await expect(sheet).toHaveCSS('left','60px');
  const width = await sheet.evaluate(node => node.getBoundingClientRect().width);
  await touch('touchMove',420,620);
  await expect(sheet).toHaveCSS('left','80px');
  await touch('touchMove',400,640);
  await page.evaluate(()=>new Promise(requestAnimationFrame));
  await touch('touchMove',340,700);
  await expect.poll(() => sheet.evaluate(node => node.getBoundingClientRect().width)).toBeCloseTo(width*1.5,0);
  await expect(sheet).toHaveCSS('left','-140px');
  await touch('touchEnd',340);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:740,y:300,id:1}]});
  await expect(sheet).toHaveCSS('left','-100px');
  await touch('touchEnd');
  await page.mouse.click(430,300);
  for (const type of ['mousePressed','mouseMoved','mouseReleased'] as const) {
    await cdp.send('Input.dispatchMouseEvent',{type,pointerType:'pen',button:'left',
      buttons:type==='mouseReleased'?0:1,x:type==='mousePressed'?350:460,y:300,clickCount:1});
  }
  await page.keyboard.press('Control+z');
  await expect(board.locator('.board-block')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).tabPosFixture.documents.get('short.md').snapshot.text)).toBe(content);
  await switcher.click();
  await page.getByText('编辑白板',{exact:true}).click();
  await expect(board.locator('.board-tools')).toBeVisible();
});
