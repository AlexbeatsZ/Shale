import { expect, it } from 'vitest';
import { collectReferences } from './references.js';

const blockers = (path: string, source: string) => collectReferences(path, source).issues.filter(issue => issue.blocking);

it('does not parse a sandbox player payload or method names as live HTML/CSS', () => {
  const player = 'function image(t){return t}; URL.createObjectURL(new Blob([])); self.onmessage = () => {}; const html = "<script>start()</script>";';
  const source = 'Before \\(t_r<t\\)\n\n```js-widget\nconst payload = ' + JSON.stringify({ player }) + ';\n' +
    'const style=document.createElement("style"); style.textContent=".x{color:red}";\n' +
    'new Function(payload.player)();\n```\n\n![[kept.png]]\n<img src="other.png">';
  const result = collectReferences('note.md', source);
  expect(result.issues.filter(issue => issue.blocking)).toEqual([]);
  expect(result.references).toEqual(expect.arrayContaining([{ target: 'kept.png', relative: false }, { target: 'other.png', relative: true }]));
});

it.each([
  'renderMarkdown("![](assets/" + name + ".png)")',
  'const f = renderMarkdown; f(value)',
  'eval(atob(code))',
  'arguments[9](value)',
  'rende\\u0072Markdown(value)',
])('keeps uncertain host Markdown generation protected: %s', source => {
  expect(blockers('note.md', '```js-widget\n' + source + '\n```').some(issue => issue.code === 'dynamic-reference')).toBe(true);
});

it('keeps executable directives, invalid JS, literal paths and ordinary dynamic HTML protected', () => {
  expect(blockers('note.md', '```javascript\n// @shale-js\nrenderMarkdown(value)\n```')).not.toEqual([]);
  expect(blockers('note.md', '```js-widget\nconst x = {\n```')).not.toEqual([]);
  expect(blockers('note.md', '```js-widget\nconst x = 1;\nrenderMarkdown(dynamic)')).not.toEqual([]);
  expect(blockers('note.md', '```css\n.x{background:url(unknown.png)}')).not.toEqual([]);
  expect(collectReferences('note.md', '```js-widget\nconst target = "assets/kept.png"\n```').references)
    .toContainEqual({ target: 'assets/kept.png', relative: true });
  for (const source of ['<script>load(name)</script>', '<script type="text/javascript; charset=utf-8">load(name)</script>',
    '<script type="application/x-javascript">load(name)</script>', '<base href="assets/">', '<img onerror="load(name)">', '```dataviewjs\ndv.pages()\n```'])
    expect(blockers('note.md', source)).not.toEqual([]);
});

it('collects literal Markdown calls and fixed non-escaping label tables without evaluating scripts', () => {
  const source = 'renderMarkdown("![[direct.png]]");\n' +
    'const labels = [{markdown: String.raw`Formula $x$`, color:"red"}, {markdown: "![](label.png)", color:"blue"}];\n' +
    'for (const label of labels) { content.style.color = label.color; await renderMarkdown(label.markdown, content); }';
  const result = collectReferences('a.md', '```js-widget\n' + source + '\n```');
  expect(result.issues.filter(issue => issue.blocking)).toEqual([]);
  expect(result.references).toEqual(expect.arrayContaining([{ target: 'direct.png', relative: false }, { target: 'label.png', relative: true }]));
  for (const change of [
    source.replace('content.style.color = label.color;', 'label.markdown = runtimeValue;'),
    source.replace('content.style.color = label.color;', '[label.markdown] = runtimeValue;'),
    source.replace('content.style.color = label.color;', '({x:label.markdown} = runtimeValue);'),
    source.replace('content.style.color = label.color;', 'Object.assign(label, runtimeValue);'),
    source.replace('for (const label', 'escape(labels); for (const label'),
    source.replace('const labels =', 'String.raw = replacement; const labels ='),
    source.replace('markdown: String.raw`Formula $x$`', 'get markdown(){return runtimeValue}'),
    source.replace('markdown: String.raw`Formula $x$`', 'markdown: `Formula ${runtimeValue}`'),
    source + '\nrenderMarkdown(label.markdown);',
  ]) expect(blockers('a.md', '```js-widget\n' + change + '\n```')).not.toEqual([]);
});

it('parses real CSS tokens, escaped URLs, image-set and style attributes, ignoring comments and content strings', () => {
  const source = '<style>/* url( */ .a{content:"url( image("; background: image-set("a.png" 1x, url(\'b.png\') 2x); mask:url(\\63 .svg)} @import "nested.css";</style>' +
    '<p style="background:url(&quot;c.png&quot;)">image(t), onmessage= and createObjectURL(x) are text</p>';
  const result = collectReferences('a.html', source);
  expect(result.issues.filter(issue => issue.blocking)).toEqual([]);
  expect(result.references.map(ref => ref.target).sort()).toEqual(['a.png', 'b.png', 'c.png', 'c.svg', 'nested.css']);
  expect(blockers('a.css', '.x{background:url("broken.png)}')).not.toEqual([]);
  expect(blockers('a.css', '.x{background:url(var(--resource))}')).not.toEqual([]);
  expect(blockers('a.css', '.x{background:attr(data-image url)}')).not.toEqual([]);
  expect(collectReferences('config.json', JSON.stringify({ css: 'background:url(config.png)' })).references)
    .toContainEqual({ target: 'config.png', relative: true });
});

const policy = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; img-src data: blob:; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'";
it('recognizes actual offline CSP semantics independently of exact attribute order and payload IDs', () => {
  const html = '<!doctype html><html><head><meta content="' + policy + '" HTTP-EQUIV=Content-Security-Policy></head><body><script>image(t);onmessage=()=>{};</script><img src="kept.png"></body></html>';
  expect(blockers('a.htm', html)).toEqual([]);
  expect(collectReferences('a.htm', html).references).toContainEqual({ target: 'kept.png', relative: true });
  expect(blockers('a.htm', html.replace("connect-src 'none'", "connect-src 'self'"))).not.toEqual([]);
  expect(blockers('a.htm', html.replace('<head>', '<head><script>load()</script>'))).not.toEqual([]);
  expect(blockers('a.htm', html.replace('default-src', "default-src 'self'; default-src"))).not.toEqual([]);
});

it('preserves SVG namespaced and paint references, malformed markup and bounded targets', () => {
  expect(collectReferences('x.svg', '<svg xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="used.svg#part"/><path fill="url(texture.png)"/></svg>').references)
    .toEqual(expect.arrayContaining([{ target: 'used.svg', relative: true }, { target: 'texture.png', relative: true }]));
  expect(blockers('bad.html', '<img src="kept.png')).not.toEqual([]);
  const bounded = collectReferences('a.html', '<img src="${file}.png">');
  expect(bounded.protectedExtensions).toContain('png');
  expect(bounded.issues.filter(issue => issue.blocking)).toEqual([]);
  expect(blockers('a.html', '<img src="${file}">')).not.toEqual([]);
  expect(collectReferences('frame.html', '<iframe srcdoc="&lt;img src=&quot;nested.png&quot;&gt;"></iframe>').references)
    .toContainEqual({ target: 'nested.png', relative: true });
});
