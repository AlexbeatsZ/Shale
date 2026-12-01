import { test, expect } from './test';
import type { Page } from '@playwright/test';

async function mount(page: Page, source: string) {
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.evaluate(() => window.renderHarness.cursor(0, window.renderHarness.source(0).length));
  await expect(page.locator('[data-render-pending]')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
}

async function selectTexProfile(page: Page, preamble: string, physics = false) {
  return page.evaluate(async ({ preamble, physics }) => {
    const { activateMathProfile, mathConfigurationRevision } = await import('/src/lib/mathjax.ts');
    const { prepareMathProfile } = await import('/src/lib/mathPreamble.ts');
    const packages = physics ? ['physics', 'mhchem'] : ['braket', 'mhchem'];
    await activateMathProfile(await prepareMathProfile({ packages, preamble }));
    return mathConfigurationRevision();
  }, { preamble, physics });
}

test('native differentials and operators match the STEM preamble layout', async ({ page }) => {
  const personal = '\\newcommand{\\TS}{\\ddagger}';
  const previous = [
    '\\newcommand{\\dd}{\\mathop{}\\!\\mathrm{d}}', personal,
    '\\DeclareMathOperator{\\sech}{sech}', '\\DeclareMathOperator{\\csch}{csch}',
    '\\DeclareMathOperator{\\arccot}{arccot}'
  ].join('\n');
  const source = [
    'Integral $\\int_0^1 f(x)\\dd{x}$, differential $T\\dd S=\\dd(TS)$ and transition state $\\TS$.',
    '$$\n\\frac{\\dd[\\ce{M1}]}{\\dd[\\ce{M2}]}\n$$',
    '$$\n\\frac{\\dd^{2}{x}}{\\dd{t}^{2}}+\\sech^{2}x-\\csch^{2}x+\\arccot x\n$$',
    'Script $A_{\\dd x}^{\\sech x}$.'
  ].join('\n\n') + '\n\nTail';
  await mount(page, source);

  const capture = async (preamble: string) => {
    const revision = await selectTexProfile(page, preamble);
    const formulae = page.locator('mjx-container[data-math-profile-revision="' + revision + '"]');
    await expect(formulae).toHaveCount(12);
    await expect(formulae.locator('[data-mml-node="merror"]')).toHaveCount(0);
    await expect(formulae.locator('use[data-c="2021"]')).toHaveCount(2);
    await expect(formulae.locator('use[data-c="64"]').first()).toBeAttached();
    return formulae.evaluateAll(results => results.map(result => {
      const svg = result.querySelector('svg')!;
      return {
        box: svg.getAttribute('viewBox'),
        paths: [...svg.querySelectorAll('path')].map(path => path.getAttribute('d')),
        layout: [...svg.querySelectorAll('[data-mml-node], use')].map(element =>
          ['data-mml-node', 'data-c', 'transform'].map(attribute => element.getAttribute(attribute))),
      };
    }));
  };
  const expected = await capture(previous);
  expect(await capture(personal)).toEqual(expected);
  const commands = await page.evaluate(async () => (await import('/src/lib/mathjax.ts')).mathCommandNames());
  expect(commands).toEqual(expect.arrayContaining(['\\dd', '\\sech', '\\csch', '\\arccot', '\\TS', '\\transitionstatesymbol']));
  const chemistry = page.locator('[data-slot="1"] mjx-container[aria-label*="M1"]');
  await expect(chemistry.locator('use[data-c="5B"]')).toHaveCount(2);
  await expect(chemistry.locator('use[data-c="5D"]')).toHaveCount(2);
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
});

test('the explicitly selected Physics package continues to own its differential', async ({ page }) => {
  await mount(page, 'Differential $\\dd[2]{x}$.\n\nTail');
  const reading = page.locator('[data-slot="1"] mjx-container');
  await expect(reading.locator('use[data-c="5B"]')).toHaveCount(1);
  await expect(reading.locator('[data-mml-node="msup"]')).toHaveCount(0);
  const revision = await selectTexProfile(page, '', true);
  await expect(reading).toHaveAttribute('data-math-profile-revision', String(revision));
  await expect(reading.locator('use[data-c="5B"], [data-mml-node="merror"]')).toHaveCount(0);
  await expect(reading.locator('[data-mml-node="msup"] use[data-c="32"]')).toHaveCount(1);
});

test('the chemmacros transition-state symbol preserves rule proportions and inherits ink', async ({ page }) => {
  const symbol = '\\transitionstatesymbol';
  await mount(page, 'Inline $' + symbol + '$, script $A_{' + symbol + '}$.\n\n$$\n' + symbol + '\n$$\n\nTail');
  const revision = await selectTexProfile(page, '');
  const reading = page.locator('[data-slot="1"] mjx-container[data-math-profile-revision="' + revision + '"]');
  await expect(reading).toHaveCount(3);
  await expect(reading.locator('[data-mml-node="merror"]')).toHaveCount(0);
  const shape = async (index: number) => reading.nth(index).locator('svg').evaluate(svg => {
    const [vertical, lower, upper] = [...svg.querySelectorAll('rect')].map(rect => {
      const matrix = rect.getCTM()!;
      const point = new DOMPoint(rect.x.baseVal.value, rect.y.baseVal.value).matrixTransform(matrix);
      return { x: point.x, y: point.y, width: rect.width.baseVal.value * matrix.a,
        height: Math.abs(rect.height.baseVal.value * matrix.d), units: rect.height.baseVal.value };
    });
    const ex = vertical.height / 1.3;
    return {
      verticalHeight: vertical.height,
      dimensions: [vertical.width / ex, (vertical.x - lower.x) / ex, lower.width / ex, lower.height / ex,
        (vertical.y - lower.y) / ex, (vertical.y - upper.y) / ex, upper.width / ex, upper.height / ex,
        (svg as SVGSVGElement).viewBox.baseVal.width / vertical.units * 1.3],
    };
  });
  const inline = await shape(0);
  expect(await shape(1).then(value => value.verticalHeight)).toBeLessThan(inline.verticalHeight);
  for (const index of [0, 2]) {
    const measured = (await shape(index)).dimensions;
    const expected = [.05, .6, 1.3, .05, .4, .85, 1.3, .05, 1.5];
    measured.forEach((value, offset) => expect(value).toBeCloseTo(expected[offset], 2));
  }
  await page.addStyleTag({ content: '.cm-math-body { color: rgb(245, 230, 200) !important; }' });
  await expect(reading.locator('rect')).toHaveCount(9);
  expect(await reading.locator('rect').evaluateAll(rects => rects.map(rect => getComputedStyle(rect).fill)))
    .toEqual(Array(9).fill('rgb(245, 230, 200)'));
  await page.evaluate(() => window.renderHarness.preparePrint());
  const print = page.frameLocator('iframe.note-print-frame');
  await expect(print.locator('mjx-container rect[fill="currentColor"]')).toHaveCount(9);
});

test('contour integrals and diagonal dots use native glyphs in the editor, reader and print', async ({ page }) => {
  const inline = '\\oiint_S^T+\\oiiint_V';
  const display = '\\oiint\\limits_S^T+\\oiiint\\nolimits_V^W';
  const matrix = '\\begin{pmatrix}1 & \\iddots \\\\ \\ddots & 1\\end{pmatrix}';
  const scripts = 'A_{\\ddots}^{\\iddots}';
  const source = 'Inline $' + inline + '$, scripts $' + scripts + '$.\n\n' +
    '$$\n' + display + '\n$$\n\n$$\n' + matrix + '\n$$\n\nTail';
  await mount(page, source);

  const verify = async (formula: (tex: string) => ReturnType<Page['locator']>) => {
    for (const [tex, glyphs] of [[inline, ['222F', '2230']], [display, ['222F', '2230']],
      [matrix, ['22F0', '22F1']], [scripts, ['22F0', '22F1']]] as const) {
      const result = formula(tex);
      await expect(result).toHaveCount(1);
      await expect(result.locator('svg text, [data-mml-node="merror"]')).toHaveCount(0);
      for (const glyph of glyphs) {
        await expect(result.locator('use[data-c="' + glyph + '"]')).toHaveCount(1);
        await expect(result.locator('path[id$="-' + glyph + '"]')).toHaveAttribute('d', /^M/);
      }
    }
    for (const glyph of ['222F', '2230']) {
      const path = 'path[id$="-' + glyph + '"]';
      expect(await formula(inline).locator(path).getAttribute('d'))
        .not.toEqual(await formula(display).locator(path).getAttribute('d'));
    }
    await expect(formula(display).locator('[data-mml-node="munderover"] use[data-c="222F"]')).toHaveCount(1);
    await expect(formula(display).locator('[data-mml-node="msubsup"] use[data-c="2230"]')).toHaveCount(1);
  };

  const formulaSelector = (tex: string) => 'mjx-container[aria-label*=' + JSON.stringify(tex) + ']';
  for (const slot of [0, 1]) {
    await verify(tex => page.locator('[data-slot="' + slot + '"] ' + formulaSelector(tex)));
  }
  await page.evaluate(() => window.renderHarness.preparePrint());
  const print = page.frameLocator('iframe.note-print-frame');
  await verify(tex => print.locator(formulaSelector(tex)));
});

/** Verify the font that painted glyphs, not just a declared CSS fallback list. */
async function paintedFonts(page: Page, slot: number) {
  const probes = await page.evaluate(slot => {
    const body = document.querySelector<HTMLElement>(`[data-slot="${slot}"] .cm-content > .cm-line`)!;
    const nodes = [body, ...document.querySelectorAll<SVGTextElement>(`[data-slot="${slot}"] svg text`)]
      .filter(node => /[\u3400-\u9fff]/.test(node.textContent ?? ''));
    return nodes.map((node, i) => {
      node.setAttribute('data-font-probe', String(i));
      return { selector: `[data-slot="${slot}"] [data-font-probe="${i}"]`, text: node.textContent,
        family: getComputedStyle(node).fontFamily };
    });
  }, slot);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument');
    const result = [];
    for (const probe of probes) {
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: probe.selector });
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      result.push({ ...probe, fonts: fonts.map(font => ({ family: font.familyName, custom: font.isCustomFont, glyphs: font.glyphCount })) });
    }
    return result;
  } finally { await cdp.detach(); }
}

test('formula Chinese uses the same bundled fallback font as body text in both views', async ({ page }, info) => {
  const source = '外部中文正文\n\n直接中文 $中文$\n\n普通文本 $\\text{中文正文}$\n\n粗体 $\\textbf{中文粗体}$\n\n' +
    '> [!info]+ 中文字体\n> $$x+\\text{中文标签}+\\mathrm{中文}$$\n\nTail';
  await mount(page, source);
  await expect(page.locator('[data-slot="1"] [data-mathjax-version]')).toHaveCount(4);
  for (const slot of [0, 1]) {
    const rows = await paintedFonts(page, slot);
    await info.attach('painted-chinese-fonts-' + slot, { body: JSON.stringify(rows), contentType: 'application/json' });
    expect(rows.length).toBeGreaterThan(4);
    const bodyFonts = rows[0].fonts.map(font => font.family);
    expect(bodyFonts.some(family => /Noto Serif SC/i.test(family))).toBe(true);
    for (const row of rows.slice(1)) {
      expect(row.fonts.some(font => bodyFonts.includes(font.family)), row.text ?? '').toBe(true);
    }
  }
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.screenshot({ path: info.outputPath('formula-chinese-fonts.png'), fullPage: true });
});

test('formula text metrics and cached SVG follow the effective body font family', async ({ page }, info) => {
  const source = '外部中文正文 Text123\n\n公式 $\\text{中文 Text123}+x_i$\n\n$$\\text{中文 Text123}+x_i$$\n\nTail';
  await mount(page, source);
  const capture = () => page.locator('[data-slot="1"] .cm-math-body').evaluateAll(bodies => bodies.map(body => {
    const text = body.querySelector('svg [data-mml-node="mtext"] text'), svg = body.querySelector('svg');
    // Mid-render formulas have no SVG yet; polls retry until every formula is drawn.
    if (!text || !svg) return null as never;
    return { family: getComputedStyle(text).fontFamily, textWidth: text.getBoundingClientRect().width,
      viewBox: svg.getAttribute('viewBox'), mathPaths: svg.querySelectorAll('path').length };
  }));
  const initial = await capture();
  const style = await page.addStyleTag({ content: ':root{--font-text:"Noto Serif SC",serif}' });
  // Reopen the same source under another effective font. Equal TeX/size/width
  // must not retrieve SVG metrics cached for the previous host's font family.
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await expect.poll(async () => (await capture()).every(row => row?.family.startsWith('"Noto Serif SC"'))).toBe(true);
  await page.evaluate(() => document.fonts.ready);
  const changed = await capture();
  for (let i = 0; i < changed.length; i++) {
    expect(Math.abs(changed[i].textWidth - initial[i].textWidth)).toBeGreaterThan(.5);
    expect(changed[i].viewBox).not.toBe(initial[i].viewBox);
    expect(changed[i].mathPaths).toBeGreaterThan(0);
  }
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await expect(page.locator('[data-render-pending]')).toHaveCount(0);
  await expect.poll(capture).toEqual(changed);
  await style.evaluate(style => style.remove());
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await expect.poll(capture).toEqual(initial);
  await info.attach('font-family-cache-metrics', { body: JSON.stringify({ initial, changed }), contentType: 'application/json' });
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
});

test('formula previews, native and explicit numbers and print use the body fallback chain', async ({ page }, info) => {
  const source = '外部中文正文\n\n行内 $\\text{预览中文}+x$\n\n$$\\text{块中文}+x$$ ^eq-font\n\n' +
    '$$x\\tag{中文编号}$$\n\nTail';
  await mount(page, source);
  const reading = page.locator('[data-slot="1"]');
  await expect(reading.locator('.cm-equation-number')).toHaveCount(1);
  const family = await reading.locator('.cm-content').evaluate(el => getComputedStyle(el).fontFamily);
  expect(await reading.locator('.cm-equation-number').evaluate(el => getComputedStyle(el).fontFamily)).toBe(family);
  const explicit = reading.locator('svg text').filter({ hasText: '中文编号' });
  await expect(explicit).toHaveCount(1);
  expect(await explicit.evaluate(el => getComputedStyle(el).fontFamily)).toBe(family);
  await page.evaluate(pos => window.renderHarness.cursor(0, pos), source.indexOf('\\text{预览中文}') + 5);
  const tooltip = page.locator('.cm-tooltip-cursor svg text').filter({ hasText: '预览中文' });
  await expect(tooltip).toHaveCount(1);
  expect(await tooltip.evaluate(el => getComputedStyle(el).fontFamily)).toBe(family);
  await page.screenshot({ path: info.outputPath('formula-font-preview.png'), fullPage: true });
  await page.evaluate(() => window.renderHarness.preparePrint());
  const print = page.frameLocator('iframe.note-print-frame');
  await expect(print.locator('svg text').filter({ hasText: '块中文' })).toHaveCount(1);
  const printed = await print.locator('svg text').evaluateAll(texts => texts
    .filter(text => /[\u3400-\u9fff]/.test(text.textContent ?? ''))
    .map(text => ({ text: text.textContent, family: getComputedStyle(text).fontFamily })));
  await info.attach('print-text-fonts', { body: JSON.stringify(printed), contentType: 'application/json' });
  expect(printed.length).toBeGreaterThan(2);
  for (const row of printed) expect(row.family).toBe(family);
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
});

test('code keeps bundled Cascadia monospace and uses bundled Noto Sans SC for Chinese', async ({ page }, info) => {
  const source = '外部中文正文\n\n公式 $\\text{公式中文}+x_i$\n\n`iiii WWWW 中文`\n\n```text\niiii WWWW 中文\n```\n\n> ```text\n> iiii WWWW 中文\n> ```\n\nTail';
  await mount(page, source);
  const cdp = await page.context().newCDPSession(page);
  const samples = [];
  try {
    await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
    for (const slot of [0, 1]) {
      const code = page.locator(`[data-slot="${slot}"] .cm-code,[data-slot="${slot}"] .HyperMD-codeblock`).filter({ hasText: 'iiii WWWW 中文' });
      await expect(code).toHaveCount(3);
      const geometry = await code.evaluateAll(nodes => nodes.map((node, i) => {
        node.setAttribute('data-code-font-probe', String(i));
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        let text: Node | null; while ((text = walker.nextNode()) && !text.textContent?.includes('iiii WWWW')) {}
        const width = (start: number) => {
          const range = document.createRange(); range.setStart(text!, start); range.setEnd(text!, start + 4);
          return range.getBoundingClientRect().width;
        };
        const at = text!.textContent!.indexOf('iiii');
        return { family: getComputedStyle(node).fontFamily, narrow: width(at), wide: width(at + 5) };
      }));
      const { root } = await cdp.send('DOM.getDocument');
      for (let i = 0; i < geometry.length; i++) {
        expect(geometry[i].narrow).toBeCloseTo(geometry[i].wide, 4);
        const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId,
          selector: `[data-slot="${slot}"] [data-code-font-probe="${i}"]` });
        const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
        samples.push({ slot, ...geometry[i], fonts });
        expect(fonts.some(font => /Cascadia Code/.test(font.familyName) && font.isCustomFont)).toBe(true);
        expect(fonts.some(font => /Noto Sans SC/.test(font.familyName) && font.isCustomFont)).toBe(true);
        expect(fonts.some(font => /Noto Serif SC/.test(font.familyName))).toBe(false);
      }
    }
  } finally { await cdp.detach(); }
  await info.attach('painted-code-fonts', { body: JSON.stringify(samples), contentType: 'application/json' });
  await page.screenshot({ path: info.outputPath('body-formula-code-fonts.png'), fullPage: true });
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
});
