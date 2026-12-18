import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { agentPage } from '@shale/markdown-core';
import { documents } from '../lib/documents';
import { agentTitle } from '../lib/agentTabs';
import { useStore } from '../lib/store';
import { formatUserError } from '../lib/userError';
import Icon from './Icon';
import '../styles/agent-tab-nav.css';

const subscribe = (refresh: () => void) => documents.subscribe(refresh);
function openChats(paths: string[]) {
  return paths.filter(path => {
    const session = documents.get(path);
    return session?.snapshot.text.startsWith('---') && agentPage(session.analysis);
  });
}

export default function AgentTabNav({ path, viewId }: { path: string; viewId: string }) {
  const order = useStore(s => s.markdownTabOrder);
  // Only changes to membership should re-render the navigation during editing.
  const signature = useSyncExternalStore(subscribe, () => openChats(order).join('\0'));
  const paths = signature ? signature.split('\0') : [];
  const rail = useRef<HTMLDivElement>(null);
  const start = useRef<{ pointer: number; y: number; path: string; moved: boolean }>();
  const [drag, setDrag] = useState<{ from: string; to: string }>();
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    // Inactive restored tabs have no mounted view. Share pending document reads
    // and limit them to actual open Markdown tabs, never the entire file tree.
    let stopped = false;
    void (async () => {
      for (const file of order) {
        if (stopped) return;
        if (!documents.get(file)) await documents.open(file).catch(() => undefined);
      }
    })();
    return () => { stopped = true; };
  }, [order]);
  useLayoutEffect(() => {
    const list = rail.current, item = list?.querySelector<HTMLElement>('[aria-current=true]');
    if (!list || !item) return;
    if (item.offsetTop < list.scrollTop || item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = item.offsetTop - (list.clientHeight - item.offsetHeight) / 2;
  }, [path, signature]);

  const reset = () => { start.current = undefined; setDrag(undefined); };
  const switchTo = (file: string) => {
    if (file !== path) void useStore.getState().switchAgentTab(viewId, file);
  };
  const create = async () => {
    setCreating(true);
    const store = useStore.getState();
    const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    try { await store.newNote(folder, viewId, 'agent'); }
    catch (error) { store.notify(formatUserError(error)); }
    finally { setCreating(false); }
  };
  const targetAt = (y: number) => {
    const list = rail.current!;
    const box = list.getBoundingClientRect(), height = list.firstElementChild!.getBoundingClientRect().height;
    if (y < box.top + 8) list.scrollTop -= 8;
    if (y > box.bottom - 8) list.scrollTop += 8;
    return paths[Math.max(0, Math.min(paths.length - 1, Math.floor((y - box.top + list.scrollTop) / height)))];
  };
  const titles = paths.map(agentTitle);
  return <div className="agent-tab-nav" aria-label="已打开的学习对话" role="navigation" ref={rail} data-dragging={!!drag}>
    {paths.map((file, index) => {
      const title = titles[index];
      const label = titles.indexOf(title) === titles.lastIndexOf(title) ? title : file.replace(/\.(md|markdown)$/i, '');
      return <button type="button" key={file} aria-current={file === path} aria-label={label}
        data-moving={drag?.from === file} data-insert={drag?.to === file && drag.from !== file
          ? paths.indexOf(drag.from) < index ? 'after' : 'before' : undefined}
        onPointerDown={e => {
          if (e.button || start.current) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = { pointer: e.pointerId, y: e.clientY, path: file, moved: false };
        }}
        onPointerMove={e => {
          const item = start.current;
          if (!item || e.pointerId !== item.pointer || (!item.moved && Math.abs(e.clientY - item.y) < 5)) return;
          item.moved = true;
          setDrag({ from: item.path, to: targetAt(e.clientY) });
        }}
        onPointerUp={e => {
          const item = start.current;
          if (!item || item.pointer !== e.pointerId) return;
          reset();
          if (item.moved) useStore.getState().moveAgentTab(item.path, targetAt(e.clientY));
          else switchTo(item.path);
        }}
        onLostPointerCapture={reset} onPointerCancel={reset}
        onClick={e => { if (!e.detail) switchTo(file); }}>
        <span>{label}</span>
      </button>;
    })}
    <button type="button" className="agent-tab-new" aria-label="新建对话" disabled={creating}
      onClick={() => void create()}>
      <span>新建对话</span><Icon name="plus" size={18} />
    </button>
  </div>;
}
