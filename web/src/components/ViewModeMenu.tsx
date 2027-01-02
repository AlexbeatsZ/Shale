import { isBoard } from '../lib/board';
import { agentSession } from '../lib/agentTabs';
import { useExistingDocumentValue } from '../lib/useDocumentSession';
import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { useStore, viewKey, viewModeFor, type ViewMode } from '../lib/store';
import Icon from './Icon';
import { MenuList } from './ContextMenu';
import { useActivePage } from '../lib/useActivePage';
import { getActiveEditor, setActiveEditorMode } from '../lib/activeEditor';
import { livePreviewState, livePreviewReadonly } from '../lib/renderState';
import { subscribeNavigationViews } from '../lib/fragmentNavigation';
import { useVirtualReading } from '../lib/virtualReading';
import { documents } from '../lib/documents';
import { usePresence } from '../lib/motion';
const noSubscribe = () => () => {};

const subscribeMode = (listener: () => void) => subscribeNavigationViews(() => listener());
const currentMode = (): ViewMode => {
  const view = getActiveEditor();
  return view ? view.state.field(livePreviewReadonly, false) ? 'reading' : view.state.field(livePreviewState, false) ? 'live' : 'source' : viewModeFor(useStore.getState(), useStore.getState().currentViewId());
};

const modes: { mode: ViewMode; label: string; icon: string }[] = [
  { mode: 'reading', label: '阅读视图', icon: 'book-open' },
  { mode: 'source', label: '源码模式', icon: 'code' },
  { mode: 'live', label: '实时预览', icon: 'pencil' },
];

export default function ViewModeMenu() {
  const { path: activePath, viewId } = useActivePage();
  const reader = useVirtualReading(activePath, viewId);
  const reading = useSyncExternalStore(reader?.subscribe ?? noSubscribe, () => reader?.getSnapshot());
  const normalMode = useSyncExternalStore(subscribeMode, currentMode);
  const fileMode = useStore(state => viewModeFor(state, viewId));
  const board = useExistingDocumentValue(reader ? null : activePath, doc => !!doc && isBoard(doc.snapshot.text));
  const chat = useExistingDocumentValue(reader ? null : activePath, agentSession);
  const sourcePreview = !!activePath && /\.(html?|svg)$/i.test(activePath);
  const explicit = useStore(state => state.viewOptions[viewKey(state, viewId) ?? '']?.mode);
  const viewMode = board || chat ? explicit ?? 'live' : reading?.mode ?? (sourcePreview ? fileMode === 'reading' ? 'reading' : 'source' : normalMode);
  const [open, setOpen] = useState(false);
  const { mounted, exiting } = usePresence(open);
  const host = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const isMarkdown = reading ? !reading.configuration && !!reader?.document.streams.find(stream => stream.title === reading.stream)?.files.some(file => file.kind === 'markdown')
    : !!activePath && /\.(md|markdown|board)$/i.test(activePath);
  const choices = board ? modes.map(item => ({...item, label:
    item.mode === 'reading' ? '阅读模式' : item.mode === 'live' ? '编辑白板' : item.label
  })) : chat ? modes.map(item => item.mode === 'live' ? { ...item, label: '对话视图', icon: 'sparkles' } : item) : modes;
  const current = choices.find((item) => item.mode === viewMode)!;

  useEffect(() => { setOpen(false); }, [activePath]);
  useEffect(() => {
    if (!open) return;
    host.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!host.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', dismiss);
    return () => window.removeEventListener('pointerdown', dismiss);
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      setOpen(false); trigger.current?.focus();
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  if (!isMarkdown && !sourcePreview) return null;
  return (
    <div className="view-mode-control" ref={host} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
    }}>
      <button type="button" className="view-mode-trigger" ref={trigger}
        title={`${current.label} — 切换视图`} aria-label={`${current.label} — 切换视图`}
        aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault(); setOpen(true);
          }
        }}>
        <Icon name={current.icon} size={15} />
      </button>
      {mounted && (
        <div id={menuId} className="view-mode-menu" role="menu" aria-label="切换视图" onKeyDown={onKeyDown}
          data-motion={exiting ? 'exit' : undefined} aria-hidden={exiting || undefined} {...(exiting ? { inert: '' } : {})}>
          <MenuList items={choices.filter(item => !sourcePreview || item.mode !== 'live').map(item => ({ label: item.label, icon: item.icon, checked: item.mode === viewMode,
            onClick: () => {
              if (sourcePreview) void Promise.resolve(documents.get(activePath!)?.save()).then(() => useStore.getState().setViewMode(item.mode))
                .catch(cause => useStore.getState().notify(String(cause)));
              else if (board || reader || chat) useStore.getState().setViewMode(item.mode);
              else setActiveEditorMode(item.mode);
            } }))} onClose={() => { setOpen(false); trigger.current?.focus(); }} />
        </div>
      )}
    </div>
  );
}
