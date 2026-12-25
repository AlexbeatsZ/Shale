import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const [rawExecutablePath] = process.argv.slice(2);
if (!rawExecutablePath) throw new Error('Pass the packaged Shale application executable');
const executablePath = path.resolve(rawExecutablePath);

const temporary = path.join(os.tmpdir(), '.agents');
await fs.mkdir(temporary, { recursive: true });
const directory = await fs.mkdtemp(path.join(temporary, 'shale-export-pdf-'));
const vault = path.join(directory, 'vault');
const profile = path.join(directory, 'profile');
const output = path.resolve(process.env.SHALE_PDF_OUTPUT ?? path.join(directory, 'pdfs'));
await fs.mkdir(vault, { recursive: true });
await fs.mkdir(profile, { recursive: true });
await fs.mkdir(output, { recursive: true });

const userId = 'msg-u-11111111111111111111111111111111';
const answerId = 'msg-a-22222222222222222222222222222222';
const pins = [
  { path: '资料/微积分基础.md', label: '微积分基础.md · 第 2 段', text: '牛顿-莱布尼茨公式将定积分转化为原函数之差。', selection: true, version: 1 },
];
const encodedPins = Buffer.from(JSON.stringify(pins), 'utf8').toString('base64');
const agentNote = [
  '---',
  'shale-page: agent',
  'agent-format: 3',
  'agent-id: 11111111-2222-3333-4444-555555555555',
  '---',
  '',
  `@我{createdAt=2026-12-25T08%3A00%3A00.000Z} ^${userId}`,
  '',
  '请结合 [[微积分基础]] 帮我整理微积分基本定理，并举一个具体计算例子。',
  '',
  `<!--shale-pins:${userId} ${encodedPins}-->`,
  '',
  `@GPT-5.4{effort=high} ^${answerId}`,
  '',
  '结合 [[微积分基础]]，微积分基本定理的核心形式为：',
  '',
  '$$\\int_a^b f(x)\\,dx = F(b) - F(a)$$',
  '^eq-ftc',
  '',
  '由 [[^eq-ftc]] 可得一个直观例子：计算 $\\int_0^1 x^2\\,dx$。取原函数 $F(x)=\\frac{1}{3}x^3$，代入上下限得到 $\\frac{1}{3}$。',
  '',
  '> [!tip] 几何直觉',
  '> 导数刻画局部变化率，定积分累加无穷小增量，二者互为逆运算。',
  '',
  '```python',
  'def integral_x2(a: float, b: float) -> float:',
  '    return (b ** 3 - a ** 3) / 3',
  '```',
  '',
].join('\n');

await fs.mkdir(path.join(vault, '资料'), { recursive: true });
await fs.writeFile(path.join(vault, '资料', '微积分基础.md'), '# 微积分基础\n\n定积分与原函数。');
await fs.writeFile(path.join(vault, '学习对话.md'), agentNote);
await fs.writeFile(path.join(vault, '普通笔记.md'), '# 普通笔记\n\n包含行内引用 [[微积分基础]] 与公式 $E=mc^2$。');
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

let app;
try {
  app = await electron.launch({
    executablePath,
    args: [`--user-data-dir=${profile}`, '--use-mock-keychain', ...(process.platform === 'darwin' ? ['--shale-test-background'] : [])],
    cwd: directory,
    env,
    timeout: 120000,
  });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1360, height: 960 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 });

  const stubSaveDialog = async (targetPath) => {
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, targetPath);
  };

  const setTheme = async (mode) => {
    await page.evaluate(mode => window.dispatchEvent(new CustomEvent('settings-changed', {
      detail: { ui: { theme: 'shale-' + mode } },
    })), mode);
    await expect(page.locator('body')).toHaveClass(new RegExp('theme-' + mode));
  };

  const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
  const open = async (name) => {
    await page.keyboard.press(primary + '+o');
    await page.locator('.palette-input').fill(name);
    await page.locator('.palette-item').filter({ hasText: name }).first().click();
    await expect(page.locator('.palette-backdrop')).toHaveCount(0);
  };

  // 1. Export Agent Page in DARK theme via tab right-click menu
  await setTheme('dark');
  await open('学习对话');
  await expect(page.locator('.agent-page')).toBeVisible({ timeout: 20000 });
  const darkAgentPdf = path.join(output, 'agent-dark.pdf');
  await stubSaveDialog(darkAgentPdf);
  await page.locator('.tab-bar .tab.active').first().click({ button: 'right' });
  await page.locator('.context-menu').getByText('导出为 PDF…').click();
  await expect(page.locator('.toast')).toContainText('已导出 PDF：agent-dark.pdf', { timeout: 30000 });

  // 2. Export Agent Page in LIGHT theme via file tree right-click menu
  await setTheme('light');
  const lightAgentPdf = path.join(output, 'agent-light.pdf');
  await stubSaveDialog(lightAgentPdf);
  await page.locator('.tree-row').filter({ hasText: '学习对话' }).first().click({ button: 'right' });
  await page.locator('.context-menu').getByText('导出为 PDF…').click();
  await expect(page.locator('.toast')).toContainText('已导出 PDF：agent-light.pdf', { timeout: 30000 });

  // 3. Export regular Markdown note in DARK theme via command palette
  await setTheme('dark');
  await open('普通笔记');
  await expect(page.locator('.workspace .main-pane [data-document-id="普通笔记.md"]')).toBeVisible({ timeout: 20000 });
  const darkNotePdf = path.join(output, 'note-dark.pdf');
  await stubSaveDialog(darkNotePdf);
  await page.keyboard.press(primary + '+p');
  await page.locator('.palette-input').fill('导出当前文档为 PDF');
  await page.locator('.palette-item').filter({ hasText: '导出当前文档为 PDF' }).first().click();
  await expect(page.locator('.toast')).toContainText('已导出 PDF：note-dark.pdf', { timeout: 30000 });

  const stats = {};
  for (const file of [darkAgentPdf, lightAgentPdf, darkNotePdf]) {
    const bytes = await fs.readFile(file);
    assert.ok(bytes.subarray(0, 5).equals(Buffer.from('%PDF-')), `${file} must start with %PDF-`);
    assert.ok(bytes.length > 5000, `${file} should be a non-trivial PDF (got ${bytes.length} bytes)`);
    stats[path.basename(file)] = bytes.length;
  }
  console.log(JSON.stringify({ ok: true, output, stats }));
} finally {
  if (app) {
    await Promise.all([
      app.waitForEvent('close', { timeout: 25000 }),
      app.evaluate(({ app }) => { setImmediate(() => app.quit()); }),
    ]).catch(() => app.close());
  }
  await fs.rm(directory, { recursive: true, force: true });
}
