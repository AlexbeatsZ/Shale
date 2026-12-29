import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const base = process.platform === 'win32' ? path.join(os.tmpdir(), '.agents') : '/tmp/.agents';
await fs.mkdir(base, { recursive: true });
const root = await fs.mkdtemp(path.join(base, 'shale-code-scroll-'));
const vault = path.join(root, 'vault'), profile = path.join(root, 'profile'), file = '学习.md';
const id = () => crypto.randomUUID().replaceAll('-', '');
// A short line inside raw HTML uses a smaller font than the prose. Never
// use its height to re-estimate thousands of offscreen lines at once.
const original = ['---\nshale-page: agent\nagent-format: 3\nagent-id: ' + crypto.randomUUID() + '\n---',
  '@我{} ^msg-u-' + id(), '说明图像', '@助手{state=streaming} ^msg-a-' + id(),
  '前文\n'.repeat(3200), '## 临近代码', '说明\n'.repeat(48),
  '~~~html\n<div>\n' + '<span>x</span>\n}\n'.repeat(65) + '</div>\n~~~',
  '代码后正文\n'.repeat(60)].join('\n\n') + '\n';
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
  await page.setViewportSize({ width: 910, height: 1130 });
  const body = log.locator('.agent-turn-live .cm-content').first();
  await expect(body).toBeAttached({ timeout: 45000 });
  const box = await log.boundingBox();
  await page.mouse.move(box.x + box.width * .42, box.y + box.height * .56);
  await page.mouse.wheel(0, -100);
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(300);
    await body.evaluate(cm => {
      const view = cm.cmTile.root.view, log = cm.closest('.agent-log');
      const y = view.lineBlockAt(view.state.doc.toString().indexOf('## 临近代码')).top;
      log.scrollTop += cm.getBoundingClientRect().top + y - log.getBoundingClientRect().top - 40;
    });
  }
  await page.waitForTimeout(300);
  const normal = await body.evaluate(cm => cm.cmTile.root.view.defaultLineHeight);
  let previous = await log.evaluate(el => el.scrollTop), code = false, after = false;
  for (let i = 0; i < 60 && !after; i++) {
    await page.mouse.wheel(0, 115);
    await page.waitForTimeout(80);
    const [top, sample] = await log.evaluate(el => {
      const rect = el.getBoundingClientRect();
      const line = document.elementFromPoint(rect.x + rect.width * .6, rect.top + 100)?.closest('.cm-line');
      return [el.scrollTop, line?.textContent || ''];
    });
    assert.ok(top >= previous - 25, 'downward wheel jumped back ' + (previous - top) + 'px');
    previous = top;
    if (sample.includes('<span>')) {
      code = true;
      const height = await body.evaluate(cm => cm.cmTile.root.view.docView.measureTextSize().lineHeight);
      assert.ok(Math.abs(normal - height) < 1, 'code changed the prose height from ' + normal + ' to ' + height);
    }
    if (code && sample.includes('代码后正文')) after = true;
  }
  assert.ok(code && after, 'expected to pass the entire raw code block');
  console.log('PASS long interrupted response scrolls through raw code');
} finally {
  await app?.close();
  await fs.rm(root, { recursive: true, force: true });
}
