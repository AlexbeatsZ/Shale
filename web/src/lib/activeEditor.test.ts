import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorView } from '@codemirror/view';

const contexts = vi.hoisted(() => new WeakMap<object, { sourcePath: string; navigationId?: string }>());
vi.mock('./renderContext', () => ({
  contextOf: (view: object) => contexts.get(view) ?? { sourcePath: '' },
}));

import { activateNavigation, getActiveEditor, getEditorForPath, registerEditor } from './activeEditor';

function fakeView(sourcePath: string, viewId: string): EditorView {
  const host = { dataset: { viewId } } as unknown as HTMLElement;
  const dom = {
    isConnected: true,
    closest: (selector: string) => {
      if (selector.includes('[hidden]')) return null;
      if (selector.includes('[data-view-id]')) return host;
      return null;
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } as unknown as HTMLElement;
  const view = { dom, hasFocus: false } as unknown as EditorView;
  contexts.set(view, { sourcePath, navigationId: viewId });
  return view;
}

describe('activeEditor pane resolution', () => {
  const cleanups: (() => void)[] = [];

  beforeEach(() => {
    vi.stubGlobal('document', { activeElement: null });
    activateNavigation('main');
  });

  afterEach(() => {
    while (cleanups.length) cleanups.pop()?.();
    vi.unstubAllGlobals();
  });

  it('resolves getEditorForPath to the active navigation pane when two panes share the same document', () => {
    const mainView = fakeView('same.md', 'main');
    const splitView = fakeView('same.md', 'split');
    cleanups.push(registerEditor(mainView, { undo: () => false, redo: () => false }));
    cleanups.push(registerEditor(splitView, { undo: () => false, redo: () => false }));

    activateNavigation('split');
    expect(getActiveEditor()).toBe(splitView);
    expect(getEditorForPath('same.md')).toBe(splitView);

    activateNavigation('main');
    expect(getActiveEditor()).toBe(mainView);
    expect(getEditorForPath('same.md')).toBe(mainView);
  });

  it('still falls back to another mounted pane when the active navigation pane shows a different document', () => {
    const mainView = fakeView('note-a.md', 'main');
    const splitView = fakeView('note-b.md', 'split');
    cleanups.push(registerEditor(mainView, { undo: () => false, redo: () => false }));
    cleanups.push(registerEditor(splitView, { undo: () => false, redo: () => false }));

    activateNavigation('split');
    expect(getActiveEditor()).toBe(splitView);
    expect(getEditorForPath('note-a.md')).toBe(mainView);
  });
});
