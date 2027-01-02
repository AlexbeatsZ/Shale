import { groupMembers } from './tabGroups';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(), remove: vi.fn(), tree: vi.fn(), saveDraft: vi.fn(), getUiState: vi.fn(), putUiState: vi.fn(), mutations: 0, navigation: 'main' }));
vi.mock('./api', () => ({ ApiError: class ApiError extends Error { status = 404; }, api: { read: host.read, write: host.write, remove: host.remove, tree: host.tree, getUiState: host.getUiState, putUiState: host.putUiState,
  saveDraft: host.saveDraft, clearDraft: async () => ({ ok: true }) }, pendingMutations: () => host.mutations }));
vi.mock('./tags/folderSession', async () => ({ WorkspaceDocumentSession: (await import('@shale/markdown-core')).DocumentSession }));
vi.mock('./writing/format', () => ({ manualSave: vi.fn() }));
vi.mock('./fragmentNavigation', () => ({ navigateTo: vi.fn(), captureLocation: vi.fn(), cancelNavigation: vi.fn() }));
vi.mock('./activeEditor', () => ({ getActiveEditor: () => null, getActiveNavigationId: () => host.navigation, activateNavigation: (id: string) => { host.navigation = id; } }));
vi.mock('./renderContext', () => ({ contextOf: vi.fn() }));

let workspace: typeof import('./store');
let documents: typeof import('./documents')['documents'];

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((accept, decline) => { resolve = accept; reject = decline; });
  return { promise, resolve, reject };
}

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal('window', Object.assign(globalThis, { innerWidth: 1280, innerHeight: 800 }));
  vi.stubGlobal('document', { querySelector: () => null, querySelectorAll: () => [] });
  host.read.mockReset().mockResolvedValue({ content: 'original', revision: 'base', vault: 'fixture' });
  host.write.mockReset().mockResolvedValue({ revision: 'saved' });
  host.remove.mockReset().mockResolvedValue({ deleted: false });
  host.tree.mockReset().mockResolvedValue({ name: 'vault', path: '', type: 'folder', children: [] });
  host.saveDraft.mockReset().mockResolvedValue({ ok: true });
  host.getUiState.mockReset().mockResolvedValue({});
  host.putUiState.mockReset().mockResolvedValue({ ok: true });
  host.mutations = 0;
  host.navigation = 'main';
  workspace = await import('./store');
  documents = (await import('./documents')).documents;
});

afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('dismisses only the toast that owns the dismissal, even when a later toast reuses the text', async () => {
  const { notify } = workspace.useStore.getState();
  const dismissEarlier = notify('操作提示', 100);
  const dismissCurrent = notify('操作提示', 0);
  dismissEarlier();
  await vi.advanceTimersByTimeAsync(100);
  expect(workspace.useStore.getState()).toMatchObject({ toast: '操作提示', toastPersistent: true });
  dismissCurrent();
  expect(workspace.useStore.getState()).toMatchObject({ toast: '', toastPersistent: false });
});

describe('workspace persistence acknowledgements', () => {
  it('restores duplicate identities and group order, persists them and drops transient selection', async () => {
    const tabs = [{ path: 'A.md', title: 'A', groupColor: 'blue', groupOrder: 1 },
      { id: 'tab:copy', path: 'A.md', title: 'A', groupColor: 'blue', groupOrder: 0 }];
    host.getUiState.mockResolvedValue({ tabs, activePath: 'A.md', activeTabId: 'tab:copy', selectedTabs: ['A.md'] });
    await workspace.useStore.getState().loadUiState();
    expect(workspace.useStore.getState().panes.main.tabId).toBe('tab:copy');
    const migrated = tabs.map(({ groupColor, groupOrder, ...tab }) => ({ ...tab, groups: { [groupColor]: groupOrder } }));
    expect(workspace.useStore.getState().tabs).toEqual(migrated);
    expect(workspace.useStore.getState().selectedTabs).toEqual([]);
    workspace.useStore.getState().setSelectedTabs(['tab:copy']);
    workspace.useStore.getState().setTabGroup(['tab:copy'], 'red');
    await workspace.flushWorkspaceState();
    expect(host.putUiState.mock.calls.at(-1)?.[0]).toMatchObject({ activeTabId: 'tab:copy', tabs: [migrated[0], { ...migrated[1], groups: { blue: 0, red: 0 } }] });
    expect(host.putUiState.mock.calls.at(-1)?.[0]).not.toHaveProperty('selectedTabs');
  });

  it('duplicates a note without copying its content, closes only that view and shares the document session', async () => {
    const s = workspace.useStore.getState();
    await s.openFile('A.md');
    const session = documents.get('A.md');
    await s.duplicateTab('A.md');
    const copy = workspace.useStore.getState().tabs[1];
    expect(copy.path).toBe('A.md'); expect(copy.id).toMatch(/^tab:/);
    expect(workspace.useStore.getState().panes.main.tabId).toBe(copy.id);
    expect(documents.get('A.md')).toBe(session);
    expect(host.write).not.toHaveBeenCalled();
    await s.closeTab(copy.id!);
    expect(workspace.useStore.getState().tabs.map(tab => tab.path)).toEqual(['A.md']);
    expect(documents.get('A.md')).toBe(session);
  });

  it('exchanges two same-file split views by tab identity and closes only the requested pane', async () => {
    const s = workspace.useStore.getState();
    await s.openFile('A.md'); await s.duplicateTab('A.md');
    const copy = workspace.useStore.getState().tabs[1].id!;
    await s.showTab('A.md'); await s.openToSide(copy);
    await s.swapTabs('A.md', copy);
    expect(workspace.useStore.getState()).toMatchObject({ panes: { main: { path: 'A.md', tabId: copy }, split: { path: 'A.md', tabId: 'A.md' } } });
    await s.closePane('split');
    const buffered = workspace.useStore.getState();
    expect(buffered.panes.main.tabId).toBe(copy);
    expect(buffered.panes.split.path).toMatch(/^home:/);
    expect(buffered.tabs.map(tab => tab.id ?? tab.path)).toEqual(expect.arrayContaining([copy, buffered.panes.split.path]));
    await s.closePane('split');
    expect(workspace.useStore.getState().panes.split.path).toBeNull();
    expect(workspace.useStore.getState().tabs.map(tab => tab.id ?? tab.path)).toEqual([copy]);
    expect(workspace.useStore.getState().panes.main.tabId).toBe(copy);
  });

  it('reuses an eligible group member and lets the explicit exit bypass the buffer', async () => {
    const s = workspace.useStore.getState();
    for (const path of ['A.md', 'B.md', 'C.md']) await s.openFile(path);
    s.setTabGroup(['A.md', 'B.md', 'C.md'], 'blue');
    await s.showTab('A.md');
    await s.openToSide('B.md');
    await s.closePane('main');
    expect(workspace.useStore.getState().panes).toMatchObject({main:{path:'C.md'},split:{path:'B.md'}});
    await s.closeSplit();
    expect(workspace.useStore.getState().panes.split.path).toBeNull();
    expect(workspace.useStore.getState().tabs.map(t=>t.path)).toEqual(['B.md','C.md']);
  });

  it('consumes the active launcher on selection, split replacement and sidebar transfer, but not on background open', async () => {
    const get = workspace.useStore.getState, s = get();
    await s.openFile('A.md');
    await s.openHomepage();
    const home = get().panes.main.path;
    await s.navigate('B.md', { disposition: 'background' });
    expect(get().panes.main.path).toBe(home);
    await s.showTab('A.md');
    expect(get().tabs.map(t => t.path)).toEqual(['A.md', 'B.md']);
    expect(get().panes.main.history.map(item => item.path)).not.toContain(home);
    await s.openHomepage('split');
    await s.replacePane('split', get().tabs.find(t => t.path === 'B.md')!.id!);
    expect(get().panes.split.path).toBe('B.md');
    expect(get().tabs.map(t => t.path)).toEqual(['A.md', 'B.md']);
    await s.closePane('main');
    expect(get().panes.main.path).toMatch(/^home:/);
    await s.openSidebarTab('left', 'markdown', { file: 'C.md' }, 'c');
    await s.moveSidebarToCenter('sidebar:c', 'main');
    expect(get().tabs.map(t => t.path)).toEqual(['C.md', 'B.md']);
    expect(get().rightTabs).toHaveLength(0);
  });

  it('parks the whole split including its main launcher, then consumes only the standalone launcher', async () => {
    const get = workspace.useStore.getState, s = get();
    await s.openHomepage();
    const main = get().panes.main.path!;
    await s.openToSide('B.md', 'down');
    await s.showTab('A.md');
    expect(get().tabs.map(t => t.path)).toEqual([main, 'B.md', 'A.md']);
    await s.openHomepage('main');
    await s.showTab('B.md');
    expect(get().panes).toMatchObject({ main: { path: main }, split: { path: 'B.md' } });
    expect(get().tabs.map(t => t.path)).toEqual([main, 'B.md', 'A.md']);
  });

  it('keeps a launcher after failed preparation and consumes it when opening the opposite document as a second view', async () => {
    const get = workspace.useStore.getState, s = get();
    await s.openFile('A.md');
    await s.openHomepage('split');
    const home = get().panes.split.path;
    host.read.mockRejectedValueOnce(new Error('unavailable'));
    await s.openToSide('B.md');
    expect(get().panes.split.path).toBe(home);
    await s.openToSide('A.md');
    expect(get().tabs.map(t => t.path)).toEqual(['A.md', 'A.md']);
    expect(get().panes.main.tabId).not.toBe(get().panes.split.tabId);
  });

  it('uses the explicit group when closing a chat and does not read unrelated tabs', async () => {
    const { newAgentPage } = await import('@shale/markdown-core');
    const get = workspace.useStore.getState, s = get();
    await s.openFile('neighbor.md');
    await s.openFile('other.pdf');
    host.read.mockImplementation(async () => ({ content: newAgentPage(), revision: 'base', vault: 'fixture' }));
    await s.openToSide('chat.md');
    await s.navigate('background.md', { disposition: 'background' });
    expect(documents.get('background.md')).toBeUndefined();
    s.setTabGroup(['chat.md', 'neighbor.md'], 'blue');
    await s.closeTab('chat.md');
    expect(get().panes).toMatchObject({ main: { path: 'other.pdf' }, split: { path: 'neighbor.md' } });
    expect(documents.get('background.md')).toBeUndefined();
    expect(get().tabs.map(t => t.path)).toEqual(['neighbor.md', 'other.pdf', 'background.md']);
  });

  it('keeps parked chats and the opposite pane reserved, and uses group order for ordinary files', async () => {
    const { newAgentPage } = await import('@shale/markdown-core');
    const get = workspace.useStore.getState, s = get();
    host.read.mockImplementation(async () => ({ content: newAgentPage(), revision: 'base', vault: 'fixture' }));
    await s.openFile('parked.md');
    await s.openToSide('parked-side.md');
    await s.showTab('chat.md');
    await s.openToSide('opposite.md');
    await s.navigate('group.pdf', { disposition: 'background' });
    const group = get().tabs.at(-1)!.id!;
    s.setTabGroup(['chat.md', 'parked.md', 'opposite.md', group], 'red');
    await s.closePane('main');
    expect(get().panes.main.tabId).toBe(group);
    await s.navigate('other.md', { disposition: 'background' });
    await documents.open('other.md');
    await s.navigate('next.pdf', { disposition: 'background' });
    const next = get().tabs.at(-1)!.id!;
    s.setTabGroup([next], 'red');
    await s.closePane('main');
    expect(get().panes).toMatchObject({ main: { tabId: next }, split: { path: 'opposite.md' } });
    expect(get().parkedSplits).toMatchObject([{ main: 'parked.md', side: 'parked-side.md' }]);
  });

  it('replaces the active tab and keeps a background open separate', async () => {
    const s = workspace.useStore.getState();
    await s.openHomepage();
    await s.openFile('A.md', true, 'main', {replaceCurrent:true});
    await s.navigate('B.md',{disposition:'background'});
    expect(workspace.useStore.getState().panes.main.path).toBe('A.md');
    await s.openFile('C.md', true, 'main', {replaceCurrent:true});
    expect(workspace.useStore.getState().tabs.map(t=>t.path)).toEqual(['C.md','B.md']);
  });

  it('displays the next single page and cycles from that page without changing join order', async () => {
    const s = workspace.useStore.getState();
    for (const path of ['A.md', 'B.md', 'C.md']) await s.openFile(path);
    s.setTabGroup(['C.md', 'A.md', 'B.md'], 'blue');
    await s.showTab('A.md');
    for (const [direction, path] of [[1,'B.md'],[1,'C.md'],[1,'A.md'],[-1,'C.md'],[-1,'B.md'],[-1,'A.md']] as const) {
      await s.swapGroupedTab(direction);
      expect(workspace.useStore.getState()).toMatchObject({ panes: { main: { path, tabId: path }, split: { path: null } } });
    }
    expect(workspace.useStore.getState().tabs.map(tab => tab.path)).toEqual(['A.md','B.md','C.md']);
  });

  it('replaces the focused pane when the next member is in the other split pane, then keeps cycling in the same pane', async () => {
    const s = workspace.useStore.getState();
    for (const path of ['A.md', 'B.md', 'C.md']) await s.openFile(path);
    s.setTabGroup(['A.md', 'B.md', 'C.md'], 'blue');
    await s.showTab('A.md'); await s.openToSide('B.md');
    host.navigation = 'split';
    await s.swapGroupedTab(-1);
    expect(workspace.useStore.getState()).toMatchObject({ panes: { main: { path: 'B.md' }, split: { path: 'A.md' } } });
    expect(host.navigation).toBe('split');
    await s.swapGroupedTab(-1);
    expect(workspace.useStore.getState()).toMatchObject({ panes: { main: { path: 'B.md' }, split: { path: 'C.md' } } });
    expect(host.navigation).toBe('split');
  });

  it('uses fixed join order and wraps both ways while replacing only the targeted split member', async () => {
    const s = workspace.useStore.getState();
    for (const path of ['A.md', 'B.md', 'C.md', 'D.md']) await s.openFile(path);
    s.setTabGroup(['C.md', 'A.md', 'D.md'], 'blue');
    await s.showTab('A.md'); await s.openToSide('B.md');
    await s.showTab('A.md');
    s.arrangeTabs(['D.md'], ['A.md'], 'before');
    await s.swapGroupedTab(1);
    expect(workspace.useStore.getState()).toMatchObject({ panes: { main: { path: 'D.md' }, split: { path: 'B.md' } } });
    await s.swapGroupedTab(1);
    expect(workspace.useStore.getState().panes.main.path).toBe('C.md');
    await s.swapGroupedTab(-1);
    expect(workspace.useStore.getState().panes.main.path).toBe('D.md');
    expect(groupMembers(workspace.useStore.getState().tabs, 'blue').map(tab => tab.path)).toEqual(['C.md', 'A.md', 'D.md']);
  });

  it('keeps the largest paper per board across views and workspace reloads', async () => {
    await workspace.useStore.getState().loadUiState();
    const { rememberBoardPaper, loadUiState } = workspace.useStore.getState();
    rememberBoardPaper('A.md', { width: 1860, height: 1782 });
    rememberBoardPaper('A.md', { width: 1260, height: 2382 });
    rememberBoardPaper('B.md', { width: 1260, height: 1782 });
    await workspace.flushWorkspaceState();
    const saved = host.putUiState.mock.calls.at(-1)?.[0];
    expect(saved.boardPapers).toEqual({ 'A.md': { width: 1860, height: 2382 } });
    host.getUiState.mockResolvedValue(saved);
    workspace.useStore.setState({ boardPapers: {} });
    await loadUiState();
    expect(workspace.useStore.getState().boardPapers).toEqual(saved.boardPapers);
    expect(host.write).not.toHaveBeenCalled();
  });

  it('restores PDF dark properties and persists subsequent changes through the shared workspace state', async () => {
    host.getUiState.mockResolvedValue({ pdfDarkOverrides: { 'paper.pdf': true, broken: 42 } });
    await workspace.useStore.getState().loadUiState();
    expect(workspace.useStore.getState().pdfDarkOverrides).toEqual({ 'paper.pdf': true });
    workspace.useStore.getState().setPdfDark('other.pdf', true);
    workspace.useStore.getState().setPdfDark('paper.pdf', false);
    await workspace.flushWorkspaceState();
    expect(host.putUiState.mock.calls.at(-1)?.[0].pdfDarkOverrides).toEqual({ 'paper.pdf': false, 'other.pdf': true });
  });

  it('retries an unchanged desired snapshot after failure instead of acknowledging the attempt', async () => {
    await workspace.useStore.getState().loadUiState();
    host.putUiState.mockRejectedValueOnce(new Error('HTTP 500'));
    workspace.useStore.getState().toggleBookmark('A.md');
    await expect(workspace.flushWorkspaceState()).rejects.toThrow('HTTP 500');
    expect(workspace.workspaceHasUnsavedChanges()).toBe(true);
    expect(workspace.useStore.getState().toast).toContain('保存失败');
    await vi.advanceTimersByTimeAsync(1000);
    expect(host.putUiState).toHaveBeenCalledTimes(2);
    expect(host.putUiState.mock.calls[1][0]).toEqual(host.putUiState.mock.calls[0][0]);
    expect(workspace.workspaceHasUnsavedChanges()).toBe(false);
  });

  it('keeps at most one PUT active and follows its acknowledgement with the latest layout', async () => {
    await workspace.useStore.getState().loadUiState();
    const gate = deferred<{ ok: true }>();
    host.putUiState.mockReturnValueOnce(gate.promise);
    workspace.useStore.getState().toggleBookmark('A.md');
    const saving = workspace.flushWorkspaceState();
    workspace.useStore.getState().toggleBookmark('B.md');
    expect(host.putUiState).toHaveBeenCalledTimes(1);
    expect(workspace.workspaceHasUnsavedChanges()).toBe(true);
    gate.resolve({ ok: true });
    await saving;
    expect(host.putUiState).toHaveBeenCalledTimes(2);
    expect(host.putUiState.mock.calls[1][0].bookmarks).toEqual(['A.md', 'B.md']);
    expect(workspace.workspaceHasUnsavedChanges()).toBe(false);
  });

  it('bounds automatic retries and allows an explicit same-state retry after exhaustion', async () => {
    await workspace.useStore.getState().loadUiState();
    host.putUiState.mockRejectedValue(new Error('offline'));
    workspace.useStore.getState().toggleBookmark('A.md');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(host.putUiState).toHaveBeenCalledTimes(4);
    expect(workspace.workspaceHasUnsavedChanges()).toBe(true);
    host.putUiState.mockResolvedValue({ ok: true });
    await workspace.flushWorkspaceState();
    expect(workspace.workspaceHasUnsavedChanges()).toBe(false);
  });

  it('does not PUT defaults after an initial GET failure', async () => {
    host.getUiState.mockRejectedValue(new Error('corrupt state'));
    await expect(workspace.useStore.getState().loadUiState()).rejects.toThrow('corrupt state');
    workspace.useStore.getState().toggleBookmark('unsaved.md');
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(workspace.flushWorkspaceState()).rejects.toThrow('尚未成功读取');
    expect(host.putUiState).not.toHaveBeenCalled();
    expect(workspace.useStore.getState().bookmarks).toEqual(['unsaved.md']);
  });

  it('does not overwrite a locally pending layout with another client broadcast', async () => {
    await workspace.useStore.getState().loadUiState();
    workspace.useStore.getState().toggleBookmark('local.md');
    await workspace.useStore.getState().applyRemoteState({ bookmarks: ['remote.md'] }, 'another-client');
    expect(workspace.useStore.getState().bookmarks).toEqual(['local.md']);
    await workspace.flushWorkspaceState();
    await workspace.useStore.getState().applyRemoteState({ bookmarks: ['accepted.md'] }, 'another-client');
    expect(workspace.useStore.getState().bookmarks).toEqual(['accepted.md']);
    expect(workspace.workspaceHasUnsavedChanges()).toBe(false);
  });

  it('ignores an older initial GET completing after a newer restore', async () => {
    const older = deferred<Record<string, unknown>>();
    const newer = deferred<Record<string, unknown>>();
    host.getUiState.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const oldLoad = workspace.useStore.getState().loadUiState();
    const newLoad = workspace.useStore.getState().loadUiState();
    newer.resolve({ bookmarks: ['new.md'] });
    await newLoad;
    workspace.useStore.getState().toggleBookmark('local.md');
    older.resolve({ bookmarks: ['old.md'] });
    await oldLoad;
    expect(workspace.useStore.getState().bookmarks).toEqual(['new.md', 'local.md']);
    await workspace.flushWorkspaceState();
    expect(host.putUiState.mock.calls[0][0].bookmarks).toEqual(['new.md', 'local.md']);
  });

  it('keeps the newest remote snapshot when document saves delay earlier broadcasts', async () => {
    await workspace.useStore.getState().loadUiState();
    const session = await documents.open('active.md');
    await workspace.useStore.getState().openFile('active.md');
    await workspace.flushWorkspaceState();
    session.setText('draft');
    const writer = deferred<{ revision: string }>();
    host.write.mockReturnValueOnce(writer.promise);
    const earlier = workspace.useStore.getState().applyRemoteState({ bookmarks: ['earlier.md'] }, 'client-a');
    const later = workspace.useStore.getState().applyRemoteState({ bookmarks: ['later.md'] }, 'client-b');
    writer.resolve({ revision: 'saved' });
    await Promise.all([earlier, later]);
    expect(workspace.useStore.getState().bookmarks).toEqual(['later.md']);
    expect(host.write).toHaveBeenCalledOnce();
  });
});

describe('retained tab activation', () => {
  const path = () => workspace.useStore.getState().panes.main.path;
  const setup = async () => {
    const state = workspace.useStore.getState();
    await state.openFile('A.md'); await state.openFile('B.md');
    return state;
  };

  it('activates warm tabs without reading disk or changing the ordered tab array', async () => {
    const state = await setup(), oldTabs = workspace.useStore.getState().tabs;
    const same = documents.get('A.md');
    host.read.mockClear();
    await state.showTab('A.md');
    expect(path()).toBe('A.md');
    expect(documents.get('A.md')).toBe(same);
    expect(workspace.useStore.getState().tabs).toBe(oldTabs);
    await state.showTab('B.md'); await state.showTab('A.md');
    expect(host.read).not.toHaveBeenCalled();
  });

  it('activates an aged cache before its slow background disk revalidation and coalesces clicks', async () => {
    const state = await setup();
    await vi.advanceTimersByTimeAsync(6000);
    const reading = deferred<{ content: string; revision: string; vault: string }>();
    host.read.mockClear().mockImplementation(p => p === 'A.md' ? reading.promise
      : Promise.resolve({ content: 'original', revision: 'base', vault: 'fixture' }));
    await state.showTab('A.md');
    expect(path()).toBe('A.md');
    expect(documents.get('A.md')?.snapshot.raw).toBe('original');
    await vi.advanceTimersByTimeAsync(1);
    expect(host.read.mock.calls.filter(([p]) => p === 'A.md')).toHaveLength(1);
    await state.showTab('B.md'); await state.showTab('A.md');
    await vi.advanceTimersByTimeAsync(1);
    expect(host.read.mock.calls.filter(([p]) => p === 'A.md')).toHaveLength(1);
    reading.resolve({ content: 'external', revision: 'external', vault: 'fixture' });
    await vi.advanceTimersByTimeAsync(1);
    expect(documents.get('A.md')?.snapshot.raw).toBe('external');
  });

  it('requires the latest durable draft but does not wait on busy formal saves', async () => {
    const state = await setup(), session = documents.get('B.md')!;
    const draft = deferred<{ ok: true }>();
    host.saveDraft.mockReturnValueOnce(draft.promise);
    host.write.mockRejectedValueOnce(Object.assign(new Error('busy'), { code: 'VAULT_BUSY', status: 409 }));
    session.setText('unsaved content');
    const switching = state.showTab('A.md');
    await vi.advanceTimersByTimeAsync(0);
    expect(path()).toBe('B.md');
    expect(host.saveDraft).toHaveBeenCalledWith('B.md', 'unsaved content', 'draft', 'fixture');
    expect(host.write).not.toHaveBeenCalled();
    draft.resolve({ ok: true });
    await switching;
    expect(path()).toBe('A.md');
    expect(session.snapshot.dirty).toBe(true);
    expect(documents.draftStatus('B.md')).toBe('saved');
    await vi.advanceTimersByTimeAsync(900);
    expect(session.snapshot.dirty).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(session.snapshot.dirty).toBe(false);
    expect(host.write).toHaveBeenLastCalledWith('B.md', 'unsaved content', 'base', 'fixture');
  });

  it('keeps the source active on failed recovery and retries if edits change during backup', async () => {
    const state = await setup(), session = documents.get('B.md')!;
    session.setText('first');
    host.saveDraft.mockRejectedValueOnce(new Error('draft disk full'));
    await state.showTab('A.md');
    expect(path()).toBe('B.md');
    expect(session.snapshot.raw).toBe('first');
    const draft = deferred<{ ok: true }>();
    host.saveDraft.mockReturnValueOnce(draft.promise);
    const switching = state.showTab('A.md');
    await vi.advanceTimersByTimeAsync(0);
    session.setText('latest');
    draft.resolve({ ok: true });
    await switching;
    expect(host.saveDraft).toHaveBeenLastCalledWith('B.md', 'latest', 'draft', 'fixture');
    expect(path()).toBe('A.md');
  });

  it('preserves undo back to the old baseline while an older save is still in flight', async () => {
    const state = await setup(), session = documents.get('B.md')!;
    session.setText('older write');
    const write = deferred<{ revision: string }>();
    host.write.mockReturnValueOnce(write.promise);
    const saving = session.save();
    session.undo();
    expect(session.snapshot).toMatchObject({ raw: 'original', dirty: false, saving: true });
    const switching = state.showTab('A.md');
    await vi.advanceTimersByTimeAsync(0);
    expect(path()).toBe('B.md');
    write.resolve({ revision: 'older saved' });
    await saving;
    await switching;
    expect(path()).toBe('A.md');
    expect(host.saveDraft).toHaveBeenLastCalledWith('B.md', 'original', 'draft', 'fixture');
    await vi.advanceTimersByTimeAsync(900);
    expect(host.write).toHaveBeenLastCalledWith('B.md', 'original', 'older saved', 'fixture');
    expect(session.snapshot.dirty).toBe(false);
  });

  it('rate-limits failed background validation instead of hammering a busy backend', async () => {
    const state = await setup();
    await vi.advanceTimersByTimeAsync(6000);
    host.read.mockClear().mockImplementation(path => path === 'A.md' ? Promise.reject(new Error('offline'))
      : Promise.resolve({ content: 'original', revision: 'base', vault: 'fixture' }));
    await state.showTab('A.md'); await vi.advanceTimersByTimeAsync(1);
    expect(path()).toBe('A.md');
    await state.showTab('B.md'); await state.showTab('A.md'); await vi.advanceTimersByTimeAsync(1);
    expect(host.read.mock.calls.filter(([p]) => p === 'A.md')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5000);
    await state.showTab('B.md'); await state.showTab('A.md'); await vi.advanceTimersByTimeAsync(1);
    expect(host.read.mock.calls.filter(([p]) => p === 'A.md')).toHaveLength(2);
  });

  it('never lets a delayed cold target supersede a newer warm activation', async () => {
    const state = await setup();
    workspace.useStore.setState(s => ({ tabs: [...s.tabs, { path: 'cold.md', title: 'cold' }] }));
    const reading = deferred<{ content: string; revision: string; vault: string }>();
    host.read.mockImplementation(p => p === 'cold.md' ? reading.promise
      : Promise.resolve({ content: 'original', revision: 'base', vault: 'fixture' }));
    const slow = state.showTab('cold.md');
    await vi.advanceTimersByTimeAsync(0);
    await state.showTab('A.md');
    reading.resolve({ content: 'cold content', revision: 'base', vault: 'fixture' });
    await slow;
    expect(path()).toBe('A.md');
  });

  it('does not switch to a known deleted clean cached tab', async () => {
    const state = await setup();
    documents.markDeleted('A.md');
    const { ApiError } = await import('./api');
    host.read.mockRejectedValueOnce(new ApiError('missing', 404));
    await state.showTab('A.md');
    expect(path()).toBe('B.md');
    expect(documents.get('A.md')?.snapshot.raw).toBe('original');
  });

  it('does not weaken a destructive replacement or close', async () => {
    const state = await setup(), session = documents.get('B.md')!;
    session.setText('needs real save');
    const write = deferred<{ revision: string }>();
    host.write.mockReturnValueOnce(write.promise);
    const replacing = state.openFile('A.md', true, 'main', { replaceCurrent: true, tabId: 'A.md' });
    await vi.advanceTimersByTimeAsync(0);
    expect(path()).toBe('B.md');
    expect(host.write).toHaveBeenCalledOnce();
    expect(host.saveDraft).not.toHaveBeenCalled();
    write.resolve({ revision: 'saved' });
    await replacing;
    expect(path()).toBe('A.md');
    expect(workspace.useStore.getState().tabs.some(tab => tab.path === 'B.md')).toBe(false);
    const next = documents.get('A.md')!;
    next.setText('close me');
    host.write.mockRejectedValueOnce(new Error('disk full'));
    await state.closeTab('A.md');
    expect(workspace.useStore.getState().tabs.some(tab => tab.path === 'A.md')).toBe(true);
    expect(next.snapshot.dirty).toBe(true);
  });
});

describe('dirty exit save barrier', () => {
  it('awaits real session writers for every dirty document and then the workspace PUT', async () => {
    await workspace.useStore.getState().loadUiState();
    const first = await documents.open('first.md');
    const second = await documents.open('second.md');
    first.setText('first changed');
    second.setText('second changed');
    const write = deferred<{ revision: string }>();
    const layout = deferred<{ ok: true }>();
    host.write.mockReturnValueOnce(write.promise);
    host.putUiState.mockReturnValueOnce(layout.promise);
    workspace.useStore.getState().toggleBookmark('first.md');
    let completed = false;
    const closing = workspace.saveWorkspaceBeforeExit().then(() => { completed = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(completed).toBe(false);
    expect(host.putUiState).not.toHaveBeenCalled();
    write.resolve({ revision: 'first saved' });
    await vi.advanceTimersByTimeAsync(0);
    expect(host.write).toHaveBeenCalledTimes(2);
    expect(completed).toBe(false);
    layout.resolve({ ok: true });
    await closing;
    expect(completed).toBe(true);
    expect(documents.snapshots().every(snapshot => !snapshot.dirty && !snapshot.saving)).toBe(true);
  });

  it('retains a dirty session on writer failure and can succeed on a later close attempt', async () => {
    await workspace.useStore.getState().loadUiState();
    const session = await documents.open('first.md');
    session.setText('changed');
    host.write.mockRejectedValueOnce(new Error('disk full'));
    await expect(workspace.saveWorkspaceBeforeExit()).rejects.toThrow('disk full');
    expect(session.snapshot.dirty).toBe(true);
    await workspace.saveWorkspaceBeforeExit();
    expect(session.snapshot.dirty).toBe(false);
  });

  it('rejects a conflict and preserves the draft without invoking its writer', async () => {
    await workspace.useStore.getState().loadUiState();
    const session = await documents.open('first.md');
    host.read.mockResolvedValue({ content: 'external', revision: 'external revision', vault: 'fixture' });
    session.setText('local');
    session.acceptExternal('external', 'external revision');
    await vi.advanceTimersByTimeAsync(0);
    expect(documents.diskConflict('first.md')).toEqual({ raw: 'external', revision: 'external revision' });
    await expect(workspace.saveWorkspaceBeforeExit()).rejects.toThrow('first.md');
    expect(session.snapshot.raw).toBe('local');
    expect(host.write).not.toHaveBeenCalled();
  });

  it('cancels closing when an already-saved document changes while another writer is pending', async () => {
    await workspace.useStore.getState().loadUiState();
    const first = await documents.open('first.md');
    const second = await documents.open('second.md');
    first.setText('first change');
    second.setText('second change');
    const gate = deferred<{ revision: string }>();
    host.write.mockResolvedValueOnce({ revision: 'first saved' }).mockReturnValueOnce(gate.promise);
    const closing = workspace.saveWorkspaceBeforeExit();
    await vi.advanceTimersByTimeAsync(0);
    first.setText('edited during close');
    gate.resolve({ revision: 'second saved' });
    await expect(closing).rejects.toThrow('未保存');
    expect(first.snapshot.dirty).toBe(true);
  });

  it('retains the window when writes remain pending', async () => {
    await workspace.useStore.getState().loadUiState();
    host.mutations = 1;
    await expect(workspace.saveWorkspaceBeforeExit()).rejects.toThrow('写入请求');
  });

  it('allows a clean stale window to close but retains its unsaved old-Vault drafts', async () => {
    await workspace.useStore.getState().loadUiState();
    const session = await documents.open('first.md');
    workspace.useStore.setState({ vaultSessionStale: true });
    await workspace.saveWorkspaceBeforeExit();
    session.setText('old Vault draft');
    await expect(workspace.saveWorkspaceBeforeExit()).rejects.toThrow('旧会话');
    expect(host.write).not.toHaveBeenCalled();
    expect(session.snapshot.raw).toBe('old Vault draft');
  });
});

describe('pane operation symmetry', () => {
  for (const pane of ['main', 'split'] as const) {
    it(`opens, keeps the previous tab on read errors, and clears a missing restored ${pane} tab`, async () => {
      const state = workspace.useStore.getState();
      await state.openFile('A.md', true, 'main');
      await state.openToSide('B.md');
      host.read.mockRejectedValueOnce(new Error('read failed'));
      await state.openFile('broken.md', true, pane);
      const expected = pane === 'main' ? 'A.md' : 'B.md';
      expect(workspace.useStore.getState().panes[pane].path).toBe(expected);
      expect(workspace.useStore.getState().tabs.some(tab => tab.path === 'broken.md')).toBe(false);
      const { ApiError } = await import('./api');
      host.getUiState.mockResolvedValue({ tabs: [{ path: 'A.md' }, { path: 'B.md' }], activePath: 'A.md', splitPath: 'B.md' });
      host.read.mockImplementation(path => path === expected
        ? Promise.reject(new ApiError('missing', 404))
        : Promise.resolve({ content: 'original', revision: 'base', vault: 'fixture' }));
      await state.loadUiState();
      const after = workspace.useStore.getState(), survivor = pane === 'main' ? 'B.md' : 'A.md';
      expect(after.tabs.map(tab => tab.path)).toEqual([survivor]);
      expect(after.panes.main.path).toBe(survivor);
      expect(after.panes.split.path).toBeNull();
    });
  }

  it('refuses stale loads in each pane and retains per-tab mode through layout persistence', async () => {
    const state = workspace.useStore.getState();
    await state.loadUiState();
    await state.openFile('A.md', true, 'main');
    await state.openToSide('B.md');
    const pending = deferred<{ content: string; revision: string; vault: string }>(), started = deferred();
    host.read.mockImplementation(path => {
      if (path === 'slow.md') { started.resolve(); return pending.promise; }
      return Promise.resolve({ content: 'original', revision: 'base', vault: 'fixture' });
    });
    const change = state.openFile('slow.md', true, 'split');
    await started.promise;
    await state.openFile('fast.md', true, 'split');
    pending.resolve({ content: 'late', revision: 'base', vault: 'fixture' });
    await change;
    state.setViewMode('reading', 'main');
    state.setViewMode('source', 'split');
    expect(workspace.useStore.getState().panes.split.path).toBe('fast.md');
    await workspace.flushWorkspaceState();
    host.getUiState.mockResolvedValue(host.putUiState.mock.calls.at(-1)![0]);
    await state.loadUiState();
    expect(workspace.viewModeFor(workspace.useStore.getState(), 'main')).toBe('reading');
    expect(workspace.viewModeFor(workspace.useStore.getState(), 'split')).toBe('source');
  });
});

describe('return a sidebar page to the center', () => {
  it('moves one duplicate with its group and view mode, keeping its session and the other pane', async () => {
    const get = workspace.useStore.getState, s = get();
    await s.openFile('A.md');
    const session = documents.get('A.md');
    await s.openSidebarTab('left','markdown',{ file:'B.md' },'neighbor');
    await s.openSidebarTab('left','markdown',{ file:'A.md' },'a');
    s.setViewMode('reading','sidebar:a');
    s.setTabGroup(['sidebar:a'],'green');
    await s.moveSidebarToCenter('sidebar:a','down');
    expect(get().panes.split.tabId).toMatch(/^tab:/);
    expect(get().panes.main.tabId).toBe('A.md');
    expect(get().splitDirection).toBe('down');
    expect(get().leftActiveId).toBe('neighbor');
    expect(get().tabs[1]).toMatchObject({ path:'A.md',groups:{green:0} });
    expect(workspace.viewModeFor(get(),'split')).toBe('reading');
    expect(documents.get('A.md')).toBe(session);
    await s.moveSidebarToCenter('sidebar:neighbor','main');
    expect(get().panes).toMatchObject({main:{path:'B.md'},split:{path:'A.md'}});
    expect(get().rightTabs).toEqual([]);
  });

  it('leaves the sidebar in place when the central file cannot save', async () => {
    const get = workspace.useStore.getState, s = get();
    await s.openFile('A.md');
    await s.openSidebarTab('right','markdown',{file:'B.md'},'b');
    documents.get('A.md')!.setText('changed');
    host.write.mockRejectedValue(new Error('failed'));
    await s.moveSidebarToCenter('sidebar:b','tabs');
    expect(get().panes.main.path).toBe('A.md');
    expect(get().rightActiveId).toBe('b');
    expect(get().tabs).toHaveLength(1);
  });
});

describe('shared page navigation', () => {
  it('persists independent orders without scanning restored documents or moving the strip', async () => {
    const get = workspace.useStore.getState, s = get();
    await s.loadUiState();
    const paths = ['C.md','A.md','B.md'];
    for (const path of paths) await s.openFile(path);
    s.setTabGroup(paths, 'blue');
    s.setTabGroup(['A.md','C.md'], 'green');
    await s.showGroupMember('main', 'C.md');
    expect(get().panes.main.path).toBe('C.md');
    s.reorderGroup('B.md', 'C.md', 'blue');
    await workspace.flushWorkspaceState();
    host.getUiState.mockResolvedValue(host.putUiState.mock.calls.at(-1)![0]);
    await s.loadUiState();
    expect(get().tabs.map(t => t.path)).toEqual(paths);
    expect(groupMembers(get().tabs, 'blue').map(t => t.path)).toEqual(['B.md','C.md','A.md']);
    expect(groupMembers(get().tabs, 'green').map(t => t.path)).toEqual(['A.md','C.md']);
  });

  it('keeps the visible group across navigation, shortcuts and a workspace reload', async () => {
    const get = workspace.useStore.getState, s = get();
    await s.loadUiState();
    for (const path of ['A.md','B.md','C.md']) await s.openFile(path);
    s.setTabGroup(['C.md','A.md'], 'blue');
    s.setTabGroup(['C.md','B.md'], 'red');
    s.selectTabGroup('C.md', 'red');
    await s.swapGroupedTab(1);
    expect(get().panes.main.path).toBe('B.md');
    s.selectTabGroup('C.md', 'blue');
    await s.swapGroupedTab(1);
    expect(get().panes.main.path).toBe('C.md');
    expect(get().tabs.find(t => t.path === 'C.md')?.activeGroup).toBe('red');
    await workspace.flushWorkspaceState();
    host.getUiState.mockResolvedValue(host.putUiState.mock.calls.at(-1)![0]);
    await s.loadUiState();
    expect(get().tabs.find(t => t.path === 'C.md')?.activeGroup).toBe('red');
    s.setTabGroup(['C.md'], 'red', true);
    await s.swapGroupedTab(1);
    expect(get().panes.main.path).toBe('A.md');
  });

  it('adds a homepage to just the selected colour in the same pane, retaining it on launch', async () => {
    const get = workspace.useStore.getState, s = get();
    await s.openFile('A.md');
    await s.openToSide('B.md');
    s.setTabGroup(['B.md'], 'red');
    s.setTabGroup(['B.md'], 'blue');
    await s.addGroupMember('split', 'blue');
    expect(get().panes.split.path).toMatch(/^home:/);
    expect(get().panes.main.path).toBe('A.md');
    await s.openFile('C.md', true, 'split');
    expect(get().tabs.find(t => t.path === 'C.md')?.groups).toEqual({ blue: 1 });
    expect(get().tabs.find(t => t.path === 'B.md')?.groups).toEqual({ red: 0, blue: 0 });
  });

  it('adds a new sidebar slot without replacing its source or crossing strips', async () => {
    const get = workspace.useStore.getState, s = get();
    await s.openSidebarTab('left','markdown',{ file:'A.md' },'a');
    await s.openSidebarTab('right','markdown',{ file:'B.md' },'b');
    s.setTabGroup(['sidebar:a'], 'blue');
    await s.addGroupMember('sidebar:a', 'blue');
    expect(get().rightTabs.find(t => t.id === get().leftActiveId)).toMatchObject({ type:'empty', groups:{ blue:1 } });
    expect(get().rightTabs.find(t => t.id === 'a')?.state.file).toBe('A.md');
    expect(get().rightActiveId).toBe('b');
  });
});

describe('tab reading positions', () => {
  it('persists open tab positions, flushes on save, transfers sidebar tabs and prunes closed tabs', async () => {
    const { registerTabPositionFlusher } = await import('./tabPositions');
    const get = workspace.useStore.getState, s = get();
    await s.loadUiState();
    await s.openFile('A.md');
    await s.openSidebarTab('left', 'markdown', { file: 'B.md' }, 'side-b');
    s.setTabPosition('A.md', { kind: 'text', scrollAnchor: 320, scrollOffset: 14 });
    s.setTabPosition('sidebar:side-b', { kind: 'agent', messageId: 'msg-a-0123456789abcdef0123456789abcdef', charOffset: 88, offset: 6 });
    // Closed tabs are ignored and never added.
    s.setTabPosition('Closed.md', { kind: 'text', scrollAnchor: 10, scrollOffset: 0 });
    expect(get().tabPositions['Closed.md']).toBeUndefined();

    // Flushing captures live position right before saving uistate.
    const stop = registerTabPositionFlusher(() => {
      s.setTabPosition('A.md', { kind: 'text', scrollAnchor: 640, scrollOffset: 8 });
    });
    await workspace.flushWorkspaceState();
    stop();
    const persisted = host.putUiState.mock.calls.at(-1)![0] as Record<string, unknown>;
    expect(persisted.tabPositions).toEqual({
      'A.md': { kind: 'text', scrollAnchor: 640, scrollOffset: 8 },
      'sidebar:side-b': { kind: 'agent', messageId: 'msg-a-0123456789abcdef0123456789abcdef', charOffset: 88, offset: 6 },
    });

    // Reloading restores open tab positions.
    host.getUiState.mockResolvedValue(persisted);
    await s.loadUiState();
    expect(get().tabPositions).toEqual(persisted.tabPositions);

    // Moving a sidebar tab to center transfers its saved position.
    await s.moveSidebarToCenter('sidebar:side-b', 'right');
    const movedKey = get().panes.split.tabId!;
    expect(get().tabPositions['sidebar:side-b']).toBeUndefined();
    expect(get().tabPositions[movedKey]).toEqual({
      kind: 'agent',
      messageId: 'msg-a-0123456789abcdef0123456789abcdef',
      charOffset: 88,
      offset: 6,
    });

    // Closing a tab prunes its position.
    await s.closeTab(movedKey);
    expect(get().tabPositions[movedKey]).toBeUndefined();
    expect(get().tabPositions['A.md']).toEqual({ kind: 'text', scrollAnchor: 640, scrollOffset: 8 });
  });

  it('keeps split view when deleting a note, switching to the next group member or a homepage buffer just like closing', async () => {
    const get = workspace.useStore.getState, s = get();
    for (const path of ['A.md', 'B.md', 'C.md']) await s.openFile(path);
    s.setTabGroup(['A.md', 'B.md', 'C.md'], 'blue');
    await s.showTab('A.md');
    await s.openToSide('B.md');

    // Deleting the main split note switches main to group member C.md while keeping split on B.md.
    await s.removePath('A.md');
    expect(get().panes).toMatchObject({ main: { path: 'C.md' }, split: { path: 'B.md' } });
    expect(get().tabs.map(t => t.path)).toEqual(['B.md', 'C.md']);

    // Deleting the split note when no unreserved group member remains replaces it with a homepage buffer.
    await s.removePath('B.md');
    expect(get().panes.main.path).toBe('C.md');
    expect(get().panes.split.path).toMatch(/^home:/);
    expect(get().tabs.map(t => t.path)).toContain('C.md');
    expect(get().tabs.map(t => t.path)).toContain(get().panes.split.path);
  });

  it('uses the explicit group when deleting an Agent Page in split view', async () => {
    const { newAgentPage } = await import('@shale/markdown-core');
    const get = workspace.useStore.getState, s = get();
    await s.openFile('neighbor.md');
    await s.openFile('other.pdf');
    host.read.mockImplementation(async (path: string) => ({
      content: path === 'chat.md' || path === 'background.md' ? newAgentPage() : 'plain note',
      revision: 'base',
      vault: 'fixture',
    }));
    await s.openToSide('chat.md');
    await s.navigate('background.md', { disposition: 'background' });
    s.setTabGroup(['chat.md', 'neighbor.md'], 'blue');

    await s.removePath('chat.md');
    expect(get().panes).toMatchObject({ main: { path: 'other.pdf' }, split: { path: 'neighbor.md' } });
    expect(documents.get('background.md')).toBeUndefined();
    expect(get().tabs.map(t => t.path)).toEqual(['neighbor.md', 'other.pdf', 'background.md']);
  });

  it('opens a new homepage tab without blocking on a busy formal save of the retained note', async () => {
    const get = workspace.useStore.getState, s = get();
    await s.openFile('A.md');
    const session = documents.get('A.md')!;
    const write = deferred<{ revision: string }>();
    host.write.mockReturnValueOnce(write.promise);
    session.setText('streaming chunk 1');
    const saving = session.save();
    session.setText('streaming chunk 2');

    await s.openHomepage();
    expect(get().panes.main.path).toMatch(/^home:/);
    expect(get().tabs.some(tab => tab.path === 'A.md')).toBe(true);
    expect(host.saveDraft).toHaveBeenCalledWith('A.md', 'streaming chunk 2', 'draft', 'fixture');

    write.resolve({ revision: 'r1' });
    await saving;
  });

  it('does not overwrite remembered floating bounds when expanding without remember', async () => {
    const get = workspace.useStore.getState, s = get();
    const id = await s.openFloatingWindow('A.md', { bounds: { x: 120, y: 80, width: 420, height: 500 } });
    expect(id).toBeTruthy();
    expect(get().rememberedFloatBounds['A.md']).toMatchObject({ width: 420, height: 500 });
    s.updateFloatingWindowBounds(id!, { x: 24, y: 56, width: 820, height: 700 }, { remember: false });
    expect(get().floatingWindows[0]).toMatchObject({ width: 820, height: 700 });
    expect(get().rememberedFloatBounds['A.md']).toMatchObject({ width: 420, height: 500 });
  });
});
