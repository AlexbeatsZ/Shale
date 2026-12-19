import { expect, it } from 'vitest';
import { appendAgentMessage, newAgentPage, analyzeMarkdown, contentTargets, createContentTarget, contentReferenceLabel, migrateDiagramAnchors,
  embedHeadingRequest, rewriteEmbedHeading } from './index.js';

it('assigns independent closed fence namespaces, chapters and aliases', () => {
  const fences = ['svg', 'mermaid', 'python', 'html', 'SVG'].map((language,i) =>
    '~~~' + language + '\nx\n~~~\n^' + (language === 'python' ? 'code' : language.toLowerCase()) + '-' + i).join('\n\n');
  const model = analyzeMarkdown('# A\n\n' + fences + '\n\n# B\n\n~~~svg\nx\n~~~\n^svg-last');
  const {targets,issues} = contentTargets(model);
  expect(issues).toEqual([]);
  expect(targets.map(t => contentReferenceLabel(t,null))).toEqual(['SVG 1-1','Mermaid 1-1','Code 1-1','HTML 1-1','SVG 1-2','SVG 2-1']);
  for (const target of targets) {
    expect(createContentTarget(model,target.focus)).toEqual({id:target.id, changes:[]});
    expect(contentReferenceLabel(target,'~')).toBe(target.id.split('-')[1]);
    expect(contentReferenceLabel(target,'别名')).toBe('别名');
  }
  for (const kind of ['svg','mermaid','html','code']) {
    const source = '~~~' + kind + '\nx\n~~~';
    expect(createContentTarget(analyzeMarkdown(source),{from:0,to:source.length}).id.startsWith(kind+'-')).toBe(true);
  }
});

it('migrates only bound legacy diagram anchors and semantic links, preserving raw bytes elsewhere', () => {
  const source = '\ufeff~~~svg\r\n<svg/>\r\n~~~\r\n^code-a\r\n\r\n> ~~~mermaid\r\n> graph LR\r\n> ~~~\r\n> ^code-b\r\n\r\n~~~python\r\nx\r\n~~~\r\n^code-c';
  const links = '![[^code-a|#heading=+2]] [[^code-b|alias]] [[^code-c]] [svg](^code-a) `[[^code-b]]`\n\n[x]: ^code-b';
  const files = new Map([['a.md',source],['b.markdown',links]]);
  const {changes} = migrateDiagramAnchors(files);
  expect(changes.get('a.md')).toBe(source.replace('code-a','svg-a').replace('code-b','mermaid-b'));
  expect(changes.get('b.markdown')).toBe('![[^svg-a|#heading=+2]] [[^mermaid-b|alias]] [[^code-c]] [svg](^svg-a) `[[^code-b]]`\n\n[x]: ^mermaid-b');
  expect(migrateDiagramAnchors(changes).changes.size).toBe(0);
  expect(contentTargets(analyzeMarkdown('~~~svg\nx\n~~~\n^code-x')).targets).toHaveLength(0);
  for (const id of ['code-a','svg-a']) expect(() => migrateDiagramAnchors(new Map([...files,['collision.md','x ^'+id]]))).toThrow('冲突');
});

it('rewrites only signed heading attributes and preserves escaped aliases', () => {
  expect(embedHeadingRequest('#heading=auto')).toBe(0);
  expect(embedHeadingRequest('alias#heading=-3')).toBe(-3);
  expect(rewriteEmbedHeading('![[a|b\\#c#heading=+2#custom]]',-1)).toBe('![[a|b\\#c#custom#heading=-1]]');
  expect(rewriteEmbedHeading('![[a|#heading=+1]]',0)).toBe('![[a]]');
});

function answer(body: string) {
  const page = newAgentPage();
  return page + appendAgentMessage(analyzeMarkdown(page), 'assistant', body).insert;
}

it('rewrites a generated legacy diagram reference even without any explicit anchors', () => {
  const page = answer('~~~mermaid\ngraph LR\nA-->B\n~~~');
  const id = contentTargets(analyzeMarkdown(page)).targets.find(t => t.kind === 'mermaid')!.id;
  const old = id.replace(/^mermaid-/, 'code-');
  const files = new Map([['a.md', page], ['b.md', '![[^' + old + '|alias]] `[[^' + old + ']]`']]);
  const { changes } = migrateDiagramAnchors(files);
  expect([...changes]).toEqual([['b.md', '![[^' + id + '|alias]] `[[^' + old + ']]`']]);
  expect(migrateDiagramAnchors(new Map([...files, ...changes])).changes.size).toBe(0);
  expect(() => migrateDiagramAnchors(new Map([...files, ['copy.md',page]]))).toThrow('冲突');
});

it('tracks repeated equations, ordinary code and diagrams after anchor and link length changes', () => {
  const page = answer('~~~svg\n<svg/>\n~~~\n^code-map\n\n[[^code-map]]\n\n$$x$$\n\n$$x$$\n\n~~~js\nx\n~~~\n\n~~~mermaid\ngraph LR\nA-->B\n~~~');
  const links = (s: string) => contentTargets(analyzeMarkdown(s)).targets
    .filter(t => !t.anchor && t.kind !== 'svg').map(t => '![[^' + t.id + ']]').join('\n');
  const original = links(page).replace('^mermaid-', '^code-');
  const expected = page.replaceAll('^code-map','^svg-map');
  expect(links(expected).split('\n')).toHaveLength(4);
  const files = new Map([['a.md',page],['b.md',original]]);
  const { changes } = migrateDiagramAnchors(files);
  expect(changes.get('a.md')).toBe(expected);
  expect(changes.get('b.md')).toBe(links(expected));
  expect(migrateDiagramAnchors(new Map([...files, ...changes])).changes.size).toBe(0);
});

it('recomputes a later target after another generated link in its answer is rewritten', () => {
  const source = answer('~~~svg\n<svg/>\n~~~');
  const svg = contentTargets(analyzeMarkdown(source)).targets.find(t => t.kind === 'svg')!.id;
  const second = answer('[[^' + svg.replace(/^svg-/, 'code-') + ']]\n\n$$x$$');
  const equation = (s: string) => contentTargets(analyzeMarkdown(s)).targets.find(t => t.kind === 'equation')!.id;
  const expected = second.replace('^code-', '^svg-');
  const files = new Map([['a.md',source],['b.md',second],['c.md','![[^' + equation(second) + ']]']]);
  const { changes } = migrateDiagramAnchors(files);
  expect(changes.get('b.md')).toBe(expected);
  expect(changes.get('c.md')).toBe('![[^' + equation(expected) + ']]');
});
