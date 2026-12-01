import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { _electron as electron, expect } from '@playwright/test';

const base = process.platform === 'win32' ? path.join(os.tmpdir(), '.agents') : '/tmp/.agents';
await fs.mkdir(base, { recursive: true });
const fixture = await fs.mkdtemp(path.join(base, 'shale-tab-original-'));
const vault = path.join(fixture, 'vault'), profile = path.join(fixture, 'profile');
await fs.mkdir(path.join(vault, '.shale'), { recursive: true }); await fs.mkdir(profile);
await fs.writeFile(path.join(vault, '.shale/writing.jsonc'), JSON.stringify({ version: 1, latex: {}, linter: { lintOnSave: false }, hotkeys: {} }));
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
const cases = [
  ['Paragraph', 'alpha beta', '    alpha beta'],
  ['Heading', '# Title', '    # Title'],
  ['List', '- parent\n  - child\n\nTail', '    - parent\n      - child\n\nTail'],
  ['Quote', '> quote text', '>     quote text'],
];
for (const [name, original] of cases) await fs.writeFile(path.join(vault, name + '.md'), original);
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ executablePath: path.resolve(process.argv[2]), args: [`--user-data-dir=${profile}`, '--use-mock-keychain'], env, cwd: fixture, timeout: 120000 });
try {
  const page = await app.firstWindow();
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 120000 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 });
  const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
  for (const [name, original, indented] of cases) {
    await page.keyboard.press(`${primary}+o`); await page.locator('.palette-input').fill(name); await page.keyboard.press('Enter');
    const content = page.locator('.workspace .main-pane .cm-content');
    await expect(content).toContainText(name === 'List' ? 'parent' : name === 'Heading' ? 'Title' : name === 'Quote' ? 'quote' : 'alpha');
    await content.focus();
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home');
    if (name === 'Paragraph') for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Tab'); await page.keyboard.press(`${primary}+s`);
    await expect.poll(() => fs.readFile(path.join(vault, name + '.md'), 'utf8')).toBe(indented);
    await content.focus(); await page.keyboard.press(name === 'List' ? `${primary}+z` : 'Shift+Tab'); await page.keyboard.press(`${primary}+s`);
    await expect.poll(() => fs.readFile(path.join(vault, name + '.md'), 'utf8')).toBe(original);
  }
  const result = { passed: true, fixture, cases: cases.map(([name]) => name), actualKeyboard: true, diskReadback: true };
  await fs.writeFile(path.join(fixture, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally { await app.close(); }
