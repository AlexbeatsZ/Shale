import { host } from '../host';
import { getActiveEditor } from '../activeEditor';
import { useStore } from '../store';
import { currentWorkspaceTarget, workspaceSource } from '../workspaceTarget';
import { paneIds } from '../workspacePane';
import { ensureWriting, writingSettings, writingCMSettings, updateWriting } from './config';
import { getContextPlugin } from './latex/editor_context/context';
import { writingOperation } from './editing';
import { joinMathToPreviousLine, mathModeChange } from '../mathMode';
import { sourceOf } from '../syntaxModel';
import { mathRegions } from '@shale/markdown-core';

async function formatCurrent() {
  const { editor, path } = currentWorkspaceTarget();
  if (!path || editor?.state.readOnly) return;
  await ensureWriting();
  const { formatPath, runAfterCommands } = await import('./format');
  await formatPath(path, true);
  await runAfterCommands();
}
async function formatBatch(folder: boolean) {
  const parent = folder ? currentWorkspaceTarget().folder : '';
  if (parent === null) return;
  await ensureWriting();
  const s = useStore.getState();
  const { formatPath, ignoresFormatting } = await import('./format');
  let count = 0;
  const errors: string[] = [];
  for (const path of s.filePaths) {
    if ((parent && !path.startsWith(parent + '/')) || ignoresFormatting(path)) continue;
    try {
      if (await formatPath(path, true)) count++;
    } catch (error) {
      errors.push(`${path}: ${String(error)}`);
    }
  }
  s.notify(
    `格式化完成：${count} 个文件发生变化${errors.length ? '；' + errors.join('\n') : ''}`,
    errors.length ? 0 : 5000,
  );
}
function equation(box: boolean) {
  const view = getActiveEditor();
  if (!view || view.state.readOnly) return;
  const bounds = getContextPlugin(view).getBounds();
  if (!bounds) return;
  let from = bounds.inner_start,
    to = bounds.inner_end;
  if ('overlay' in bounds) {
    const segments = bounds.overlay.filter((s) => view.state.sliceDoc(s.from, s.to).trim());
    if (segments.length) {
      from = segments[0].from;
      to = segments.at(-1)!.to;
    }
  }
  if (view.state.sliceDoc(from, from + 1) === '\n') from++;
  if (view.state.sliceDoc(to - 1, to) === '\n') to--;
  if (box)
    view.dispatch({
      changes:
        from === to
          ? { from, insert: '\\boxed{}' }
          : [
              { from, insert: '\\boxed{' },
              { from: to, insert: '}' },
            ],
      selection: { anchor: Math.max(from, Math.min(to, view.state.selection.main.head)) + 7 },
      userEvent: 'input',
    });
  else view.dispatch({ selection: { anchor: from, head: to } });
  view.focus();
}
async function inputFeatures(value?: boolean) {
  await ensureWriting();
  const c = writingCMSettings();
  const next =
    value ??
    ![c.snippetsEnabled, c.autofractionEnabled, c.taboutEnabled, c.autoEnlargeBrackets].some(Boolean);
  await updateWriting({
    latex: {
      snippetsEnabled: next,
      autofractionEnabled: next,
      taboutEnabled: next,
      autoEnlargeBrackets: next,
    },
  });
}
export const writingCommands = [
  { id: 'math:reload-config', title: '重新加载数学宏包与导言区', run: async () => {
    const { refreshWriting } = await import('./config');
    await refreshWriting();
    useStore.getState().notify('数学配置已重新加载');
  } },
  { id: 'format', title: '格式化当前文档', run: formatCurrent },
  { id: 'format-folder', title: '格式化当前文件夹', run: () => formatBatch(true) },
  { id: 'format-vault', title: '格式化整个 Vault', run: () => formatBatch(false) },
  {
    id: 'format-ignore-file',
    title: '格式化：忽略当前文件',
    run: async () => {
      const { path } = currentWorkspaceTarget();
      if (!path) return;
      await ensureWriting();
      const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      await updateWriting({
        linter: {
          filesToIgnore: [
            ...(writingSettings().linter.filesToIgnore ?? []),
            { match: '^' + escaped + '$', flags: '' },
          ],
        },
      });
    },
  },
  {
    id: 'format-ignore-folder',
    title: '格式化：忽略当前文件夹',
    run: async () => {
      const { folder: path } = currentWorkspaceTarget();
      if (!path) return;
      await ensureWriting();
      await updateWriting({
        linter: {
          foldersToIgnore: [...new Set([...(writingSettings().linter.foldersToIgnore ?? []), path])],
        },
      });
    },
  },
  {
    id: 'paste-plain',
    title: '粘贴为纯文本并整理',
    run: async () => {
      const { editor: view, path } = currentWorkspaceTarget();
      if (!view || !path || view.state.readOnly) return;
      const state = view.state;
      const [text, { formatPaste }] = await Promise.all([host.readClipboardText(), import('./format')]);
      if (view.state !== state || currentWorkspaceTarget().editor !== view) throw new Error('粘贴前选区已变化');
      const s = state.selection.main;
      const result = formatPaste(
        text,
        path,
        state.doc.lineAt(s.from).text,
        state.sliceDoc(s.from, s.to),
      );
      view.dispatch({
        ...state.replaceSelection(result),
        annotations: writingOperation.of('paste'),
        userEvent: 'input.paste',
      });
    },
  },
  { id: 'formula-select', title: '选择当前公式', run: () => equation(false) },
  { id: 'formula-toggle-display', title: '切换光标所在公式的行内／独立行形式', run: () => {
    const view = getActiveEditor();
    if (!view || view.state.readOnly) return;
    const source = sourceOf(view.state), head = source.from + view.state.selection.main.head;
    const formula = mathRegions(source.model).find(region => region.from <= head && head <= region.to);
    if (!formula) return;
    try {
      const change = mathModeChange(source.model, formula.from);
      if (change.from < source.from || change.to > source.from + view.state.doc.length) return;
      view.dispatch({ changes: { ...change, from: change.from - source.from, to: change.to - source.from }, userEvent: 'input.math-mode' });
    } catch (error) { useStore.getState().notify(String(error)); }
  } },
  { id: 'formula-join-previous-line', title: '删除公式前换行并接到前文', run: () => {
    const view = getActiveEditor();
    if (!view || view.state.readOnly) return;
    const source = sourceOf(view.state), head = source.from + view.state.selection.main.head;
    const formula = mathRegions(source.model).find(region => region.from <= head && head <= region.to);
    if (!formula) return;
    try {
      const change = joinMathToPreviousLine(source.model, formula.from);
      view.dispatch({ changes: { ...change, from: change.from - source.from, to: change.to - source.from }, userEvent: 'input.math-join' });
    } catch (error) { useStore.getState().notify(String(error)); }
  } },
  { id: 'formula-box', title: '为当前公式加方框', run: () => equation(true) },
  { id: 'formula-input-enable', title: '开启公式输入辅助', run: () => inputFeatures(true) },
  { id: 'formula-input-disable', title: '关闭公式输入辅助', run: () => inputFeatures(false) },
  { id: 'formula-input-toggle', title: '切换公式输入辅助', run: () => inputFeatures() },
  {
    id: 'formula-conceal',
    title: '切换公式 Unicode 显示',
    run: async () => {
      await ensureWriting();
      await updateWriting({ latex: { concealEnabled: !writingCMSettings().concealEnabled } });
    },
  },
];

export function bindWritingNavigation() {
  let queue: Promise<unknown> = Promise.resolve();
  return useStore.subscribe((next, previous) => {
    if (!writingSettings().linter.lintOnFileChange) return;
    const leaving = new Set<string>();
    for (const id of paneIds) {
      const path = previous.panes[id].path;
      if (path === next.panes[id].path || paneIds.some(other => next.panes[other].path === path)) continue;
      const source = workspaceSource(path, id);
      if (source) leaving.add(source);
    }
    for (const [active, nextActive] of [[previous.leftActiveId, next.leftActiveId], [previous.rightActiveId, next.rightActiveId]]) {
      const path = previous.rightTabs.find(tab => tab.id === active)?.state.file ?? null;
      const nextPath = next.rightTabs.find(tab => tab.id === nextActive)?.state.file ?? null;
      if (path === nextPath || !active) continue;
      const source = workspaceSource(path, 'sidebar:' + active);
      if (source) leaving.add(source);
    }
    if (!leaving.size) return;
    queue = queue.then(async () => {
      const { formatPath, ignoresFormatting } = await import('./format');
      for (const path of leaving) {
        if (ignoresFormatting(path)) continue;
        try { await formatPath(path, true); }
        catch (error) { useStore.getState().notify(String(error)); }
      }
    }).catch(error => useStore.getState().notify(String(error)));
  });
}
