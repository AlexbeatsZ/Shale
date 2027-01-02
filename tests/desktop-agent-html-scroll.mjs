import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const base = process.platform === 'win32' ? path.join(os.tmpdir(), '.agents') : '/tmp/.agents';
await fs.mkdir(base, { recursive: true });
const root = await fs.mkdtemp(path.join(base, 'shale-html-scroll-'));
const vault = path.join(root, 'vault'), profile = path.join(root, 'profile'), file = '学习.md';
const id = () => crypto.randomUUID().replaceAll('-', '');
const preview = height => '~~~html\n<div style="height:' + height + 'px">交互图</div>\n~~~';
const original = ['---\nshale-page: agent\nagent-format: 3\nagent-id: ' + crypto.randomUUID() + '\n---',
  '@我{} ^msg-u-' + id(), '画两幅图', '@助手{} ^msg-a-' + id(), '示意图如下',
  '~~~mermaid\nflowchart TD\nA-->B\n~~~', '流程图后',
  '~~~svg\n<svg xmlns="http://www.w3.org/2000/svg" width="360" height="120"><text x="10" y="20">S</text></svg>\n~~~',
  '| 列 |\n| --- |\n| $x$ |', '图表后正文',
  // Keep these outside one another's initial CodeMirror viewport so the
  // two independent anchor corrections cannot coalesce in one resize.
  preview(1600), ...Array.from({ length: 32 }, (_, i) => '图间说明 ' + i), '下一幅图', preview(1280),
  ...Array.from({ length: 30 }, (_, i) => '图后说明 ' + i)].join('\n\n') + '\n';
let app;
try {
  await fs.mkdir(vault);
  await fs.mkdir(path.join(profile, 'server-data'), { recursive: true });
  await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault }));
  await fs.writeFile(path.join(profile, 'server-data', 'uistate.json'), JSON.stringify({
    tabs: [{path: file}], activePath: file, leftOpen: false, rightOpen: false,
  }));
  await fs.writeFile(path.join(vault, file), original);
  app = await electron.launch({ executablePath: path.resolve(process.argv[2]),
    args: ['--user-data-dir=' + profile, '--use-mock-keychain', ...(process.platform === 'darwin' ? ['--shale-test-background'] : [])],
    env: { ...process.env, HOME: root, USERPROFILE: root } });
  const page = await app.firstWindow();
  const log = page.locator('.agent-log');
  await expect(log.getByText('图后说明 29', {exact:true})).toBeInViewport({timeout:60000});
  await log.evaluate(el => {
    const previous = new WeakMap();
    window.expansions = [];
    function sample() {
      for (const frame of el.querySelectorAll('.cm-html-preview iframe')) {
        const rect = frame.getBoundingClientRect(), last = previous.get(frame);
        if (last && rect.height - last.height > 800) {
          window.expansions.push({ height: rect.height, drift: rect.bottom - last.bottom });
        }
        previous.set(frame, rect);
      }
    }
    el.addEventListener('scroll', sample);
    new ResizeObserver(sample).observe(el.firstElementChild);
    sample();
  });
  const box = await log.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (const direction of [-1, 1, -1]) {
    for (let i = 0; i < 115; i++) {
      await page.mouse.wheel(0, direction * 80);
      await page.waitForTimeout(45);
      if (await log.evaluate((el, d) => d < 0 ? el.scrollTop === 0 : el.scrollHeight - el.clientHeight - el.scrollTop <= 1, direction)) break;
    }
    await expect(log.getByText(direction < 0 ? '画两幅图' : '图后说明 29', {exact:true})).toBeInViewport();
    const changes = await page.evaluate(() => window.expansions);
    console.log('Preview expansions', changes);
    assert.deepEqual(changes.map(x => x.height), [1280, 1600], 'Both previews expand once, even after remount');
    for (const {drift} of changes) assert.ok(Math.abs(drift) <= 100, 'Content moved farther than one wheel step');
  }
  // Reproduce a late layout change after the wheel gesture has finished.
  // Change the actual block boxes together, then shrink them in two steps.
  const marker = log.getByText('图表后正文', { exact: true });
  await expect(log.locator('.cm-mermaid > div > svg')).toBeAttached();
  await expect(log.locator('.cm-svg-diagram iframe')).toBeAttached();
  await marker.evaluate(el => {
    const root = el.closest('.agent-log');
    root.scrollTop += el.getBoundingClientRect().top - root.getBoundingClientRect().top - 150;
  });
  await expect(marker).toBeInViewport();
  await page.waitForTimeout(200);
  const beforeWheel = await log.evaluate(el => el.scrollTop);
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height / 2);
  await page.mouse.wheel(0, -60);
  await expect.poll(() => log.evaluate(el => el.scrollTop)).toBeLessThan(beforeWheel);
  await page.waitForTimeout(250);
  const position = () => marker.evaluate(el => el.getBoundingClientRect().top);
  const start = await position();
  for (const padding of [230, 90, 0]) {
    const delta = await log.evaluate((root, px) => {
      const old = root.scrollHeight;
      for (const selector of ['.cm-svg-diagram', '.cm-mermaid', '.cm-table-wrap']) {
        root.querySelector(selector).style.paddingBottom = px ? px + 'px' : '';
      }
      return root.scrollHeight - old;
    }, padding);
    assert.ok(Math.abs(delta) > 200, 'The blocks must actually reflow');
    await expect.poll(position).toBeCloseTo(start, 0);
    await page.waitForTimeout(120);
    assert.ok(Math.abs(await position() - start) <= 1, 'A second correction moved the text');
  }
  assert.equal(await fs.readFile(path.join(vault, file), 'utf8'), original);
  console.log('PASS agent HTML scroll');
} finally {
  await app?.close();
  await fs.rm(root, { recursive: true, force: true });
}
