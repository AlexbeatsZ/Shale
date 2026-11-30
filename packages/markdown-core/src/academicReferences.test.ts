import { expect, it } from 'vitest';
import { analyzeMarkdown, equations, imageEmbeds, imageCaption, academicBlocks, contentTargets, contentReferenceLabel, contentCaption,
  createContentTarget, fragmentRange, parseCalloutConfiguration } from './index.js';

it('counts every actual H1, uses zero before H1 and keeps independent counters', () => {
  const model = analyzeMarkdown('$$a$$\n\n![[a.png]]\n\n> [!proof] A\n> a\n\n# Empty\n\n# Active\n\n$$b$$\n\n![[b.png]]\n\n> [!proof] B\n> b\n\ntext\n\n> [!tip] C\n> c\n\n####### Local\n\n$$c$$');
  expect(equations(model).map(e => e.number)).toEqual(['0-1', '2-1', '2-2']);
  expect(imageEmbeds(model).map(e => e.number)).toEqual(['0-1', '2-1']);
  expect(academicBlocks(model).map(b => [b.type, b.number])).toEqual([['proof','0-1'],['proof','2-1'],['tip','2-1']]);
});

it('numbers embedded equations in the host chapter without using numbers as IDs', () => {
  const model = analyzeMarkdown('![[^eq-one]]\n\n# Empty\n\n# Chapter\n\n$$a$$ ^eq-one\n\n![[^eq-one]]');
  expect(equations(model)[0].number).toBe('2-1');
  expect(contentTargets(model).targets[0]).toMatchObject({ id:'eq-one', number:'2-1' });
});

it('accepts concrete callout identities and resolves labels independently of raw types', () => {
  const model = analyzeMarkdown('> [!my-result] Title\n> body\n>\n> ^my-result-energy-balance');
  const target = contentTargets(model).targets[0];
  expect(target).toMatchObject({ id:'my-result-energy-balance', kind:'callout', type:'my-result', number:'0-1' });
  expect(contentReferenceLabel(target, null, parseCalloutConfiguration('{"types":{"my-result":{"label":"Result"}}}'))).toBe('Result 0-1');
  expect(contentReferenceLabel(target, '~')).toBe('result-energy-balance');
  expect(contentReferenceLabel(target, '')).toBe('result-energy-balance');
  expect(contentReferenceLabel(target, 'Chosen')).toBe('Chosen');
  expect(contentTargets(analyzeMarkdown('> [!proof] A\n> body\n>\n> ^callout-old')).targets).toEqual([]);
});

it('uses English figure labels, never filenames, and keeps caption aliases separate', () => {
  const model = analyzeMarkdown('![[secret-name.png]]\n\n![[another.png|]]\n\n![[file.png|~]] ^fig-energy-balance\n\n![[last.png|Title]]');
  expect(imageEmbeds(model).map(imageCaption)).toEqual(['Fig. 0-1','Fig. 0-2','Fig. 0-3 energy-balance','Fig. 0-4 Title']);
  const target = contentTargets(model).targets[0];
  expect(contentReferenceLabel(target,null)).toBe('Fig. 0-3');
  expect(contentReferenceLabel(target,'')).toBe('energy-balance');
  expect(contentReferenceLabel(target,'~')).toBe('energy-balance');
  expect(contentReferenceLabel(target,'Alias')).toBe('Alias');
});

it('parses the agreed caption block immediately before a table and preserves AnyBlock prefix', () => {
  for (const gap of ['\n','\n\n']) for (const [raw,title] of [['Title','Table 0-1 Title'],['','Table 0-1'],['~','Table 0-1 energy-balance']]) {
    const source = `[|${raw}]${gap}| A |\n|---|\n| B |\n\n^table-energy-balance`;
    const model = analyzeMarkdown(source), target = contentTargets(model).targets[0];
    expect(target?.kind).toBe('table');
    expect(contentCaption(target)).toBe(title);
    expect(model.text.slice(fragmentRange(model,'^table-energy-balance')!.from)).toBe(source);
  }
  // Command-bearing table markers retain their original effect semantics until the separator rule is confirmed.
  expect(academicBlocks(analyzeMarkdown('[sort|Title]\n| A |\n|---|\n| B |'))[0].caption).toBeUndefined();
});

it('creates each structural ID once and keeps it stable when chapters are inserted', () => {
  for(const [source, kind, id, at] of [
    ['![[a.png]]','figure','fig-energy-balance',0],
    ['> [!proof] A\n> body','callout','proof-energy-balance',2],
    ['[|~]\n| A |\n|---|\n| B |','table','table-energy-balance',7],
  ] as const) {
    const creation=createContentTarget(analyzeMarkdown(source),{from:at,to:at},kind,id);
    let next=source;for(const c of [...creation.changes].reverse())next=next.slice(0,c.from)+c.insert+next.slice(c.to);
    const model=analyzeMarkdown(next), target=contentTargets(model).targets.find(t=>t.id===id)!;
    expect(createContentTarget(model,target.focus,kind)).toEqual({id,changes:[]});
    expect(contentTargets(analyzeMarkdown('# Empty\n\n# Actual\n\n'+next)).targets.find(t=>t.id===id)?.number).toBe('2-1');
  }
});

it('fails closed for duplicate identities even when their visible numbers differ', () => {
  const model=analyzeMarkdown('![[a.png]] ^fig-same\n\n# Chapter\n\n![[b.png]] ^fig-same');
  expect(contentTargets(model).targets).toEqual([]);
  expect(fragmentRange(model,'^fig-same')).toBeNull();
});

it('does not create or guess an identity when rendering tilde without one', () => {
  const model=analyzeMarkdown('![[filename.png|~]]');
  expect(imageCaption(imageEmbeds(model)[0])).toBe('Fig. 0-1');
  expect(model.text).toBe('![[filename.png|~]]');
  expect(contentTargets(model).targets).toEqual([]);
});


it('references exactly the selected arbitrary text and preserves surrounding formatting', () => {
  const source='Before **important words** after';
  const from=source.indexOf('important'), to=from+'important'.length;
  const created=createContentTarget(analyzeMarkdown(source),{from,to},'range','range-selected');
  let text=source; for(const c of [...created.changes].reverse()) text=text.slice(0,c.from)+c.insert+text.slice(c.to);
  const model=analyzeMarkdown(text), target=contentTargets(model).targets[0];
  expect(text.slice(target.from,target.to)).toBe('important');
  expect(text.replace(/%%\^range-selected:(?:start|end)%%/g,'')).toBe(source);
  expect(createContentTarget(model,target.focus,'range')).toEqual({id:'range-selected',changes:[]});
});

it('rejects range boundaries inside literal syntax and never indexes fake comment markers inside code', () => {
  const text='Before `literal words` after', from=text.indexOf('literal');
  expect(()=>createContentTarget(analyzeMarkdown(text),{from,to:from+7},'range','range-bad')).toThrow(/切断/);
  expect(contentTargets(analyzeMarkdown('`%%^range-fake:start%%text%%^range-fake:end%%`')).targets).toEqual([]);
});
