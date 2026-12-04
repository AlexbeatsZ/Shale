import { afterEach, expect, it, vi } from 'vitest';
import { analyzeMarkdown, DocumentSession, boxedEquations } from '@shale/markdown-core';
import { copySourceContentReference, isCurrentSourceModel } from './contentReferenceCommands';

vi.mock('./store', () => ({ useStore: { getState: () => ({ notify: vi.fn() }) } }));
vi.mock('./activeEditor', () => ({ getActiveEditor: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

it('navigable source models remain valid after editor adoption at the same version', async () => {
  const write = vi.fn(async () => ({ revision: 'saved' }));
  const session = new DocumentSession('note.md', '$$\\boxed{x}$$\n', 'initial', write);
  let published = session.analysis;
  session.subscribe(() => { published = session.analysis; });
  session.edit(0, [{ from: 0, to: 0, insert: 'Edited paragraph.\n\n' }], 'input.type');
  session.acceptAnalysis(analyzeMarkdown(session.snapshot.text, session.id, session.snapshot.version));
  expect(session.analysis).not.toBe(published);
  expect(isCurrentSourceModel(session, published)).toBe(true);
  const copy = vi.fn(); vi.stubGlobal('navigator', { clipboard: { writeText: copy } });
  const equation = boxedEquations(published)[0];
  const reference = await copySourceContentReference({ session, model: published, range: equation, kind: 'equation' }, true);
  expect(reference).toMatch(/^!\[\[\^eq-/);
  expect(write).toHaveBeenCalledOnce(); expect(copy).toHaveBeenCalledWith(reference);
  expect(session.snapshot.text).toContain('Edited paragraph.');
});

it('rejects a genuinely changed source before saving or replacing the clipboard', async () => {
  const write = vi.fn(async () => ({})), copy = vi.fn();
  vi.stubGlobal('navigator', { clipboard: { writeText: copy } });
  const session = new DocumentSession('note.md', '$$\\boxed{x}$$\n', 'initial', write);
  const model = session.analysis, range = boxedEquations(model)[0];
  session.edit(0, [{ from: 0, to: 0, insert: 'Changed\n\n' }], 'input.type');
  expect(isCurrentSourceModel(session, model)).toBe(false);
  await expect(copySourceContentReference({ session, model, range, kind: 'equation' }, false)).rejects.toThrow('来源文档已变化');
  expect(write).not.toHaveBeenCalled(); expect(copy).not.toHaveBeenCalled();
});

it('rejects a same-version model belonging to another document or different text', () => {
  const session = new DocumentSession('note.md', '$$\\boxed{x}$$\n', undefined, async () => ({}));
  expect(isCurrentSourceModel(session, analyzeMarkdown(session.snapshot.text, 'other.md', session.snapshot.version))).toBe(false);
  expect(isCurrentSourceModel(session, analyzeMarkdown('$$\\boxed{y}$$\n', session.id, session.snapshot.version))).toBe(false);
});
