import { memo, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useStore, viewKey } from '../lib/store';
import { tabStrip, tabStripFor } from '../lib/workspaceTabs';
import { groupMembers, tabColors, visibleGroup, type TabGroupColor } from '../lib/tabGroups';
import { isFloatModifier } from '../lib/floatingWindows';
import { formatUserError } from '../lib/userError';
import Icon from './Icon';
import '../styles/page-tab-nav.css';

function groupFor(state: Parameters<typeof tabStrip>[0], key: string) {
  const entries = tabStrip(state, tabStripFor(state, key));
  const current = entries.find(entry => entry.key === key);
  if (!current) return;
  const byTab = new Map(entries.map(entry => [entry.tab, entry]));
  const tabs = [...byTab.keys()];
  const colors = tabColors(current.tab);
  const color = visibleGroup(current.tab);
  const next = colors.length > 1 ? colors[(colors.indexOf(color) + 1) % colors.length] : undefined;
  const members = color ? groupMembers(tabs, color.id) : tabs.filter(tab => !tab.groups);
  const names = members.map(tab => tab.title.replace(/\.(md|markdown|board)$/i, ''));
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  const items = members.map((tab, i) => {
    const entry = byTab.get(tab)!;
    const name = names[i];
    const label = counts.get(name) === 1 ? name : (entry.path && !entry.path.includes('://') ? entry.path : name) + ' · ' + (i + 1);
    return { key: entry.key, label };
  });
  return { color, items, next };
}

export default memo(function PageTabNav({ viewId, agent = false }: { viewId: string; agent?: boolean }) {
  const tabs = useStore(s => s.tabs), rightTabs = useStore(s => s.rightTabs);
  const key = useStore(s => viewKey(s, viewId));
  const group = useMemo(() => key ? groupFor({ tabs, rightTabs }, key) : undefined, [tabs, rightTabs, key]);
  const rail = useRef<HTMLElement>(null);
  const start = useRef<{ pointer: number; y: number; moved: boolean }>();
  const suppressClick = useRef(false);
  const [drag, setDrag] = useState<{ color: TabGroupColor; from: number; to: number }>();
  const [creating, setCreating] = useState(false);
  useLayoutEffect(() => {
    const list = rail.current, item = list?.querySelector<HTMLElement>('[aria-current=true]');
    if (!list || !item) return;
    if (item.offsetTop < list.scrollTop || item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = item.offsetTop - (list.clientHeight - item.offsetHeight) / 2;
  }, [key, group]);

  const create = async (floating: boolean, color?: TabGroupColor) => {
    setCreating(true);
    const store = useStore.getState();
    try { await store.addGroupMember(viewId, color, floating); }
    catch (error) { store.notify(formatUserError(error)); }
    finally { setCreating(false); }
  };
  const reset = () => { start.current = undefined; setDrag(undefined); };
  const targetAt = (button: HTMLElement, y: number, count: number) => {
    const list = rail.current!, box = list.getBoundingClientRect();
    if (y < box.top + 8) list.scrollTop -= 8;
    if (y > box.bottom - 8) list.scrollTop += 8;
    const top = button.parentElement!.getBoundingClientRect().top;
    return Math.max(0, Math.min(count - 1, Math.floor((y - top) / button.offsetHeight)));
  };
  if (!key || !group) return null;
  const { color, items, next } = group;
  const moving = color && drag?.color === color.id ? drag : undefined;
  return <nav className={agent ? 'page-tab-nav agent-tab-nav' : 'page-tab-nav'} aria-label="分组标签页" ref={rail} data-dragging={!!drag}>
    {next && <button type="button" className="page-tab-switch" aria-label="切换分组"
      onClick={() => useStore.getState().selectTabGroup(key, next.id)}>
      <span>切换分组</span><Icon name="arrow-left-right" size={18} />
    </button>}
    <div key={color?.id} role="group" aria-label={color?.label ?? '未分组'} data-group={color?.id ?? 'ungrouped'}
      style={{ '--dot-color': color?.color } as CSSProperties}>
      {items.map((item, index) => <button type="button" key={item.key} aria-current={item.key === key} aria-label={item.label}
        data-moving={moving?.from === index} data-insert={moving?.to === index && moving.from !== index
          ? moving.from < index ? 'after' : 'before' : undefined}
        onPointerDown={e => {
          suppressClick.current = false;
          if (!color || e.button || e.pointerType === 'touch' || start.current) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = { pointer: e.pointerId, y: e.clientY, moved: false };
        }}
        onPointerMove={e => {
          const origin = start.current;
          if (!color || !origin || e.pointerId !== origin.pointer || (!origin.moved && Math.abs(e.clientY - origin.y) < 5)) return;
          origin.moved = true;
          const to = targetAt(e.currentTarget, e.clientY, items.length);
          setDrag(previous => previous?.to === to ? previous : { color: color.id, from: index, to });
        }}
        onPointerUp={e => {
          if (!color || start.current?.pointer !== e.pointerId || !start.current.moved) return;
          suppressClick.current = true;
          const target = items[targetAt(e.currentTarget, e.clientY, items.length)];
          useStore.getState().reorderGroup(item.key, target.key, color.id);
        }}
        onLostPointerCapture={reset} onPointerCancel={reset}
        onClick={e => {
          if (!e.detail || !suppressClick.current) void useStore.getState().showGroupMember(viewId, item.key, color?.id);
          suppressClick.current = false;
        }}>
        <span>{item.label}</span>
      </button>)}
      <button type="button" className="agent-tab-new" aria-label="新建" disabled={creating}
        onClick={event => void create(isFloatModifier(event), color?.id)}>
        <span>新建</span><Icon name="plus" size={18} />
      </button>
    </div>
  </nav>;
});
