import { expect, it, vi } from 'vitest';
import { EditorState, EditorSelection, Annotation } from '@codemirror/state';

vi.mock('./writing/editing', () => ({ writingOperation: Annotation.define<string>() }));
import { contentClipboard, type ClipboardOptions } from './contentClipboard';
import { syntaxModel } from './syntaxModel';
import { EditorView } from '@codemirror/view';
import { host } from './host';
import { normalizeMathPasteLayout } from './writing/mathLayout';

const heading = '# Title ^heading-one\n\n[[^heading-one|label]] [local](#^heading-one)\n';
function editor(text = '', writable = true, pasteImages?: ClipboardOptions['pasteImages'], format: ClipboardOptions['format'] = text => text) {
  let state = EditorState.create({ doc: text, extensions: [syntaxModel, EditorState.allowMultipleSelections.of(true)] });
  const view = { get state() { return state; }, composing: false, focus: vi.fn(),
    dispatch: (spec: Parameters<EditorState['update']>[0]) => { state = state.update(spec).state; } } as unknown as EditorView;
  const controller = contentClipboard({ source: () => ({ model: state.field(syntaxModel), offset: 0 }),
    writable: () => writable,
    format, pasteImages, reportError: error => { throw error; } });
  return { view, controller, setWritable: (value: boolean) => { writable = value; } };
}

it('formats each paste range with its own structural context and HTML payload', async () => {
  const html = '<span>source</span>', text = '$$a\n=b$$';
  vi.stubGlobal('navigator', { clipboard: { read: async () => [{ types: ['text/plain', 'text/html'], getType: async (type: string) => new Blob([type === 'text/html' ? html : text]) }] } });
  const seen: (string | undefined)[] = [];
  try {
    const target = editor('> \n\n> > ', true, undefined, (text, view, sourceHtml, range) => {
      seen.push(sourceHtml);
      const from = range!.from;
      return normalizeMathPasteLayout(text, view.state.sliceDoc(view.state.doc.lineAt(from).from, from));
    });
    target.view.dispatch({ selection: EditorSelection.create([EditorSelection.cursor(2), EditorSelection.cursor(8)]) });
    await target.controller.paste(target.view);
    expect(target.view.state.doc.toString()).toBe('> $$a =b$$\n\n> > $$a =b$$');
    expect(seen).toEqual([html, html]);
  } finally { vi.unstubAllGlobals(); }
});

it('context-menu guards read-only, plain cut, and clipboard write failure', async () => {
  let value = '';
  vi.stubGlobal('navigator', { clipboard: { writeText: async () => { throw new Error('denied'); }, readText: async () => heading } });
  try {
    const readonly = editor('unchanged', false);
    await readonly.controller.paste(readonly.view);
    expect(readonly.view.state.doc.toString()).toBe('unchanged');
    const source = editor('plain');
    source.view.dispatch({ selection: { anchor: 0, head: 5 } });
    await expect(source.controller.copy(source.view, true)).rejects.toThrow('denied');
    expect(source.view.state.doc.toString()).toBe('plain');
    vi.stubGlobal('navigator', { clipboard: { writeText: async (text: string) => { value = text; } } });
    await source.controller.copy(source.view, true);
    expect(value).toBe('plain');
    expect(source.view.state.doc.toString()).toBe('');
  } finally { vi.unstubAllGlobals(); }
});

function nativeEditor(text = '', writable = true, pasteImages?: ClipboardOptions['pasteImages']) {
  const spy = vi.spyOn(EditorView, 'domEventHandlers');
  const current = editor(text, writable, pasteImages);
  const handlers = spy.mock.calls.at(-1)![0];
  spy.mockRestore();
  return { ...current, handlers };
}

function clipboardEvent(files: unknown[] = []) {
  const data = new Map<string, string>();
  return { clipboardData: { files, getData: (type: string) => data.get(type) ?? '', setData: (type: string, value: string) => data.set(type, value) },
    preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as ClipboardEvent;
}

it('native copy/cut/paste preserve literal IDs', () => {
  const source = nativeEditor(heading), target = nativeEditor();
  source.view.dispatch({ selection: { anchor: 0, head: heading.length } });
  const event = clipboardEvent();
  expect(source.handlers.cut!(event, source.view)).toBe(true);
  expect(event.clipboardData!.getData('text/plain')).toBe(heading);
  expect(source.view.state.doc.toString()).toBe('');
  expect(target.handlers.paste!(event, target.view)).toBe(true);
  expect(target.view.state.doc.toString()).toBe(heading);
  target.view.dispatch({ selection: { anchor: target.view.state.doc.length } });
  target.handlers.paste!(event, target.view);
  expect(target.view.state.doc.toString()).toBe(heading.repeat(2));
  const copiedEvent = clipboardEvent();
  target.view.dispatch({ selection: { anchor: 0, head: target.view.state.doc.length } });
  expect(target.handlers.copy!(copiedEvent, target.view)).toBe(true);
  const next = nativeEditor();
  next.handlers.paste!(copiedEvent, next.view);
  expect(next.view.state.doc.toString()).toBe(heading.repeat(2));
});

it('native paste formats external text and retains file handlers; read-only blocks mutations', () => {
  const target = nativeEditor();
  const external = clipboardEvent();
  external.clipboardData!.setData('text/plain', heading);
  expect(target.handlers.paste!(external, target.view)).toBe(true);
  expect(external.preventDefault).toHaveBeenCalled();
  expect(target.view.state.doc.toString()).toBe(heading);
  const attachment = clipboardEvent([{ type: 'image/png' }]);
  expect(target.handlers.paste!(attachment, target.view)).toBe(true);
  expect(attachment.preventDefault).toHaveBeenCalled();
  expect(attachment.stopPropagation).not.toHaveBeenCalled();
  const readonly = nativeEditor(heading, false);
  expect(readonly.handlers.cut!(external, readonly.view)).toBe(true);
  expect(readonly.handlers.paste!(attachment, readonly.view)).toBe(true);
  expect(attachment.stopPropagation).toHaveBeenCalled();
  expect(readonly.view.state.doc.toString()).toBe(heading);
});

it('async menu operations do not edit a changed selection or a newly locked view', async () => {
  let finish: (text: string) => void = () => {};
  vi.stubGlobal('navigator', { clipboard: { readText: () => new Promise<string>(resolve => { finish = resolve; }) } });
  try {
    const target = editor('before');
    const pending = target.controller.paste(target.view);
    target.view.dispatch({ selection: { anchor: 2 } });
    finish(heading);
    await pending;
    expect(target.view.state.doc.toString()).toBe('before');
    const locked = target.controller.paste(target.view);
    target.setWritable(false);
    finish(heading);
    await locked;
    expect(target.view.state.doc.toString()).toBe('before');
  } finally { vi.unstubAllGlobals(); }
});

it('menu paste keeps its clicked selection when focus restoration re-reads the DOM selection', async () => {
  let finish: (text: string) => void = () => {};
  vi.stubGlobal('navigator', { clipboard: { readText: () => new Promise<string>(resolve => { finish = resolve; }) } });
  try {
    const target = editor('one two three');
    target.view.dispatch({ selection: { anchor: 4, head: 7 } });
    const pending = target.controller.paste(target.view, { menu: true, focus: false });
    target.view.dispatch({ selection: { anchor: 0 } });
    finish('2');
    await pending;
    expect(target.view.state.doc.toString()).toBe('one 2 three');
    expect(target.view.focus).not.toHaveBeenCalled();
    const edited = target.controller.paste(target.view, { menu: true });
    target.view.dispatch({ changes: { from: 0, insert: 'x' } });
    finish('lost');
    await edited;
    expect(target.view.state.doc.toString()).toBe('xone 2 three');
  } finally { vi.unstubAllGlobals(); }
});

it('effects-only transactions during an asynchronous read do not drop the paste', async () => {
  let finish: (text: string) => void = () => {};
  vi.stubGlobal('navigator', { clipboard: { readText: () => new Promise<string>(resolve => { finish = resolve; }) } });
  try {
    const target = editor('before');
    const pending = target.controller.paste(target.view);
    target.view.dispatch({});
    finish('X');
    await pending;
    expect(target.view.state.doc.toString()).toBe('Xbefore');
    expect(target.view.focus).toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});

it.each(['pending', 'empty'] as const)('Android WebView async clipboard (%s) falls back to the host bridge', async kind => {
  vi.useFakeTimers();
  const bridge = vi.spyOn(host, 'readClipboardText').mockResolvedValue('bridge');
  class Item { types = ['text/plain']; async getType() { return new Blob([''], { type: 'text/plain' }); } }
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 ShaleAndroid/0.1.94',
    clipboard: { read: () => kind === 'pending' ? new Promise(() => {}) : Promise.resolve([new Item()]) } });
  try {
    const target = editor('');
    const pending = target.controller.paste(target.view);
    await vi.advanceTimersByTimeAsync(1600);
    await pending;
    expect(bridge).toHaveBeenCalledOnce();
    expect(target.view.state.doc.toString()).toBe('bridge');
  } finally { bridge.mockRestore(); vi.unstubAllGlobals(); vi.useRealTimers(); }
});

it('native image paste calls the shared insertion once and stops the outer workspace handler', async () => {
  const pasteImages = vi.fn(), target = nativeEditor('', true, pasteImages);
  const file = new File(['image'], 'one.png', { type: 'image/png' });
  const event = clipboardEvent([file]);
  expect(target.handlers.paste!(event, target.view)).toBe(true);
  expect(event.preventDefault).toHaveBeenCalled();
  expect(event.stopPropagation).toHaveBeenCalled();
  expect(pasteImages).toHaveBeenCalledExactlyOnceWith([file], target.view);
});

it('Ctrl+V and context-menu image paste use the same insertion callback', async () => {
  const pasteImages = vi.fn(), target = editor('before', true, pasteImages);
  vi.stubGlobal('navigator', { clipboard: { read: async () => [
    { types: ['image/png'], getType: async () => new Blob(['png'], { type: 'image/png' }) },
    { types: ['image/svg+xml'], getType: async () => new Blob(['svg'], { type: 'image/svg+xml' }) },
  ] } });
  try {
    await target.controller.paste(target.view);
    expect(pasteImages).toHaveBeenCalledTimes(1);
    expect(pasteImages.mock.calls[0][0].map((file: File) => [file.name, file.type])).toEqual([
      ['image.png', 'image/png'], ['image.svg', 'image/svg+xml'],
    ]);
    expect(target.view.state.doc.toString()).toBe('before');
  } finally { vi.unstubAllGlobals(); }
});
