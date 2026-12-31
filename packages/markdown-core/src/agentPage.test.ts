import { expect, it } from 'vitest';
import { DocumentSession } from './session.js';
import { analyzeMarkdown } from './syntax.js';
import { agentPage, answerReadingText, answerParts, appendAgentMessage, newAgentPage, unusedAgentPage, updateAgentPins, withoutAgentPinTrailers, safeAnswer, streamingAnswer, setAgentEffort } from './agentPage.js';
import { fragmentRange } from './fragments.js';
import { equationContext, equationTarget } from './equations.js';
import { contentTargets, createContentTarget } from './contentTargets.js';

it('only reuses an untouched generated page matching the current defaults', () => {
  const blank = newAgentPage('high');
  expect(unusedAgentPage(analyzeMarkdown(blank), 'high')?.id).toBeTruthy();
  expect(unusedAgentPage(analyzeMarkdown(blank), '')).toBeNull();
  const doc = new DocumentSession('学习对话.md', blank, '', async () => ({}));
  doc.edit(doc.snapshot.version, [appendAgentMessage(doc.analysis, 'user', '你好')]);
  for (const source of [doc.snapshot.text, blank + '笔记', blank.replace('agent-id:', 'title: 标题\nagent-id:'),
    blank.replace('format: 3', 'format: 9'), '普通笔记']) {
    expect(unusedAgentPage(analyzeMarkdown(source), 'high')).toBeNull();
  }
});

it('keeps ordinary markdown and unknown formats out of the composer', () => {
  expect(agentPage(analyzeMarkdown('# shale-page: agent'))).toBeNull();
  expect(agentPage(analyzeMarkdown(newAgentPage().replace('format: 3', 'format: 9')))?.error).toBeTruthy();
});
it('uses single message anchors and one undo per message', () => {
  const doc = new DocumentSession('Course.md', newAgentPage().replaceAll('\n','\r\n'), '', async () => ({}));
  for (const role of ['user', 'assistant'] as const) {
    doc.edit(doc.snapshot.version, [appendAgentMessage(doc.analysis, role, '# 量子力学\n\n$$\nE=mc^2\n$$\n\n|A|B|\n|---|---|\n|1|2|')]);
  }
  expect(agentPage(doc.analysis)?.messages.map(m => m.role)).toEqual(['user', 'assistant']);
  expect(contentTargets(doc.analysis).targets.filter(t => t.kind === 'message')).toHaveLength(2);
  expect(doc.snapshot.raw).toContain('\r\n');
  doc.undo();
  expect(agentPage(doc.analysis)?.messages).toHaveLength(1);
});
it('protects message boundaries and inactive content', () => {
  for (const text of ['\x60\x60\x60js-widget\nrun()\n\x60\x60\x60', '<script>run()</script>', '![](https://invalid.example/pixel)', '@我{} ^msg-u-invalid']) {
    expect(safeAnswer(text)).toBe(text);
  }
  for (const text of ['取 $a < b$。', '\x60\x60\x60python\nprint(3)\n\x60\x60\x60']) expect(safeAnswer(text)).toBe(text);
  const model = analyzeMarkdown(newAgentPage());
  const inserted = appendAgentMessage(model, 'assistant', '\x60\x60\x60python\nprint(1)');
  const complete = model.text + inserted.insert;
  expect(agentPage(analyzeMarkdown(complete))?.messages).toHaveLength(1);
  expect(agentPage(analyzeMarkdown(complete + inserted.insert))?.error).toBeTruthy();
  expect(agentPage(analyzeMarkdown(complete.replace('^msg-a-', '^msg-u-')))?.error).toBeTruthy();
});

it('stores malformed provider LaTeX verbatim without blocking saving', () => {
  const tex = '固体酸的参数是 \\(\\mathrm p}K_{\\mathrm a}\\)，以及 \\(V_{\\mathrm p}\\)。';
  expect(safeAnswer(tex)).toBe(tex);
  const model = analyzeMarkdown(newAgentPage());
  const inserted = appendAgentMessage(model, 'assistant', tex);
  expect(agentPage(analyzeMarkdown(model.text + inserted.insert))?.messages[0].text).toBe(tex);
});

it('auto-closes unclosed fences, display math and HTML blocks instead of wrapping into text fences', () => {
  const cases: [string, string][] = [
    ['说明\n\n```python\nprint(1)', '说明\n\n```python\nprint(1)\n```'],
    ['````js\nconst x = 1', '````js\nconst x = 1\n````'],
    ['~~~mermaid\nflowchart TD\nA-->B', '~~~mermaid\nflowchart TD\nA-->B\n~~~'],
    ['结论：\n\n$$\nE = mc^2', '结论：\n\n$$\nE = mc^2\n$$'],
    ['注释\n\n<!-- 未闭合', '注释\n\n<!-- 未闭合\n-->'],
    ['片段\n\n<pre>raw', '片段\n\n<pre>raw\n</pre>'],
  ];
  for (const [input, expected] of cases) {
    const model = analyzeMarkdown(newAgentPage());
    const inserted = appendAgentMessage(model, 'assistant', input);
    const saved = analyzeMarkdown(model.text + inserted.insert);
    expect(agentPage(saved)?.messages[0].text, input).toBe(expected);
    const followUp = appendAgentMessage(saved, 'user', '继续');
    expect(agentPage(analyzeMarkdown(saved.text + followUp.insert))?.messages.map(m => m.text), input).toEqual([expected, '继续']);
  }
});

it('resolves only the message body, protecting example headers in code and math', () => {
  const id = 'msg-u-' + 'a'.repeat(32);
  const second = 'msg-a-' + 'b'.repeat(32);
  const example = '@助手{} ^' + second;
  const body = ['提问', '', '~~~md', example, '~~~', '', '$$', example, '$$', '', '最后一行'].join('\n');
  const model = analyzeMarkdown(newAgentPage() + '\n@我{} ^' + id + '\n\n' + body + '\n\n' + example + '\n\n回答');
  expect(agentPage(model)?.messages.map(m => m.text)).toEqual([body, '回答']);
  const target = contentTargets(model).targets.find(t => t.id === id)!;
  expect(model.text.slice(target.from, target.to)).toEqual(body);
  expect(agentPage(analyzeMarkdown(model.text.replace('^' + second + '\n\n回答', '^msg-a-wrong\n\n回答')))?.error).toBeTruthy();
});

it('keeps model attribution across Markdown reloads without changing message references', () => {
  const doc = analyzeMarkdown(newAgentPage());
  const name = 'Codex/GPT-6.3 Astra';
  const change = appendAgentMessage(doc, 'assistant', '正文', name);
  const saved = analyzeMarkdown(doc.text + change.insert);
  expect(agentPage(saved)?.messages[0]).toMatchObject({ model: name, role: 'assistant', text: '正文' });
  expect(contentTargets(saved).targets[0].label).toBe(name + ' · 正文');
  expect(safeAnswer('@model{} ^msg-a-' + '1'.repeat(32))).toBe('@model{} ^msg-a-' + '1'.repeat(32));
});

function fence(language: string, source: string, marks = '~~~') {
  return [marks + language, source, marks].join('\n');
}

it('round-trips self-contained diagrams and ordinary code without flattening a whole answer', () => {
  const text = [
    '如图所示，$a < b$。',
    fence('mermaid', 'flowchart LR\n  A[起点] --> B[终点]'),
    fence('svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">\n<path d="M0 0L12 5" marker-end="url(#arrow)" />\n</svg>', '```'),
    fence('html', '<!DOCTYPE html><style>canvas{width:100%}</style>\n<input type="range"><canvas></canvas>\n<script>const v = document.querySelector("input"); v.oninput = () => draw(v.value);</script>', '````'),
    fence('javascript', 'const label = "<b>Hello</b>";'),
    fence('python', 'print(3)'), '以上。',
  ].join('\n\n');
  expect(safeAnswer(text)).toBe(text);
  const doc = analyzeMarkdown(newAgentPage());
  const answer = appendAgentMessage(doc, 'assistant', text, 'Model');
  const saved = analyzeMarkdown(doc.text + answer.insert);
  const followUp = appendAgentMessage(saved, 'user', '继续');
  expect(agentPage(analyzeMarkdown(saved.text + followUp.insert))?.messages.map(m => m.text)).toEqual([text, '继续']);
});

it('keeps diagram exceptions inside complete fences and rejects host widgets after copying', () => {
  const chart = fence('svg', '<svg><circle r="3"/></svg>');
  for (const body of [
    '~~~mermaid\nflowchart TD', '````svg\n<svg/>\n```', '~~~html\n<canvas></canvas>\n```',
    '~~~python\nprint("x")', '<svg></svg>', '<img src="pixel">\n' + chart,
    chart + '\n<script>alert(1)</script>', chart + '\n![[Secret.md]]',
    chart + '\n![pixel](https://example.test/pixel)', chart + '\n@我{} ^msg-u-' + 'a'.repeat(32),
    fence('svg', '<svg onload="alert(1)"></svg>'), fence('svg', '<svg><script>alert(1)</script></svg>'),
    fence('svg', '<svg><image href="https://example.test"/></svg>'),
    fence('svg', '<svg><use xlink:href="remote.svg#a"/></svg>'),
    fence('html', '<iframe srcdoc="bad"></iframe>'), fence('html', '<img src="https://example.test/pixel">'),
    fence('html', '<style>div{background:url(https://example.test)}</style>'),
    fence('html', '<script src="foreign.js"></script>'), fence('html', '<script>window.shaleDesktop.read()</script>'),
    fence('html', '<script>fetch("/api/")</script>'), fence('html', '<meta http-equiv="refresh" content="0">'),
    fence('mermaid', 'flowchart TD\nclick A "https://example.test"'),
    fence('js', '// @shale-js\nrun()'), fence('javascript', '// @obsidian-js\nrun()'),
    '> ~~~js\n> //\n> @shale-js\n> run()\n> ~~~',
    fence('js-widget', 'run()'), fence('javascript-widget', 'run()'), fence('dataviewjs', 'run()'),
    '---\n' + fence('dataviewjs', 'run()') + '\n---',
  ]) expect(safeAnswer(body), body).toBe(body);
});

it('stores per-page default effort and per-answer model configuration without exposing credentials', () => {
  const source = newAgentPage('high');
  expect(source).toContain('agent-default-effort: high');
  const model = analyzeMarkdown(source);
  expect(agentPage(model)?.effort).toBe('high');
  const changes = setAgentEffort(model, '');
  const edited = analyzeMarkdown(model.text.slice(0, changes[0].from) + changes[0].insert + model.text.slice(changes[0].to));
  expect(agentPage(edited)?.effort).toBe('');
  const appended = appendAgentMessage(edited, 'assistant', '回答', 'Codex/GPT');
  const saved = analyzeMarkdown(edited.text + appended.insert);
  expect(agentPage(saved)?.messages[0]).toMatchObject({ model: 'Codex/GPT' });
  expect(appended.insert).not.toMatch(/token|key|secret|account|api/i);
});

it('keeps old pages distinguishable from an explicitly default model effort', () => {
  const old = agentPage(analyzeMarkdown(newAgentPage()));
  expect(old?.effort).toBeUndefined();
  expect(agentPage(analyzeMarkdown(newAgentPage('')))?.effort).toBe('');
});

it('keeps per-answer model settings outside message text and later changes to the page default', () => {
  const doc = new DocumentSession('Lesson.md', newAgentPage('high'), '', async () => ({}));
  const options = { modelId: 'study/a-b:1.2', effort: 'high', verbosity: 'medium' };
  doc.edit(0, [appendAgentMessage(doc.analysis, 'assistant', '**正文**', 'Learn', options)]);
  doc.edit(doc.snapshot.version, setAgentEffort(doc.analysis, 'low'));
  doc.edit(doc.snapshot.version, [appendAgentMessage(doc.analysis, 'assistant', '第二条', 'Local', { modelId: 'B', effort: '' })]);
  const page = agentPage(analyzeMarkdown(doc.snapshot.raw))!;
  expect(page.effort).toBe('low');
  expect(page.messages[0]).toMatchObject({ ...options, model: 'Learn', text: '**正文**' });
  expect(page.messages[1]).toMatchObject({ modelId: 'B', effort: '', text: '第二条' });
  expect(page.messages[1].verbosity).toBeUndefined();
  expect(agentPage(analyzeMarkdown(doc.snapshot.raw.replace('%2F', '%XX')))?.messages[0].text).toBe('**正文**');
});

it('round-trips question time and answer account source metadata', () => {
  const doc = analyzeMarkdown(newAgentPage());
  const createdAt = '2026-12-22T08:15:00.000Z';
  const question = appendAgentMessage(doc, 'user', '问题', '', { createdAt });
  const withQuestion = analyzeMarkdown(doc.text + question.insert);
  const answer = appendAgentMessage(withQuestion, 'assistant', '回答', 'Codex/GPT-6.3 Astra', {
    account: 'codex-plus · 自动', modelId: 'gpt-6.3', effort: 'high', verbosity: 'high',
  });
  const page = agentPage(analyzeMarkdown(withQuestion.text + answer.insert))!;
  expect(page.messages[0]).toMatchObject({ role: 'user', createdAt, text: '问题' });
  expect(page.messages[1]).toMatchObject({ role: 'assistant', account: 'codex-plus · 自动', text: '回答' });
});

it('round-trips per-answer usage details without changing the answer body', () => {
  const doc = analyzeMarkdown(newAgentPage());
  const question = appendAgentMessage(doc, 'user', '问题', '', { createdAt: '2026-12-22T08:15:00.000Z' });
  const withQuestion = analyzeMarkdown(doc.text + question.insert);
  const answer = appendAgentMessage(withQuestion, 'assistant', '回答正文', 'Codex/GPT-6.3 Astra', {
    account: 'codex-plus · 自动', modelId: 'gpt-6.3', topP: '0.98', inputTokens: '1200', cachedTokens: '800',
    outputTokens: '240', usedTokens: '1440', contextWindow: '128000', usageEstimated: 'false',
    durationMs: '1850', toolCalls: '3',
  });
  const page = agentPage(analyzeMarkdown(withQuestion.text + answer.insert))!;
  const readTopP = (raw: string) => agentPage(analyzeMarkdown(withQuestion.text + answer.insert.replace('topP=0.98', 'topP=' + raw)))!.messages[1].topP;
  expect(readTopP('0')).toBe(0);
  expect(readTopP('1e-7')).toBe(1e-7);
  for (const raw of ['', '1.2', '-0.5', 'NaN', '0x1', '0.5junk']) expect(readTopP(raw)).toBeUndefined();
  expect(page.messages[1]).toMatchObject({ topP: 0.98, inputTokens: 1200, cachedTokens: 800, outputTokens: 240,
    usedTokens: 1440, contextWindow: 128000, usageEstimated: false, durationMs: 1850, toolCalls: 3, text: '回答正文' });
});

it('preserves earlier Markdown while quoting incomplete and active fences during generation', () => {
  const prefix = '# 讲解安排\n\n|讲次|主题|\n|---|---|\n|第一讲|**光化学**|\n\n';
  for (const tail of ['```python\nprint(1)', '```html\n<iframe></iframe>\n```', '```mermaid\ngraph TD\nA-->B']) {
    const live = streamingAnswer(prefix + tail);
    expect(live).toContain(prefix);
    expect(live.trimStart().startsWith('#')).toBe(true);
    expect(live).toBe(prefix + tail);
  }
  expect(streamingAnswer('![外链](https://example.org/img)')).toBe('![外链](https://example.org/img)');
});

it('renders checked static figures immediately, even before the next fence closes', () => {
  const chart = '```mermaid\nflowchart TD\nA["基态分子 A"] -->|"吸收光子 hν"| B["激发态分子 A*"]\n```';
  const svg = '~~~svg\n<svg><circle r="2"/></svg>\n~~~';
  const prefix = '# 光化学\n\n' + chart + '\n\n' + svg;
  expect(streamingAnswer(prefix).trim()).toBe(prefix);
  for (const tail of ['```mermaid\nflowchart TD\nA-->B', '```mermaid\ngraph TD\nclick A "https://example.org"\n```',
    '```svg\n<svg onload="go()"/>\n```']) {
    const live = streamingAnswer(prefix + '\n\n' + tail);
    expect(live.trimStart().startsWith(prefix)).toBe(true);
    expect(live).toBe(prefix + '\n\n' + tail);
  }
});

it('indexes answer blocks without writing anchors, even after moving, appending or changing page options', () => {
  const doc = new DocumentSession('原名.md', newAgentPage(), '', async () => ({}));
  const body = ['$$x$$', '$$x$$', '\\[y\\]', '~~~mermaid\ngraph LR\nA-->B\n~~~', '~~~svg\n<svg/>\n~~~',
    '~~~html\n<button>测试</button>\n~~~', '> [!note] 提示\n> 文字', '[|标题]\n|a|b|\n|---|---|\n|1|2|'].join('\n\n');
  for (const role of ['user','assistant'] as const)
    doc.edit(doc.snapshot.version, [appendAgentMessage(doc.analysis, role, body)]);
  const source = doc.snapshot.text;
  const targets = contentTargets(doc.analysis).targets.filter(t => t.kind !== 'message');
  expect(targets.map(t => t.kind)).toEqual(['equation','equation','equation','mermaid','svg','html','callout','table']);
  expect(new Set(targets.map(t => t.id)).size).toBe(targets.length);
  expect(source.slice(targets.at(-1)!.from)).toMatch(/^\[\|标题\]/);
  for (const t of targets) {
    expect(source).not.toContain(t.id);
    expect(createContentTarget(doc.analysis, t.focus, t.kind)).toEqual({id:t.id, changes:[]});
  }
  doc.edit(doc.snapshot.version, setAgentEffort(doc.analysis,'high'));
  doc.edit(doc.snapshot.version, [appendAgentMessage(doc.analysis, 'user', '继续')]);
  const moved = analyzeMarkdown(doc.snapshot.text, '新名.md');
  for (const t of targets) {
    const range = fragmentRange(moved,'^'+t.id)!;
    expect(moved.text.slice(range.from,range.to)).toBe(source.slice(t.from,t.to));
  }
  expect(equationTarget(equationContext(moved),'^'+targets[1].id)?.number).toBe('0-5');
  expect(fragmentRange(analyzeMarkdown(source.replaceAll('$$x$$',() => '$$z$$')),'^'+targets[0].id)).toBeNull();
  expect(fragmentRange(analyzeMarkdown(source.replace('shale-page: agent','shale-page: note')),'^'+targets[0].id)).toBeNull();
});

it('prefers explicit identities and rejects duplicate or malformed answer headers', () => {
  const page = newAgentPage(), answer = appendAgentMessage(analyzeMarkdown(page),'assistant','$$x$$ ^eq-original\n\n$$y$$').insert;
  const targets = (text: string) => contentTargets(analyzeMarkdown(text)).targets.filter(t => t.kind === 'equation');
  expect(targets(page+answer)[0].id).toBe('eq-original');
  expect(targets(page+answer+answer)).toHaveLength(0);
  expect(targets(page+answer.replace('msg-a-', 'msg-u-')).map(t => t.id)).toEqual(['eq-original']);
});

it('preserves only scoped local citations through streaming and saving', () => {
  const refs = ['![[讲义.pdf#page=2&object=image-1]]', '![[幻灯.pptx#page=1&rect=0,0,0.5,1]]', '![[^eq-energy]]', '![[笔记#原理]]'].join('\n\n');
  expect(streamingAnswer(refs).trim()).toBe(refs);
  expect(appendAgentMessage(analyzeMarkdown(newAgentPage()), 'assistant', refs).insert).toContain(refs);
  for (const raw of ['../x.pdf#page=1', 'https://x.pdf#page=2', 'Secret.md', 'file.html#x', 'https://example.org/x.png', 'x.pdf#page=1&object=raw'])
    expect(safeAnswer('![[' + raw + ']]')).toBe('![[' + raw + ']]');
});

it('preserves inert question attachments, multi-range boundaries and message identity through retry edits', () => {
  const doc = new DocumentSession('chat.md', newAgentPage(), '', async () => ({}));
  const point = (line: number, ch: number) => ({ line, ch });
  const pins = [
    { path: '教材.md', label: '教材 · 2 处选区', selection: true, version: 3, text: '😀\n\n乙',
      ranges: [{ from: point(1, 0), to: point(1, 2), length: 2 }, { from: point(4, 1), to: point(4, 2), length: 1 }] },
    { path: '笔记.md', label: '笔记', selection: false, version: 8,
      text: '-->\n@助手{} ^msg-a-' + 'a'.repeat(32) + '\n\n![[secret.png]]\n<script>bad()</script>\n' + '甲'.repeat(59000) },
  ];
  doc.edit(0, [appendAgentMessage(doc.analysis, 'user', '正文', '', { pins })]);
  const saved = doc.snapshot.text;
  expect(saved).not.toMatch(/secret\.png|<script>|msg-a-/);
  const page = agentPage(analyzeMarkdown(saved))!;
  const id = page.messages[0].id;
  expect(page.messages).toMatchObject([{ text: '正文', pins }]);
  expect(saved.slice(page.messages[0].from, page.messages[0].from + 2)).toBe('正文');
  expect(agentPage(analyzeMarkdown(saved.replace('shale-pins:' + id + ' ', 'shale-pins:' + id + ' %')))?.error).toBeTruthy();
  expect(withoutAgentPinTrailers(saved)).toMatch(/\n正文\n$/);
  expect(updateAgentPins(doc.analysis, pins)).toBeUndefined();
  doc.edit(doc.snapshot.version, [updateAgentPins(doc.analysis, pins.slice(0, 1))!]);
  expect(agentPage(doc.analysis)?.messages).toMatchObject([{ id, text: '正文', pins: [pins[0]] }]);
  doc.edit(doc.snapshot.version, [appendAgentMessage(doc.analysis, 'assistant', '回答')]);
  expect(agentPage(doc.analysis)?.messages.map(m => m.text)).toEqual(['正文', '回答']);
  expect(() => updateAgentPins(doc.analysis, [])).toThrow();
});

it('keeps completed prose rendered at every split of a paged citation', () => {
  const prefix = '# Dexter\n\n**讲解**\n\n> 对应课件\n\n';
  const citation = '![[资料/物理化学 课件.pdf#page=36]]';
  for (let i = 1; i <= citation.length; i++) {
    const live = streamingAnswer(prefix + citation.slice(0, i));
    expect(live.trimStart().startsWith(prefix)).toBe(true);
    expect(safeAnswer(live)).toBe(live);
  }
  expect(streamingAnswer(prefix + citation).trim()).toBe(prefix + citation);
});

it('renders local pictures during streaming and after saving without swallowing the lesson', () => {
  for (const image of ['![](/Users/example/课件/1.jpg)', '![[/课程/图 2.jpg]]', '![图](.shale-agent/outputs/abc/3.png)', '![[附件/图.png]]']) {
    const input = '第一段\n\n' + image + '\n\n## 下一节\n\n- 要点';
    expect(streamingAnswer(input).trim()).toBe(input);
    expect(answerParts(input, false)).toEqual({body:input, rest:''});
    const model = analyzeMarkdown(newAgentPage());
    const change = appendAgentMessage(model, 'assistant', input);
    expect(agentPage(analyzeMarkdown(model.text + change.insert))!.messages[0].text).toBe(input);
  }
});

it('does not turn a normal answer into a text fence for a local PDF citation', () => {
  const input = [
    '课程 PDF 第 8 页写明:',
    '',
    '![[/Users/meta/Documents/Elearning/AIS310014.01 人工智能在化学中的应用/2026-09-14 课程信息及考核相关.pdf#page=8]]',
    '',
    '- 闭卷考试',
    '- 约 8 道问答题',
    '',
    '## 机器学习基本方法',
    '',
    '监督学习使用带标签的数据'
  ].join('\n');
  expect(safeAnswer(input)).toBe(input);
  expect(answerParts(input, false)).toEqual({ body: input, rest: '' });
});

it('recovers only old image wrappers without shifting source positions or resuming a partial tail', () => {
  const image = '![](/课程/图.jpg)';
  const tail = image + '\n\n## 下一节\n\n- 要点';
  const quote = (body:string) => fence('text', body, '\x60'.repeat(3));
  const message = {role:'assistant' as const, from:0, id:'a', text:''};
  for (const text of [quote(tail), '说明\n\n' + quote('\n\n' + tail)]) {
    const value = answerReadingText({...message,text});
    expect(value).toHaveLength(text.length);
    expect(value.indexOf(image)).toBe(text.indexOf(image));
    expect(value).not.toContain('\x60\x60\x60text');
    expect(answerReadingText({...message,text,state:'streaming'})).toBe(text);
    expect(answerReadingText({...message,text,role:'user'})).toBe(text);
  }
  for (const text of [quote('## 标题\n\n![](https://example.org/a.jpg)'), quote('说明\n\n<script>x()</script>'),
      '示例\n\n'+quote(tail),quote(tail)+'\n\n末尾'])
    expect(answerReadingText({...message,text})).toBe(text);
});

it('recovers an old text wrapper caused by a local PDF citation', () => {
  const body = [
    '课程 PDF 第 8 页写明:',
    '',
    '![[/Users/meta/Documents/Elearning/AIS310014.01 人工智能在化学中的应用/2026-09-14 课程信息及考核相关.pdf#page=8]]',
    '',
    '- 闭卷考试',
    '',
    '## 机器学习基本方法'
  ].join('\n');
  const text = fence('text', body, '\x60'.repeat(3));
  const value = answerReadingText({ role: 'assistant', from: 0, id: 'a', text });
  expect(value).toHaveLength(text.length);
  expect(value).not.toContain('\x60\x60\x60text');
  expect(value).toContain('![[/Users/meta/Documents/Elearning/AIS310014.01 人工智能在化学中的应用/2026-09-14 课程信息及考核相关.pdf#page=8]]');
});
