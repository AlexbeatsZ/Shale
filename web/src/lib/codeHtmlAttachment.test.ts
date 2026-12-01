import { expect, it, vi, beforeEach } from 'vitest';
import { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { DocumentSession } from '../../../packages/markdown-core/src/session';
import { convertCodeToHtml, htmlAttachmentName } from './codeHtmlAttachment';
import { renderContext } from './renderContext';
import { syntaxModel } from './syntaxModel';
const mocks = vi.hoisted(() => ({ upload: vi.fn(), get: vi.fn() }));
vi.mock('./api', () => ({ api: { upload: mocks.upload } }));
vi.mock('./documents', () => ({ documents: { get: mocks.get } }));
beforeEach(() => vi.clearAllMocks());
const html = '<!doctype html><html><body>interactive</body></html>';
function fixture() {
  const block = '```js-widget\ncontainer.textContent="graph";\n```';
  const text = 'before\n\n' + block + '\n\nafter';
  const session = new DocumentSession('notes/A.md', text, undefined, async () => ({}));
  const state = EditorState.create({ doc: text, extensions: [syntaxModel, renderContext.of({ sourcePath: session.id, allowScriptExecution: true } as never)] });
  const view = { state, dom: { isConnected: false } } as unknown as EditorView;
  mocks.get.mockImplementation(id => id === session.id ? session : undefined);
  const range = { from: text.indexOf('```'), to: text.indexOf('```') + block.length };
  return { session, view, range, block, text };
}
it('uses the configured attachment upload and replaces the exact original block with an undoable explicit reference', async () => {
  const f = fixture(); mocks.upload.mockResolvedValue({ path: 'my-assets/graph.html' });
  await convertCodeToHtml(f.view, f.range, html, 'graph.html');
  expect(mocks.upload).toHaveBeenCalledWith(expect.objectContaining({ name: 'graph.html' }), undefined, 'notes/A.md');
  expect(f.session.snapshot.text).toBe('before\n\n![[my-assets/graph.html]]\n\nafter');
  expect(f.session.undo()).toBe(true); expect(f.session.snapshot.text).toBe(f.text);
});
it('maps prefix edits while upload is pending', async () => {
  const f = fixture(); let done!: (value: { path: string }) => void;
  mocks.upload.mockReturnValue(new Promise(resolve => { done = resolve; }));
  const operation = convertCodeToHtml(f.view, f.range, html, 'graph.html');
  f.session.edit(f.session.snapshot.version, [{ from: 0, to: 0, insert: 'prefix\n' }]);
  done({ path: 'assets/graph.html' }); await operation;
  expect(f.session.snapshot.text).toBe('prefix\nbefore\n\n![[assets/graph.html]]\n\nafter');
});
it('preserves changed code and reports the already saved attachment', async () => {
  const f = fixture(); let done!: (value: { path: string }) => void;
  mocks.upload.mockReturnValue(new Promise(resolve => { done = resolve; }));
  const operation = convertCodeToHtml(f.view, f.range, html, 'graph.html');
  f.session.edit(f.session.snapshot.version, [{ from: f.range.from + 15, to: f.range.from + 15, insert: 'new' }]);
  done({ path: 'assets/graph.html' });
  await expect(operation).rejects.toThrow('HTML 已保存到 assets/graph.html，原代码块保留');
  expect(f.session.snapshot.text).toContain('new'); expect(f.session.snapshot.text).not.toContain('![[assets/graph.html]]');
});
it('upload failure leaves the original block untouched', async () => {
  const f = fixture(); mocks.upload.mockRejectedValue(new Error('offline'));
  await expect(convertCodeToHtml(f.view, f.range, html, 'graph.html')).rejects.toThrow('offline');
  expect(f.session.snapshot.text).toBe(f.text);
});
it('normalizes filenames and rejects non-HTML or oversized payloads before upload', async () => {
  expect(htmlAttachmentName('../A#B/plot')).toBe('..-A-B-plot.html');
  const f = fixture(); await expect(convertCodeToHtml(f.view, f.range, '<svg/>', 'x.html')).rejects.toThrow('完整 HTML');
  expect(mocks.upload).not.toHaveBeenCalled();
});
