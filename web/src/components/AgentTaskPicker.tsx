import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { parentFolder, taskName } from '@shale/markdown-core';
import { availableTasks, normalizeTaskName } from '../lib/agentTasks';
import { useStore } from '../lib/store';
import { api } from '../lib/api';
import { promptInput } from '../lib/shale/ui';
import type { AgentSkillsHandle } from './AgentSkills';
import Icon from './Icon';
import LoadingIndicator from './LoadingIndicator';

export function taskQuery(draft: string) {
  const match = /^\s*\/task(?:[ \t]+([^\r\n]*))?$/i.exec(draft);
  return match ? (match[1] ?? '').trim() : undefined;
}

export const AgentTaskPicker = forwardRef<AgentSkillsHandle, {
  page: string; joined: string[]; query: string; join(path: string): Promise<void>; close(): void;
}>(function AgentTaskPicker({ page, joined, query, join, close }, ref) {
  const tree = useStore(s => s.tree);
  const [files, set] = useState<string[]>();
  const [error, fail] = useState('');
  const [busy, lock] = useState(false);
  const [active, select] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const message = (e: unknown) => fail(e instanceof Error ? e.message : String(e));
  useEffect(() => {
    let live = true;
    void availableTasks(tree, page).then(paths => { if (live) set(paths); }).catch(e => { if (live) message(e); });
    return () => { live = false; };
  }, [tree, page]);
  const visible = files?.filter(file => taskName(file)![2].toLowerCase().includes(query.toLowerCase())) ?? [];
  useEffect(() => select(0), [query, page]);
  useEffect(() => { list.current?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' }); }, [active]);
  async function run(action: () => Promise<void>) {
    if (busy) return;
    fail('');
    lock(true);
    try { await action(); } catch (e) { message(e); } finally { lock(false); }
  }
  const choose = (file: string) => {
    if (joined.includes(file)) { close(); return; }
    void run(() => join(file));
  };
  useImperativeHandle(ref, () => ({
    move(delta) { if (visible.length) select(i => (i + delta + visible.length) % visible.length); },
    pick() { if (visible[active]) choose(visible[active]); return true; },
  }));
  const create = () => run(async () => {
    const name = (await promptInput(undefined, '任务名称', query))?.trim();
    if (!name) return;
    if (/[\/\\\r\n]/.test(name)) throw Error('请输入当前目录内的任务名称。');
    const folder = parentFolder(page);
    const root = (await api.getSettings()).vault.agentFolder;
    if (root && !page.startsWith(root + '/')) throw Error('请在学习对话目录中新建任务。');
    const path = normalizeTaskName((folder ? folder + '/' : '') + '_Task/Task ' + name.replace(/\.md$/i, '') + '.md');
    await api.createText(path, '# ' + taskName(path)![2] + '\n');
    await useStore.getState().loadTree();
    await join(path);
  });
  return <div className="agent-skills agent-task-picker" role="region" aria-label="选择任务">
    <div className="agent-skill-header">
      <strong>选择任务</strong>
      <button type="button" className="agent-icon-btn" title="新建任务" disabled={busy} onClick={create}><Icon name="plus" size={16} /></button>
      <button type="button" className="agent-icon-btn" title="关闭任务列表" onClick={close}><Icon name="x" size={16} /></button>
    </div>
    {error && <p className="agent-skill-error" role="alert">{error}</p>}
    {!files && !error && <LoadingIndicator compact label="正在读取任务" />}
    {!!files && !visible.length && <p className="agent-skill-empty">{query ? '没有匹配的任务' : '当前目录和上级目录暂无任务'}</p>}
    <div className="agent-skill-list" ref={list}>
      {visible.map((file, i) => {
        const [, pinned, title] = taskName(file)!;
        const folder = parentFolder(file);
        const destination = folder + '/' + (pinned ? '' : '_') + 'Task ' + title + '.md';
        return <div className="agent-task-choice" key={file} onMouseEnter={() => select(i)} onMouseDown={e => e.preventDefault()}>
          <button type="button" className={'agent-skill-item' + (i === active ? ' is-active' : '')} disabled={busy}
            title={file} onClick={() => choose(file)}>
            <span className="agent-skill-row"><strong>{title}</strong>{joined.includes(file) && <small className="agent-skill-badge">已加入</small>}</span>
            <span className="agent-skill-desc">{parentFolder(folder) || '/'}</span>
          </button>
          <button type="button" className="agent-icon-btn" aria-pressed={!!pinned} disabled={busy}
            title={pinned ? '取消置顶' : '置顶为本目录新对话的默认任务'}
            onClick={() => run(() => useStore.getState().renamePath(file, destination))}><Icon name="agent-pin" size={15} /></button>
        </div>;
      })}
    </div>
  </div>;
});
