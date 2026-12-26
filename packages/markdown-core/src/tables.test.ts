import { expect, it } from 'vitest';
import { analyzeMarkdown } from './syntax.js';
import { tableModels, editTableCell, changeTable } from './tables.js';
import { SourceDocument } from './source.js';

it('patches one cell without changing pipes, alignment, escaping or line endings', () => {
  const raw = '\ufeff| **A**  | B |\r\n| :--- | ---: |\n| x\\|y | `z` |\r\n';
  const doc = new SourceDocument(raw);
  const table = tableModels(analyzeMarkdown(doc.text))[0];
  doc.apply([editTableCell(table, 1, 1, '**new**')]);
  expect(doc.raw).toBe(raw.replace('`z`', '**new**'));
  expect(table.rows[1].cells[0].text).toBe('x\\|y');
});

it('structural edits preserve untouched cell tokens and nested quote prefixes', () => {
  const text = '> | a  | b |\n> | :--- | ---: |\n> | c | d |\n\nend';
  const doc = new SourceDocument(text);
  let table = tableModels(analyzeMarkdown(doc.text))[0];
  doc.apply(changeTable(table, { kind: 'align', column: 1, align: 'center' }));
  expect(doc.raw).toBe(text.replace('---:', ':---:'));
  table = tableModels(analyzeMarkdown(doc.text))[0];
  doc.apply(changeTable(table, { kind: 'insertRow', row: 1 }));
  expect(doc.raw).toContain('> | c | d |\n> |  |  |\n\nend');
  expect(doc.raw).toContain('> | a  | b |');
});

it('does not find tables inside code and rejects malformed cell editing', () => {
  expect(tableModels(analyzeMarkdown('```\n| a | b |\n| --- | --- |\n```'))).toEqual([]);
  const table = tableModels(analyzeMarkdown('| a | b |\n| --- | --- |\n| only |'))[0];
  expect(table.editable).toBe(false);
  expect(() => editTableCell(table, 1, 1, 'new')).toThrow();
});

it('moves rows/columns and inserts/deletes columns using local token patches', () => {
  const original = '| a  | b |\n| :--- | ---: |\n| c | d |\n| e | f |';
  const doc = new SourceDocument(original);
  const mutate = (operation: Parameters<typeof changeTable>[1]) => doc.apply(changeTable(tableModels(analyzeMarkdown(doc.text))[0], operation));
  mutate({ kind: 'moveColumn', column: 0, to: 1 });
  expect(doc.raw).toBe('| b  | a |\n| ---: | :--- |\n| d | c |\n| f | e |');
  mutate({ kind: 'moveRow', row: 0, to: 1 });
  expect(doc.raw).toContain('| f | e |\n| d | c |');
  mutate({ kind: 'insertColumn', column: 1 });
  expect(tableModels(analyzeMarkdown(doc.text))[0].align).toHaveLength(3);
  mutate({ kind: 'deleteColumn', column: 1 });
  expect(doc.raw).toBe('| b  | a |\n| ---: | :--- |\n| f | e |\n| d | c |');
});

it('keeps electrode, ket, probability and absolute-value pipes within complete formulas in both models', async () => {
  const { isTableCellRange } = await import('./tables.js');
  const { mathRegions } = await import('./math.js');
  const source = [String.raw`| 电极 | \(P(A|B)\) | 还原反应 |`, '| --- | --- | --- |',
    String.raw`| 锌 | \(\ce{Zn^2+ | Zn}\) | \(\ce{Zn^2+ + 2e- -> Zn}\) |`,
    String.raw`| 氢 | $\ce{H+ | H2 | Pt}$ | $$|x|$$ |`,
    String.raw`| 量子 | \[\langle a|H|b\rangle\] | tail |`,
    String.raw`| 普通 | A\|B | C |`].join('\n');
  const model = analyzeMarkdown(source);
  const table = tableModels(model)[0];
  expect(table.editable).toBe(true);
  expect(table.rows.map(row => row.cells.length)).toEqual([3,3,3,3,3]);
  expect(table.rows[1].cells.map(cell => cell.text)).toEqual(['锌', String.raw`\(\ce{Zn^2+ | Zn}\)`, String.raw`\(\ce{Zn^2+ + 2e- -> Zn}\)`]);
  expect(table.rows[2].cells[1].text).toBe(String.raw`$\ce{H+ | H2 | Pt}$`);
  expect(table.rows[3].cells[1].text).toBe(String.raw`\[\langle a|H|b\rangle\]`);
  for (const row of table.rows) for (const cell of row.cells) expect(isTableCellRange(model, cell.from, cell.to)).toBe(true);
  expect(mathRegions(model).filter(region => region.closed).map(region => region.tex)).toContain(String.raw`\ce{Zn^2+ | Zn}`);
  const doc = new SourceDocument(source);
  const replacement = String.raw`\(\ce{Fe^3+,Fe^2+ | Pt}\) | text || more`;
  doc.apply([editTableCell(table, 1, 1, replacement)]);
  expect(tableModels(analyzeMarkdown(doc.text))[0].rows[1].cells[1].text).toBe(String.raw`\(\ce{Fe^3+,Fe^2+ | Pt}\) \| text \|\| more`);
  expect(doc.raw).toBe(source.replace(table.rows[1].cells[1].text, String.raw`\(\ce{Fe^3+,Fe^2+ | Pt}\) \| text \|\| more`));
});

it('does not swallow rows when a streamed formula is incomplete, then recovers the entire cell on closure', () => {
  const head = '| A | B | C |\n| --- | --- | --- |\n';
  const partial = head + String.raw`| electrode | \(\ce{H+ | H2 | Pt}`;
  expect(tableModels(analyzeMarkdown(partial))[0].editable).toBe(false);
  const source = partial + String.raw`\) | reaction |` + '\n| next | row | intact |';
  const table = tableModels(analyzeMarkdown(source))[0];
  expect(table.editable).toBe(true);
  expect(table.rows[1].cells.map(c => c.text)).toEqual(['electrode', String.raw`\(\ce{H+ | H2 | Pt}\)`, 'reaction']);
  expect(table.rows[2].cells.map(c => c.text)).toEqual(['next', 'row', 'intact']);
});

it('keeps original GFM escapes/code behavior and quote prefixes', () => {
  const lines = [String.raw`> | $|x|$ | A |`, '> | --- | --- |', String.raw`> | A\|B | \(P(a|b)\) |`];
  const table = tableModels(analyzeMarkdown(lines.join('\n')))[0];
  expect(table.editable).toBe(true);
  expect(table.rows[1].cells.map(c => c.text)).toEqual([String.raw`A\|B`, String.raw`\(P(a|b)\)`]);
  const code = '| A | B |\n| --- | --- |\n| `$(a|b)$` | value |';
  expect(tableModels(analyzeMarkdown(code))[0].editable).toBe(false);
});
