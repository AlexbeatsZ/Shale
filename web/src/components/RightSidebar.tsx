import { BacklinksPanel, OutgoingPanel, NoteLinkSection as Section } from './NoteLinks';
import NoteProperties from './NoteProperties';
import SidebarTabPanels from './SidebarTabPanels';
import SidebarTabRail from './SidebarTabRail';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { SidebarPanelState, useSidebarValue, type SidebarMemory } from '../lib/sidebarPanelState';
import { Text } from '@codemirror/state';
import { documents } from '../lib/documents';
import { useStore, viewKey } from '../lib/store';
import { formatUserError } from '../lib/userError';
import OutlineTree, { agentOutline, markdownOutline } from './OutlineTree';
import { navigateTo } from '../lib/fragmentNavigation';
import { useActivePage } from '../lib/useActivePage';
import { agentPage, extractMetadata } from '@shale/markdown-core';
import TagsPanel from './TagsPanel';
import Icon from './Icon';
import { useIndexVersion } from '../lib/indexEvents';
import { useDocumentSession } from '../lib/useDocumentSession';
import { sharedApp } from '../lib/plugins';
import SidebarDock from './SidebarDock';
import MarkdownMinimap from './MarkdownMinimap';
import { usePdfSession } from '../lib/pdf/react';
import PdfOutlinePanel from './PdfOutlinePanel';
import VirtualOutlinePanel from './VirtualOutlinePanel';
import VirtualThumbnailsPanel from './VirtualThumbnailsPanel';
import { useVirtualReading } from '../lib/virtualReading';
import PdfThumbnailsPanel from './PdfThumbnailsPanel';
import McpLauncher from './McpLauncher';
import BoxedEquationsPanel from './BoxedEquationsPanel';
import {
  addCurrentMcpContext,
  mcpContextSnapshot,
  pinMcpContext,
  removeMcpContext,
  reviewSnapshot,
  selectReview,
  subscribeMcpContext,
  subscribeReview,
  type McpContextItem,
  type McpSelection,
} from '../lib/review/client';

const MD_RE = /\.(md|markdown|board)$/i;
const name = (p: string) => p.split('/').pop()?.replace(MD_RE, '') ?? p;

const TABS = [
  { id: 'properties', icon: 'sliders', title: '属性' },
  { id: 'backlinks', icon: 'link', title: '反向链接' },
  { id: 'outgoing', icon: 'arrow-up-right', title: '出链' },
  { id: 'tags', icon: 'hash', title: '标签' },
  { id: 'outline', icon: 'list', title: '大纲' },
  { id: 'minimap', icon: 'image', title: '缩略图' },
  { id: 'variables', icon: 'code', title: '变量表' },
  { id: 'mcp', icon: 'cpu', title: 'MCP' },
] as const;

function OutlinePanel() {
  const { path, viewId } = useActivePage();
  const identity = useStore(state => viewKey(state, viewId));
  const mode = useStore(state => identity ? state.viewOptions[identity]?.mode : undefined);
  const { session, snapshot } = useDocumentSession(path && MD_RE.test(path) ? path : null);
  const nodes = useMemo(() => {
    if (!session) return [];
    const model = session.analysis;
    const { headings } = extractMetadata(model);
    const page = !snapshot.conflict && (!mode || mode === 'live') && agentPage(model);
    if (page && !page.error) return agentOutline(page, headings);
    return markdownOutline(headings, session.id, ({ from, to }) => ({ from, to }));
  }, [session, snapshot.version, snapshot.conflict, mode]);
  if (!nodes.length) return <div className="panel-empty">无标题</div>;
  return <OutlineTree key={identity ?? path} label="文档大纲" heading="大纲" nodes={nodes} onNavigate={range => {
    if (path) void navigateTo(path, { range, viewId });
  }} />;
}

function formatSelectionRange(sel: McpSelection): string {
  if (!sel.from || !sel.to) return '阅读选区';
  return sel.from.line === sel.to.line
    ? `L${sel.from.line}:${sel.from.ch}-${sel.to.ch}`
    : `L${sel.from.line}:${sel.from.ch}-L${sel.to.line}:${sel.to.ch}`;
}

function openMcpItem(item: McpContextItem, selection = item.selections?.[0]): void {
  void (async () => {
    if (!selection?.from || !selection.to) { await useStore.getState().openFile(item.path); return; }
    const session = await documents.open(item.path), text = Text.of(session.snapshot.text.split('\n'));
    const offset = (point: { line: number; ch: number }) => {
      const line = text.line(Math.min(text.lines, point.line));
      return Math.min(line.to, line.from + point.ch);
    };
    await useStore.getState().navigate(item.path, { range: { from: offset(selection.from), to: offset(selection.to) }, text: selection.text });
  })().catch(error => useStore.getState().notify(formatUserError(error)));
}

function McpPanel() {
  const ctx = useSyncExternalStore(subscribeMcpContext, mcpContextSnapshot);
  const review = useSyncExternalStore(subscribeReview, reviewSnapshot);
  const [openContext, setOpenContext] = useSidebarValue('mcp:context', () => true);
  const [openReview, setOpenReview] = useSidebarValue('mcp:review', () => true);

  return (
    <>
      <div className="nav-header">
        <span className="nav-title">MCP</span>
      </div>
      <div className="sidebar-body">
        <Section title="上下文" count={ctx.items.length} open={openContext} onToggle={() => setOpenContext(!openContext)} actions={
          <button
            type="button"
            className="nav-action"
            title="添加选中内容或当前页面"
            aria-label="添加选中内容或当前页面"
            disabled={ctx.busy}
            onClick={() => { setOpenContext(true); void addCurrentMcpContext(); }}
          >
            <Icon name="plus" size={14} />
          </button>
        }>
          {ctx.error && <div className="editor-error" role="alert">{ctx.error}</div>}
          {ctx.items.length === 0 && <div className="panel-empty">暂无待发送上下文</div>}
          {ctx.items.map((item) => (
            <div key={item.id} className="mention-box mcp-context-item" data-context-id={item.id} data-context-kind={item.kind}>
              <div className="mcp-context-head">
                <button type="button" className="mcp-context-link" onClick={() => openMcpItem(item)} title={item.path}>
                  <Icon name={item.kind === 'page' ? 'file-text' : 'quote'} size={14} />
                  <span className="mcp-context-title">{name(item.path)}</span>
                  <span className="mcp-context-meta">
                    {item.kind === 'page' ? '页面路径' : item.selections?.length === 1 ? formatSelectionRange(item.selections[0]) : `${item.selections?.length ?? 0} 处选区`}
                  </span>
                </button>
                <div className="mcp-context-actions">
                  <button
                    type="button"
                    className="nav-action"
                    title={item.pinned ? '取消固定' : '固定保留'}
                    aria-label={item.pinned ? '取消固定' : '固定保留'}
                    aria-pressed={item.pinned}
                    disabled={ctx.busy}
                    onClick={() => void pinMcpContext(item.id, !item.pinned)}
                  >
                    <Icon name="pin" size={14} />
                  </button>
                  <button
                    type="button"
                    className="nav-action"
                    title="移除"
                    aria-label="移除上下文"
                    disabled={ctx.busy}
                    onClick={() => void removeMcpContext(item.id)}
                  >
                    <Icon name="x" size={14} />
                  </button>
                </div>
              </div>
              <div className="mcp-context-path">{item.path}</div>
              {item.kind === 'selection' && item.selections?.map((sel, index) => (
                <div
                  key={index}
                  className="mention-context mcp-context-snippet"
                  role="button"
                  tabIndex={0}
                  onClick={() => openMcpItem(item, sel)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openMcpItem(item, sel); }
                  }}
                >
                  {item.selections!.length > 1 && <span className="mcp-context-range">{formatSelectionRange(sel)}</span>}
                  <span>{sel.text.replace(/\s+/g, ' ').slice(0, 160)}</span>
                </div>
              ))}
            </div>
          ))}
        </Section>
        <Section title="候选修改" count={review.proposals.length} open={openReview} onToggle={() => setOpenReview(!openReview)}>
          {review.error && <div className="editor-error" role="alert">{review.error}</div>}
          {review.proposals.length === 0 && <div className="panel-empty">暂无候选修改</div>}
          {review.proposals.map((p) => (
            <button type="button" key={p.id} className="mention-box mcp-review-item" onClick={() => {
              void selectReview(p.id).catch(error => useStore.getState().notify(formatUserError(error)));
            }}>
              <div className="mention-src">{p.title}</div>
              <div className="mcp-context-path">
                {p.kind === 'create' ? '新建 · ' : p.kind === 'rename' ? '重命名 · ' : ''}{p.path}{p.to ? ` → ${p.to}` : ''} · {p.pending ? '待审阅' : '已处理'}
              </div>
            </button>
          ))}
        </Section>
        <McpLauncher />
      </div>
    </>
  );
}

export default function RightSidebar({ open }: { open: boolean; onTheme?: () => void }) {
  const { path, viewId } = useActivePage();
  const identity = useStore(state => viewKey(state, viewId)) ?? path ?? 'empty';
  const tabs = useStore(state => state.tabs);
  const memory = useRef(new Map<string, SidebarMemory>());
  const pdf = usePdfSession(path, viewId);
  const virtual = useVirtualReading(path, viewId);
  const rightPanel = useStore((s) => s.rightPanel);
  const setRightPanel = useStore((s) => s.setRightPanel);
  const activeId = useStore(s => s.rightActiveId);
  const allTabs = useStore(s => s.rightTabs);
  useEffect(() => {
    const keys = new Set([...tabs.map(tab => `${tab.id ?? tab.path}:${tab.path}`), ...allTabs.map(tab => `sidebar:${tab.id}:${tab.state.file ?? ''}`)]);
    for (const key of memory.current.keys()) if (!keys.has(key)) memory.current.delete(key);
  }, [tabs, allTabs]);
  const panelKey = identity + ':' + (path ?? '');
  let state = memory.current.get(panelKey);
  if (!state) { state = new Map(); memory.current.set(panelKey, state); }
  useEffect(() => {
    for (const leaf of sharedApp.workspace.custom) if (leaf.slot === 'right' && !allTabs.some(tab => tab.id === leaf.id)) void leaf.closeView();
  }, [allTabs]);
  const rail = <nav className="ribbon ribbon-right" aria-label="右侧功能与标签页">
    <div className="ribbon-fixed">{TABS.map(item => <button key={item.id} title={item.title} aria-label={item.title}
      aria-pressed={!activeId && rightPanel === item.id} className={!activeId && rightPanel === item.id ? 'active' : ''} onClick={() => setRightPanel(item.id)}><Icon name={item.icon} size={24} /><span className="ribbon-label">{item.title}</span></button>)}</div>
    <SidebarTabRail side="right" />
  </nav>;

  return (
    <SidebarDock side="right" open={open} rail={rail}>
    {presented => <div className="right-sidebar">
      <SidebarPanelState key={panelKey + ':' + rightPanel} memory={state} panel={rightPanel}>
      {presented && !activeId && rightPanel === 'properties' && <NoteProperties path={path} />}
      {presented && !activeId && rightPanel === 'backlinks' && <BacklinksPanel path={path} />}
      {presented && !activeId && rightPanel === 'outgoing' && <OutgoingPanel path={path} />}
      {presented && !activeId && rightPanel === 'tags' && (
        <>
          <div className="nav-header">
            <span className="nav-title">标签</span>
          </div>
          <div className="sidebar-body">
            <TagsPanel />
          </div>
        </>
      )}
      {presented && !activeId && rightPanel === 'outline' && (virtual ? <VirtualOutlinePanel reader={virtual} /> : pdf ? <PdfOutlinePanel session={pdf} /> : <OutlinePanel />)}
      {presented && !activeId && rightPanel === 'minimap' && (virtual ? <VirtualThumbnailsPanel reader={virtual} /> : pdf ? <PdfThumbnailsPanel session={pdf} />
        : path && MD_RE.test(path) ? <MarkdownMinimap key={viewId + ':' + path} path={path} viewId={viewId} />
        : <div className="panel-empty">打开 Markdown 或 PDF 查看缩略图</div>)}
      {presented && !activeId && rightPanel === 'variables' && <BoxedEquationsPanel path={path} viewId={viewId} reader={virtual} />}
      {presented && !activeId && rightPanel === 'mcp' && <McpPanel />}
      </SidebarPanelState>
      <SidebarTabPanels side="right" open={presented} />
    </div>}
    </SidebarDock>
  );
}
