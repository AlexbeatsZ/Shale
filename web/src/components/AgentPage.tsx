import { agentModes, type AgentActivity, type AgentMode } from '../../../desktop/src/agentTypes';
import { api, vaultRequestIdentity } from '../lib/api';
import { reducedMotion } from '../lib/motion';
import { agentTitle } from '../lib/agentTabs';
import { ContextUsage, AccountQuotas, AccountManagerButton } from './AgentUsage';
import AgentModelTest from './AgentModelTest';
import AgentTurnNav, { scrollToTurn } from './AgentTurnNav';
import PageTabNav from './PageTabNav';
import { AgentInquiryForm, AgentPlan } from './AgentInteraction';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import MarkdownView from './MarkdownView';
import { preserveReadingPosition } from '../lib/agentScroll';
import { useAgentVim } from '../lib/agentVim';
import { nativeVimDisabled } from '../lib/nativeVim';
import { refreshAnswerButtons } from '../lib/blockControls';
import { resolveContentLink } from '../lib/contentReferences';
import { agentPage, answerReadingText, forkAgentPage, answerNumbering, contentTargets, type ContentTarget, type MarkdownModel, streamingAnswer, analyzeMarkdown, blockContainers, fragmentRange, equationContext, type AgentPage as Page, type AgentMessage, type DocumentSession } from '@shale/markdown-core';
import { nonExecutingContext, type RenderContext } from '../lib/renderContext';
import { type AnswerAction, conversation } from '../lib/agentConversation';
import { capturePin, isBoardPin, pinLimit, samePin as same, type Pin } from '../lib/agentPins';
import { EditorView } from '@codemirror/view';
import { bindPageNavigation, hasPendingNavigation, revealMessageRange } from '../lib/fragmentNavigation';
import { registerTabPositionFlusher, type AgentTabPosition } from '../lib/tabPositions';
import { captureAgentPosition } from '../lib/tabPositionBindings';
import { useStore, viewKey } from '../lib/store';
import { isFloatingViewId } from '../lib/floatingWindows';
import { documents } from '../lib/documents';
import { subscribeActiveNavigation } from '../lib/activeEditor';
import { modelName, useAgentModels } from '../lib/agentModels';
import AgentModelPicker from './AgentModelPicker';
import AgentDraft, { type AgentDraftHandle } from './AgentDraft';
import Icon from './Icon';
import LoadingIndicator from './LoadingIndicator';
import { AgentSkills, type AgentSkillsHandle } from './AgentSkills';
import { Menu, promptInput } from '../lib/shale/ui';
import '../styles/agent-page.css';

const toolLabels: Record<string, string> = {
  list_dir: '列出目录', read_file: '读取文件', search_files: '搜索文件', view_document: '查看文档',
  view_image: '查看图片', exec_command: '运行命令', write_stdin: '与终端交互', apply_patch: '编辑文件',
  web_search: '查阅网页', update_plan: '更新计划', request_user_input: '向你提问',
  save_artifact: '保存文件', tool_search: '查找工具',
};

const activityStatus = { running: '执行中', failed: '失败', done: '完成', interrupted: '已中断' };

function questionTime(value?: string) {
  if (!value) return;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return;
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function formatInteger(value?: number) {
  return value === undefined ? undefined : value.toLocaleString();
}

function formatDuration(value?: number) {
  if (value === undefined) return undefined;
  if (value < 1000) return `${value} ms`;
  return `${(value / 1000).toFixed(value < 10000 ? 1 : 0)} 秒`;
}

function AnswerDetails({ message, at, account, model, rows, answerText, live = false }: {
  message?: AgentMessage; at?: string; account?: string; model?: string; rows?: AgentActivity[]; answerText?: string; live?: boolean;
}) {
  const anchor = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLSpanElement>(null);
  const timer = useRef<number>();
  const [open, setOpen] = useState(false);
  const show = () => { window.clearTimeout(timer.current); setOpen(true); };
  const hide = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(false), 140);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    if (!open || !panel.current || !anchor.current) return;
    const trigger = anchor.current, box = panel.current;
    const place = () => {
      const rect = trigger.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom;
      const above = rect.top > below;
      box.style.maxHeight = Math.max(0, Math.max(rect.top, below) - 14) + 'px';
      box.style.top = above ? 'auto' : rect.bottom + 6 + 'px';
      box.style.bottom = above ? window.innerHeight - rect.top + 6 + 'px' : 'auto';
      box.style.left = Math.max(8, Math.min(rect.right, window.innerWidth - 8) - box.offsetWidth) + 'px';
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);
  const source = message?.account === 'codex-plus · 自动' ? undefined : message?.account ?? account;
  const displayModel = message?.model ?? model;
  const time = questionTime(at);
  const covered = message?.cacheReportedInput ?? message?.inputTokens;
  const cachedRatio = message?.cachedTokens !== undefined && covered
    ? '（' + Math.round(message.cachedTokens / covered * 100) + '%'+ (message.cacheReportedInput ? '，部分请求' : '') + '）' : '';
  const total = message?.inputTokens !== undefined && message.outputTokens !== undefined
    ? message.inputTokens + message.outputTokens : undefined;
  const topP = message?.topP;
  const warnTopP = topP === 0.98;
  const topPLabel = warnTopP ? '0.98（异常）' : topP === 1 ? '1.0' : topP?.toString() ?? '未记录';
  const rowsData = [
    source && ['账户', source],
    displayModel && ['模型', displayModel],
    message?.modelId && ['模型 ID', message.modelId],
    message?.effort && ['推理强度', message.effort],
    message?.verbosity && ['输出风格', message.verbosity],
    (topP !== undefined || !live) && ['top_p', topPLabel],
    time && ['提问时间', time],
    message?.inputTokens !== undefined && ['输入 Token', formatInteger(message.inputTokens)!],
    message?.usageIncomplete && ['用量统计', '部分用量未报告'],
    message?.continuations !== undefined && ['续写次数', formatInteger(message.continuations)!],
    message?.usageReports !== undefined && ['用量报告数', formatInteger(message.usageReports)!],
    message?.inputTokens !== undefined && message.cachedTokens === undefined && ['缓存命中', '未报告'],
    message?.cachedTokens !== undefined && ['缓存命中', `${formatInteger(message.cachedTokens)} ${cachedRatio}`.trim()],
    message?.cachedTokens !== undefined && covered !== undefined && covered >= message.cachedTokens &&
      [message.cacheReportedInput !== undefined ? '未命中（部分请求）' : '未命中 Token', formatInteger(covered - message.cachedTokens)!],
    message?.outputTokens !== undefined && ['输出 Token', formatInteger(message.outputTokens)!],
    total !== undefined && ['已报告总用量', formatInteger(total)!],
    message?.usedTokens !== undefined && ['末次上下文占用', `${formatInteger(message.usedTokens)}${message.usageEstimated ? '（估算）' : ''}`],
    message?.contextWindow !== undefined && ['上下文窗口', formatInteger(message.contextWindow)!],
    message?.durationMs !== undefined && [message.continuations ? '累计生成耗时' : '耗时', formatDuration(message.durationMs)!],
    message?.toolCalls !== undefined && ['工具调用', formatInteger(message.toolCalls)!],
    rows && message?.toolCalls === undefined && ['工具调用', formatInteger(rows.filter(row => 'tool' in row).length)!],
    answerText !== undefined && ['回答字符', formatInteger(answerText.length)!],
  ].filter((row): row is [string, string] => !!row);
  if (!rowsData.length) return null;
  const label = live ? '生成中详情' : '详细信息';
  const aria = rowsData.map(([key, value]) => `${key} ${value}`).join('，');
  return <span className="agent-answer-details" ref={anchor} tabIndex={0} aria-label={aria}
    onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}
    onKeyDown={event => { if (event.key === 'Escape') setOpen(false); }}>
    {warnTopP && <span className="agent-meta-pill is-warn"><Icon name="triangle-alert" size={13} />top_p {topP}</span>}
    <span className="agent-answer-details-trigger"><Icon name="info" size={13} /><span>{label}</span></span>
    {open && createPortal(<span ref={panel} className="agent-answer-details-tooltip" role="tooltip"
      onMouseEnter={show} onMouseLeave={hide}>
      <strong>{label}</strong>
      <span className="agent-answer-details-grid">
        {rowsData.map(([key, value]) => <span key={key}><small>{key}</small><b>{value}</b></span>)}
      </span>
      {message?.usageEstimated && <em>供应商未返回完整用量，本轮部分数值为估算。</em>}
    </span>, document.body)}
  </span>;
}

function Activity({ rows, live = false }: { rows: AgentActivity[]; live?: boolean }) {
  const [expanded, toggle] = useState(live);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = panel.current;
    // The live controls unmount when the answer starts. Restore only their own reader.
    return () => {
      if (live && element?.contains(document.activeElement))
        element.closest<HTMLElement>('.agent-log[data-vim-mode]')?.focus({ preventScroll: true });
    };
  }, [live]);
  const count = rows.filter(row => 'tool' in row).length;
  return <div className="agent-activity" ref={panel}>
    <button type="button" aria-expanded={expanded} onClick={() => toggle(!expanded)}>
      <Icon name={expanded ? 'chevron-down' : 'chevron-right'} size={14} />
      处理过程{count > 0 && <span>· {count} 次工具调用</span>}
    </button>
    {expanded && <ol>{rows.map((row, i) => <li key={i} className={'is-' + row.status}>
      {'text' in row ? row.text : <>
        <span className="agent-activity-status" title={activityStatus[row.status]}>
          {row.status === 'running' ? <LoadingIndicator size="inline" label="执行中" />
            : <Icon name={row.status === 'done' ? 'check' : 'triangle-alert'} size={13} />}
        </span>
        {row.command ? <details className="agent-command">
          <summary>
            <Icon name="chevron-right" size={13} />
            <span>运行命令{(row.status === 'failed' || row.status === 'interrupted') && activityStatus[row.status]}</span>
            <code>{row.command.cmd.trimStart().split(/\r?\n/, 1)[0]}{row.command.cmd.includes('\n') && ' …'}</code>
          </summary>
          <div>工作目录　{row.command.workdir === '_work' ? '对话工作目录' :
            row.command.workdir === '.' ? '仓库根目录' : row.command.workdir}</div>
          <pre>{row.command.cmd}</pre>
        </details> : <>
          <span>{toolLabels[row.tool] ?? '调用工具'}{row.file && ' ' + row.file}</span>
          <code>{row.tool}</code>
          {(row.status === 'failed' || row.status === 'interrupted') && <span>{activityStatus[row.status]}</span>}
          {row.error && <span className="agent-activity-error" title={row.error}>{row.error}</span>}
        </>}
      </>}
    </li>)}</ol>}
  </div>;
}

function SentReference({ pin }: { pin: Pin }) {
  const [open, toggle] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    // The log may follow its bottom or compensate for a resized message.
    let frame = requestAnimationFrame(() => {
      // Wait for the log's ResizeObserver before revealing the full card.
      frame = requestAnimationFrame(() => card.current?.scrollIntoView({ block: 'nearest' }));
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);
  let offset = 0;
  return <div ref={card} className="agent-preview agent-reference" style={{ scrollMarginBlock: 12, marginBottom: 8, boxShadow: 'none' }}>
    <button type="button" className="agent-preview-head" aria-expanded={open} title={pin.path}
      onClick={() => toggle(!open)} style={{ width: '100%', textAlign: 'left', cursor: 'pointer', background: 'transparent',
        border: 0, borderBottom: open ? '1px solid var(--md-sys-color-outline-variant)' : undefined }}>
      <Icon name={pin.selection ? 'align-left' : 'file-text'} size={15} />
      <strong>{pin.label}</strong>
      <span className="agent-preview-meta">{pin.selection ? '选段' : '全文'} · {pin.text.length.toLocaleString()} 字</span>
      <Icon name={open ? 'chevron-down' : 'chevron-right'} size={14} />
    </button>
    {open && <div style={{ overflowWrap: 'anywhere', padding: '8px 14px 12px' }}>
      <div style={{ font: 'var(--ui-type-support)', color: 'var(--md-sys-color-primary)' }}>{pin.path}</div>
      {pin.ranges?.map(({ from, to, length }, index) => {
        const excerpt = pin.text.slice(offset, offset + length);
        offset += length + 2;
        return <div key={index} style={{ marginTop: 8 }}>
          <span style={{ font: 'var(--ui-type-support)' }}>第 {from.line} 行第 {from.ch + 1} 列至第 {to.line} 行第 {to.ch + 1} 列（不含）</span>
          <div style={{ whiteSpace: 'pre-wrap' }}>{excerpt}</div>
        </div>;
      }) ?? <div style={{ whiteSpace: 'pre-wrap' }}>{pin.text}</div>}
    </div>}
  </div>;
}

function MessageActions({ message, context, doc, pageId, regenerate, extend }: { regenerate?: () => void; extend?: () => void; pageId: string; message: AgentMessage; context: RenderContext; doc: DocumentSession }) {
  const bridge = window.shaleDesktop?.agent;
  const figures = useMemo(() => {
    if (!bridge || message.role !== 'assistant' || !/\b(?:mermaid|html|svg)\b/i.test(message.text)) return [];
    return blockContainers(analyzeMarkdown(message.text))
      .filter(b => b.kind === 'code' && b.closed && /^(svg|mermaid|html)$/i.test(b.language) && b.body.trim())
      .map(b => ({ language: b.language.toLowerCase(), body: b.body }));
  }, [bridge, message.role, message.text]);
  const [forking, setForking] = useState(false);
  const fork = async () => {
    if (forking) return;
    setForking(true);
    try {
      const state = useStore.getState();
      const stem = doc.id.slice(0, doc.id.lastIndexOf('/') + 1) + agentTitle(doc.id) + ' 分支';
      const key = (name: string) => name.normalize('NFC').toLowerCase();
      const taken = new Set(state.filePaths.map(key));
      let path = stem + '.md';
      for (let i = 1; taken.has(key(path)); i++) path = stem + ' ' + i + '.md';
      const body = forkAgentPage(doc.analysis, doc.id, message.id);
      await state.createNote(path, body, false, context.navigationId ?? 'main');
    } catch (error) { conversation(doc).update({ error: reason(error) }); }
    finally { setForking(false); }
  };
  const [saving, setSaving] = useState(false);
  const saveFigures = async () => {
    if (!bridge || saving) return;
    setSaving(true);
    try {
      await bridge.outputs((await vaultRequestIdentity()) + '.' + pageId, figures);
      setCopied('figures');
      window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(''), 2000);
    } catch (error) { conversation(doc).update({ error: reason(error) }); }
    finally { setSaving(false); }
  };
  const [copied, setCopied] = useState<'embed' | 'ref' | 'text' | 'figures' | ''>('');
  const timerRef = useRef<number>();
  useEffect(() => () => window.clearTimeout(timerRef.current), []);
  const copy = async (kind: 'embed' | 'ref' | 'text', text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(kind);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(''), 1400);
  };

  const isUser = message.role === 'user';
  return <div className={`agent-msg-actions${copied ? ' is-visible' : ''}`}>
      {!isUser && <button type="button" className="agent-action-btn" title="复制整条回答的显式引用" onClick={() => void copy('embed', '![[^' + message.id + ']]')}>
        <Icon name={copied === 'embed' ? 'check' : 'clipboard'} size={13} />
        <span>{copied === 'embed' ? '已复制' : '嵌入'}</span>
      </button>}
      <button type="button" className="agent-action-btn" title={isUser ? '复制消息引用' : '复制整条回答的隐式引用'} onClick={() => void copy('ref', '[[^' + message.id + ']]')}>
        <Icon name={copied === 'ref' ? 'check' : 'link'} size={13} />
        <span>{copied === 'ref' ? '已复制' : '引用'}</span>
      </button>
      {!!figures.length && <button type="button" className="agent-action-btn" title="将本条回答的图形源码保存到生成文件夹"
        disabled={saving} onClick={() => void saveFigures()}>
        <Icon name={copied === 'figures' ? 'check' : 'download'} size={13} />
        <span>{copied === 'figures' ? '已保存' : '保存图形'}</span>
      </button>}
      {!isUser && <button type="button" className="agent-action-btn" title="复制回答正文" onClick={() => void copy('text', answerReadingText(message).trimEnd().replace(/^\s*\n/, ''))}>
        <Icon name={copied === 'text' ? 'check' : 'copy'} size={13} />
        <span>{copied === 'text' ? '已复制' : '复制'}</span>
      </button>}
      {!isUser && <button type="button" className="agent-action-btn" title="从这条回答创建分支对话"
        disabled={forking} onClick={() => void fork()}>
        <Icon name="git-branch" size={13} /><span>分支</span>
      </button>}
      {regenerate && <button type="button" className="agent-action-btn" title="用当前模型重新回答，保留原回答" onClick={regenerate}>
        <Icon name="refresh-cw" size={13} /><span>重新回答</span>
      </button>}
      {extend && <button type="button" className="agent-action-btn" title="在新一轮继续写" onClick={extend}>
        <Icon name="arrow-right" size={13} /><span>继续写</span>
      </button>}
    </div>;
}

// The workspace remounts a renamed file. Carry ephemeral UI state across that same session only.
const candidates = new WeakMap<DocumentSession, Pin>();
// A new chat has no previous candidate of its own. Keep the excerpt available
// after the click that opens it collapses the browser selection.
let recentExcerpt: Pin | undefined;
function useCandidate(doc: DocumentSession, active: boolean) {
  const [candidate, set] = useState<Pin | undefined>(() => {
    const source = recentExcerpt && documents.get(recentExcerpt.path);
    if (source && recentExcerpt && agentPage(source.analysis)?.id === recentExcerpt.agentId) return recentExcerpt;
    const saved = candidates.get(doc);
    return saved && documents.get(saved.path)?.snapshot.version === saved.version ? saved : undefined;
  });
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = capturePin();
        if (next) {
          recentExcerpt = next.agentId ? next : undefined;
          candidates.set(doc, next);
          set(prev => prev && same(prev, next) && prev.text === next.text && prev.label === next.label ? prev : next);
        }
      });
    };
    const clear = () => { recentExcerpt = undefined; candidates.delete(doc); set(undefined); };
    const unsub = subscribeActiveNavigation(update);
    const events = ['selectionchange', 'pointerup', 'keyup', 'focusin'];
    events.forEach(event => document.addEventListener(event, update));
    window.addEventListener('vault-changed', clear);
    update();
    return () => {
      cancelAnimationFrame(frame); unsub(); window.removeEventListener('vault-changed', clear);
      events.forEach(event => document.removeEventListener(event, update));
    };
  }, [doc, active]);
  return candidate;
}

const reason = (e: unknown) => e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '操作失败';

const messageExtensions = nativeVimDisabled.of(true);
const MessageBody = memo(function MessageBody({ id, source, context, prefix, message, preview }: {
  preview: boolean;
  message?: AgentMessage;
  id: string; source: string; context: RenderContext; prefix: MarkdownModel;
}) {
  const host = useRef<HTMLDivElement>(null);
  const streamVersion = useRef(-1);
  const savedVersion = preview ? undefined : prefix.version;
  const before = preview ? (message ? prefix.text.slice(0, message.from) : prefix.text) : '';
  const numberingStart = useMemo(() => preview ? answerNumbering(analyzeMarkdown(before)) : undefined, [before, preview]);
  useLayoutEffect(() => {
    const root = host.current;
    if (!preview || !message || !root) return;
    // The preview preserves the original text, including its first character.
    const origin = { model: prefix, from: message.from };
    const refresh = () => refreshAnswerButtons(root, origin);
    refresh();
    const observer = new MutationObserver(records => {
      if (records.some(r => [...r.addedNodes].some(n => n instanceof Element &&
        (n.matches('[data-stream-kind]') || n.querySelector('[data-stream-kind]'))))) refresh();
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [message, prefix, preview]);
  const reading = useMemo(() => {
    if (!preview && message) return {
      ...nonExecutingContext(context), sourceFragment: true,
      answerMode: message.role === 'assistant' ? 'saved' as const : undefined,
      agentHtmlPreview: message.role === 'assistant', allowBlockEffects: false, navigationId: undefined,
      equations: equationContext(prefix, message.from), mathSource: { model: prefix, from: message.from },
    };
    const targets = new Map<string, Promise<(ContentTarget & { sourcePath: string }) | undefined>>();
    async function lookup(target: string) {
      const resolved = await resolveContentLink(target, context.sourcePath);
      if (!resolved.path || resolved.status !== 'resolved') return;
      const session = await documents.open(resolved.path);
      const item = contentTargets(session.analysis).targets.find(t => '^' + t.id === target);
      return item && { ...item, sourcePath: resolved.path };
    }
    return {
      ...nonExecutingContext(context), answerMode: 'preview' as const, sourceFragment: true,
      agentHtmlPreview: true, allowBlockEffects: false,
      navigationId: undefined, mathSource: undefined, equations: undefined,
      // Validated citations use the same non-executing, read-only fragments as saved answers.
      previewTarget: (target: string) => {
        if (!targets.has(target)) targets.set(target, lookup(target));
        return targets.get(target)!;
      },
    };
  }, [context, id, preview, message, prefix]);
  // Deltas only append within a generation. Keep one read-only view mounted
  // and let MarkdownView dispatch the diff, preserving selection and scroll.
  const { snapshot, analysis } = useMemo(() => {
    if (savedVersion !== undefined) return { snapshot: { id, version: savedVersion, text: source, raw: source,
      dirty: false, saving: false, conflict: false, revision: undefined }, analysis: undefined };
    const text = streamingAnswer(source);
    const ver = --streamVersion.current;
    const snapshot = { id, version: ver, text, raw: text, dirty: false, saving: false, conflict: false, revision: undefined };
    const analysis = analyzeMarkdown(text, id, -ver);
    analysis.numberingStart = numberingStart;
    return { snapshot, analysis };
  }, [id, source, numberingStart, savedVersion]);
  return <div ref={host} className="agent-md" data-source-from={message?.from}><MarkdownView snapshot={snapshot} analysis={analysis} context={reading} mode="reading"
    layout="embedded" showTitle={false} extensions={messageExtensions} /></div>;
});

const readingPositions = new WeakMap<DocumentSession, number>();

function AgentPath({ path }: { path: string }) {
  const [root, setRoot] = useState('');
  useEffect(() => {
    let initial = true;
    const update = (event: Event) => {
      const vault = (event as CustomEvent).detail?.vault;
      if (!vault) return;
      initial = false;
      setRoot(vault.agentFolder || '');
    };
    window.addEventListener('settings-changed', update);
    void api.getSettings().then(settings => {
      if (initial) setRoot(settings.vault?.agentFolder || '');
    }).catch(() => {});
    return () => { initial = false; window.removeEventListener('settings-changed', update); };
  }, []);
  const relative = root && path.startsWith(root + '/') ? path.slice(root.length + 1) : path;
  const folder = relative.slice(0, relative.lastIndexOf('/') + 1);
  const title = agentTitle(relative);
  return <header className="agent-page-path" title={folder + title}>
    {folder && <span>{folder}</span>}<strong>{title}</strong>
  </header>;
}

export default function AgentPage({ doc, page, context, source, active = true, tabId }: {
  doc: DocumentSession; page: Page; context: RenderContext; source: () => void; active?: boolean; tabId?: string;
}) {
  const host = window.shaleDesktop?.agent;
  const readingModel = useMemo(() => {
    const model = doc.analysis;
    let text = model.text;
    for (const message of page.messages) {
      const body = answerReadingText(message);
      if (body !== message.text) text = text.slice(0, message.from) + body + text.slice(message.from + body.length);
    }
    return text === model.text ? model : analyzeMarkdown(text, doc.id, model.version);
  }, [doc, page]);
  const agentContext = useMemo<RenderContext>(() => {
    if (!host) return context;
    return {
      ...context,
      agentPageId: page.id,
      localImage: target => host.localImage(target),
      localDocument: target => host.localDocument(target),
      openLocalFile: target => host.openLocal(target).catch(error => context.reportError?.(reason(error))),
      importLocalFile: async target => {
        const path = await host.importLocal(target);
        if (path) {
          await useStore.getState().loadTree();
          await useStore.getState().openFile(path, true, context.navigationId ?? 'main');
        }
        return path;
      },
    };
  }, [context, host, page.id]);
  const [mode, setMode] = useState<AgentMode>();
  useEffect(() => {
    if (!host) return;
    let live = true;
    const refresh = () => void vaultRequestIdentity().then(key => host.access(key))
      .then(access => { if (live) setMode(access.mode); }).catch(() => { if (live) setMode(undefined); });
    refresh();
    const off = host.onAccessChange(refresh);
    return () => { live = false; off(); };
  }, [host, doc]);
  const chat = conversation(doc), state = useSyncExternalStore(chat.subscribe, chat.snapshot);
  const { draft, pins, pending, partial, account, model, error, compacting, compressed, compactNext } = state;
  const [task, setTask] = useState<import('../../../desktop/src/agentTypes').StudyTask>();
  const taskPath = doc.id;
  useEffect(() => {
    let live = true;
    setTask(undefined);
    if (host?.studyTask && active) void vaultRequestIdentity()
      .then(vault => host.studyTask(vault + '.' + page.id, taskPath))
      .then(value => { if (live) setTask(value); })
      .catch(() => { if (live) chat.update({ error: '无法读取本机学习任务。' }); });
    return () => { live = false; };
  }, [taskPath, page.id, active, host, chat]);
  const stats = state.historyStats;
  const storedEffort = page.effort ?? '';
  const { groups, loading, error: catalogError } = useAgentModels();
  const [skillsOpen, openSkills] = useState(false);
  const [preview, show] = useState<Pin>();
  const [scrolledUp, setScrolledUp] = useState(false);
  // Separate show/hide thresholds keep tiny reflows from toggling the button.
  const updateScrollButton = (gap: number) => setScrolledUp(shown => gap > (shown ? 120 : 160));
  const [copiedPartial, setCopiedPartial] = useState(false);
  const focused = useCandidate(doc, active);
  const candidate = useMemo(() => {
    if (!focused || !focused.selection || !pins.some(p => same(p, focused))) return focused;
    if (focused.agentId) return;
    const note = documents.get(focused.path);
    if (!note || note.snapshot.version !== focused.version) return;
    return { ...focused, selection: false, ranges: undefined, text: note.snapshot.text, label: focused.path.split('/').at(-1)! };
  }, [focused, pins]);
  const selected = groups.find(g => g.account.id === account);
  // Direct API profile labels include the endpoint. Do not copy it to a synced page.
  const answerAccount = selected?.account.kind === 'compatible' ? '兼容 API · ' + account.slice(0, 6)
    : selected?.account.kind === 'plan' ? '订阅账户 · ' + account.slice(0, 6) : selected?.account.label;
  const currentModel = selected?.models.find(m => m.id === model);
  const effort = currentModel && storedEffort && !currentModel.efforts.includes(storedEffort) ? '' : storedEffort;
  const name = currentModel ? modelName(currentModel) : model;
  const log = useRef<HTMLDivElement>(null), bottom = useRef(true);
  const restoring = useRef(false);
  const cancelRestore = useRef<() => void>(() => {});
  const pendingPosition = useRef<AgentTabPosition | undefined>();
  const positionSaveTimer = useRef<number>();
  const positionKey = tabId ?? viewKey(useStore.getState(), context.navigationId ?? 'main') ?? undefined;
  const reader = useAgentVim(log, active, context.navigationId ?? 'main', context.reportError);
  useLayoutEffect(() => active ? preserveReadingPosition(log.current!, () => bottom.current, () => restoring.current) : undefined, [active, doc]);
  const followedTop = useRef(0);
  const followedHeight = useRef(0);
  const input = useRef<AgentDraftHandle>(null);
  const skillsRef = useRef<AgentSkillsHandle>(null);
  const update = chat.update;

  useEffect(() => { void chat.restore().catch(e => update({ error: reason(e) })); }, [chat]);
  useLayoutEffect(() => active ? bindPageNavigation(context.navigationId ?? 'main', doc.id, request => {
    const fragment = request.fragment || request.location?.fragment;
    const range = fragment ? fragmentRange(doc.analysis, fragment) : undefined;
    if (fragment && !range) return { status: 'missing' };
    const from = range?.focus.from ?? request.range?.from ?? request.location?.anchor;
    if (from !== undefined) {
      const index = page.messages.findIndex(m => m.from - 1 <= from && from <= m.from + m.text.length);
      const node = log.current?.querySelectorAll<HTMLElement>('.agent-message, .agent-turn-live[data-message-id]')[index];
      if (!node) { source(); return null; }
      if (range && range.kind !== 'message' && !node.querySelector('.agent-md .cm-content')) return null;
      cancelRestore.current();
      bottom.current = false;
      const message = page.messages[index];
      const focus = range?.kind === 'heading' ? range.focus : request.range;
      if (focus && focus.to > from) {
        const editor = node.querySelector<HTMLElement>('.agent-md .cm-editor');
        const view = editor && EditorView.findFromDOM(editor);
        if (!view) return null;
        const offset = message.from;
        const start = from - offset;
        if (start < 0 || start >= view.state.doc.length) return { status: 'missing' };
        revealMessageRange(view, { from: start, to: Math.min(view.state.doc.length, focus.to - offset) });
      } else {
        const block = fragment?.startsWith('^') && node.querySelector<HTMLElement>(`[data-answer-target="${CSS.escape(fragment.slice(1))}"]`);
        const target = (block && block.closest<HTMLElement>(
          '.cm-math-rendered,.cm-mermaid,.cm-svg-diagram,.cm-html-preview,.cm-table-wrap,.md-code,.md-callout')) || node;
        if (!fragment && request.range) scrollToTurn(log.current!, node);
        else target.scrollIntoView({ block: 'center' });
        if (!reducedMotion()) target.animate([{ backgroundColor: 'var(--agent-tint)' }, { backgroundColor: 'transparent' }], { duration: 1250 });
      }
    }
    return { status: 'opened', location: { viewId: context.navigationId ?? 'main', path: doc.id, fragment, anchor: from } };
  }) : undefined, [active, doc, context, page, source]);

  useEffect(() => {
    if (loading || pending) return;
    // Never switch billing sources if the selected model disappears.
    if (!account) {
      const initial = groups.find(g => g.account.id === 'codex-plus') ?? (groups.length === 1 ? groups[0] : undefined);
      if (initial?.models.length) update({ account: initial.account.id, model: initial.models[0].id });
    }
  }, [groups, loading, pending, account, currentModel, effort, update]);

  useLayoutEffect(() => {
    const root = log.current!;
    const column = root.firstElementChild as HTMLElement | null;
    let disposed = false;
    let settleTimer: number | undefined;
    let maxTimer: number | undefined;
    let resizeObserver: ResizeObserver | undefined;
    let mutationObserver: MutationObserver | undefined;
    let frame = 0;

    const writePosition = (next: AgentTabPosition | undefined) => {
      if (!positionKey || !next) return;
      useStore.getState().setTabPosition(positionKey, next);
    };

    const flush = () => {
      window.clearTimeout(positionSaveTimer.current);
      positionSaveTimer.current = undefined;
      if (restoring.current) return;
      if (root.isConnected && root.clientHeight > 0 && !root.closest('[hidden], [aria-hidden="true"]')) {
        pendingPosition.current = undefined;
        writePosition(captureAgentPosition(root, bottom.current));
      } else if (pendingPosition.current) {
        const next = pendingPosition.current;
        pendingPosition.current = undefined;
        writePosition(next);
      }
    };

    const stopRestore = () => {
      if (!restoring.current) return;
      restoring.current = false;
      window.clearTimeout(settleTimer);
      window.clearTimeout(maxTimer);
      cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      resizeObserver = undefined;
      mutationObserver = undefined;
    };
    cancelRestore.current = stopRestore;

    const saved = positionKey ? useStore.getState().tabPositions[positionKey] : undefined;
    const navId = context.navigationId ?? 'main';
    const inMemoryTop = readingPositions.get(doc);
    const shouldRestoreSaved = saved?.kind === 'agent' && !saved.atBottom && !hasPendingNavigation(navId, doc.id);

    if (shouldRestoreSaved) {
      bottom.current = false;
      restoring.current = true;
      const apply = () => {
        if (disposed || !restoring.current || hasPendingNavigation(navId, doc.id)) { stopRestore(); return; }
        if (!root.isConnected || !root.clientHeight || root.closest('[hidden], [aria-hidden="true"]')) return;
        const msgEl = saved.messageId
          ? root.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(saved.messageId)}"]`)
          : null;
        if (msgEl) {
          const cmEl = saved.charOffset !== undefined ? msgEl.querySelector<HTMLElement>('.agent-md .cm-editor') : null;
          const cmView = cmEl && EditorView.findFromDOM(cmEl);
          if (cmView && saved.charOffset !== undefined) {
            const clamped = Math.max(0, Math.min(cmView.state.doc.length, saved.charOffset));
            const block = cmView.lineBlockAt(clamped);
            const desiredTop = cmView.contentDOM.getBoundingClientRect().top + block.top + (saved.offset ?? 0);
            root.scrollTop += desiredTop - root.getBoundingClientRect().top;
          } else {
            root.scrollTop += msgEl.getBoundingClientRect().top + (saved.offset ?? 0) - root.getBoundingClientRect().top;
          }
        } else if (saved.scrollTop !== undefined) {
          root.scrollTop = saved.scrollTop;
        }
        updateScrollButton(root.scrollHeight - root.scrollTop - root.clientHeight);
      };
      const scheduleApply = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(apply);
      };
      const resetSettle = () => {
        window.clearTimeout(settleTimer);
        const waitingEditor = saved.messageId && saved.charOffset !== undefined
          && !root.querySelector(`[data-message-id="${CSS.escape(saved.messageId)}"] .agent-md .cm-editor`);
        const pendingRender = !!root.querySelector('.agent-md [data-render-pending]');
        settleTimer = window.setTimeout(stopRestore, waitingEditor || pendingRender ? 1500 : 400);
      };
      if (column) {
        resizeObserver = new ResizeObserver(() => {
          if (!restoring.current) return;
          scheduleApply();
          resetSettle();
        });
        resizeObserver.observe(column);
        resizeObserver.observe(root);
        mutationObserver = new MutationObserver(() => {
          if (!restoring.current) return;
          scheduleApply();
          resetSettle();
        });
        mutationObserver.observe(column, { childList: true, subtree: true });
      }
      maxTimer = window.setTimeout(stopRestore, 3000);
      apply();
      resetSettle();
    } else if (inMemoryTop !== undefined) {
      bottom.current = false;
      root.scrollTop = inMemoryTop;
      updateScrollButton(root.scrollHeight - root.clientHeight - root.scrollTop);
    }

    let touchY = 0;
    const onUserInput = (event: Event) => {
      if (event instanceof KeyboardEvent && !['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) return;
      stopRestore();
      if (event.type === 'touchstart') touchY = (event as TouchEvent).touches[0]?.clientY ?? 0;
      if (event.type === 'touchmove') {
        const y = (event as TouchEvent).touches[0]?.clientY ?? touchY;
        if (y > touchY) bottom.current = false;
        touchY = y;
      }
      if ((event instanceof WheelEvent && event.deltaY < 0) ||
          (event instanceof KeyboardEvent && ['ArrowUp', 'PageUp', 'Home'].includes(event.key))) bottom.current = false;
    };
    for (const type of ['wheel', 'touchstart', 'touchmove', 'pointerdown', 'keydown']) {
      root.addEventListener(type, onUserInput, { passive: true });
    }
    const unregister = registerTabPositionFlusher(flush);
    return () => {
      flush();
      disposed = true;
      stopRestore();
      unregister();
      for (const type of ['wheel', 'touchstart', 'touchmove', 'pointerdown', 'keydown']) {
        root.removeEventListener(type, onUserInput);
      }
      if (bottom.current) readingPositions.delete(doc);
      else readingPositions.set(doc, root.scrollTop);
    };
  }, [doc, positionKey, context.navigationId]);
  useLayoutEffect(() => {
    if (!active) return;
    const root = log.current!;
    const follow = () => {
      if (!bottom.current) {
        if (!restoring.current && root.clientHeight) updateScrollButton(root.scrollHeight - root.clientHeight - root.scrollTop);
        return;
      }
      followBottom(root);
    };
    follow();
    const observer = new ResizeObserver(follow);
    observer.observe(root);
    observer.observe(root.firstElementChild!);
    return () => observer.disconnect();
  }, [active, doc]);

  const pin = (p: Pin) => {
    if (!p.text.trim() || (!isBoardPin(p) && p.text.length > pinLimit)) { update({ error: '请选择非空内容。' }); return; }
    if (!pins.some(other => same(other, p))) update({ pins: [...pins, p], error: '' });
    show(undefined);
  };

  function followBottom(root: HTMLElement) {
    const height = root.scrollHeight;
    if (height - root.scrollTop - root.clientHeight > 0) root.scrollTop = height;
    followedTop.current = root.scrollTop;
    followedHeight.current = height;
  }

  const scrollToBottom = () => {
    const root = log.current;
    if (!root) return;
    cancelRestore.current();
    bottom.current = true;
    setScrolledUp(false);
    if (positionKey) useStore.getState().setTabPosition(positionKey, { kind: 'agent', atBottom: true });
    reader.focus();
    followBottom(root);
  };

  const available = groups.some(g => g.models.length);
  const ready = host && currentModel && !page.error && !loading && !pending && !state.uploading;
  const displayedUsage = state.usage && currentModel?.contextWindow && state.usage.window < currentModel.contextWindow
    ? { ...state.usage, window: currentModel.contextWindow } : state.usage;
  const instruction = /^\/(compact|压缩|dive|分支|rename|重命名|task|任务)(?:[ \t]+([^\r\n]+))?$/i.exec(draft.trim());
  const canInterject = !!pending && !state.uploading && !!draft.trim() && !instruction;
  const canSend = instruction ? !pending && !state.uploading : pending ? canInterject : ready && draft.trim();
  const last = page.messages.at(-1);
  const live = last?.state === 'streaming' && last.id === state.liveId ? last : undefined;
  const retry = ready && (last?.role === 'user' || live) && state.retry?.version === doc.snapshot.version &&
    (!draft || draft === state.retry.draft) ? state.retry.draft : undefined;
  const canRepeat = ready && !draft && !partial && last?.role === 'assistant';
  const submit = (action?: AnswerAction, question?: string, originalPins?: Pin[]) => {
    openSkills(false);
    show(undefined);
    cancelRestore.current();
    // Preserve the reader's current position when a new turn is submitted.
    // A user who is reading an earlier message should not be sent to the end
    // merely because the request adds a live turn below the viewport. Existing
    // bottom-follow behavior remains active only when the reader was already
    // following the bottom before submission.
    const wasAtBottom = bottom.current;
    if (wasAtBottom) {
      setScrolledUp(false);
      if (positionKey) useStore.getState().setTabPosition(positionKey, { kind: 'agent', atBottom: true });
    }
    reader.focus();
    void chat.send(name, effort, currentModel?.verbosity ? state.verbosity : undefined, action, question, originalPins,
      answerAccount);
  };
  const send = () => {
    if (!canSend) return;
    if (pending) {
      void chat.interject(name, effort, currentModel?.verbosity ? state.verbosity : undefined, draft,
        answerAccount);
      return;
    }
    if (instruction) void command(instruction[1].toLowerCase(), instruction[2]?.trim() ?? '');
    else submit();
  };
  const command = async (name: string, argument: string) => {
    if (pending) return;
    name = ({ '压缩': 'compact', '分支': 'dive', '重命名': 'rename' } as Record<string, string>)[name] ?? name;
    if (name === 'task' || name === '任务') {
      try {
        const target = argument || await promptInput(undefined, '同名学习任务的对话可按需互查。输入 - 退出任务', task?.name ?? '');
        if (!target?.trim() || !host?.studyTask || doc.id !== taskPath) return;
        const key = (await vaultRequestIdentity()) + '.' + page.id;
        if (target.trim() !== '-') await documents.keepTemporary(taskPath);
        const value = await host.studyTask(key, taskPath, target.trim() === '-' ? '' : target.trim());
        setTask(value);
        chat.update({ draft: '', error: '' });
      } catch (e) { update({ error: reason(e) }); }
      return;
    }
    if (argument && name !== 'rename') {
      update({ error: '该指令不接受参数。' });
      return;
    }
    chat.update({ draft: '', error: '' });
    if (name === 'compact') {
      chat.requestCompaction();
      return;
    }
    if (name === 'rename') {
      if (argument.toLowerCase() === 'auto') {
        await chat.renameAuto();
        return;
      }
      const next = argument || await promptInput(undefined, '重命名当前学习对话', doc.id.split('/').at(-1)?.replace(/\.md$/i, '') ?? '');
      if (!next) return;
      try {
        const current = documents.get(doc.id);
        if (!current) throw Error('当前对话已关闭。');
        const title = next.trim().replace(/\.md$/i, '');
        if (!title || /[\/\\\r\n]/.test(title)) throw Error('请输入本目录内的对话标题。');
        const folder = doc.id.slice(0, doc.id.lastIndexOf('/') + 1);
        await useStore.getState().renamePath(doc.id, folder + title + '.md', current.snapshot.revision);
      } catch (error) { update({ error: reason(error) }); }
      return;
    }
    if (name === 'dive') {
      try {
        const pin: Pin = { path: doc.id, text: doc.snapshot.text, selection: false,
          label: doc.id.split('/').at(-1) ?? doc.id, version: doc.snapshot.version, agentId: page.id };
        await useStore.getState().newNote(undefined, context.navigationId ?? 'main', { ask: pin });
      } catch (error) { update({ error: reason(error) }); }
    }
  };
  const historySubmit = useRef(submit);
  useLayoutEffect(() => { historySubmit.current = submit; });
  const submitFromHistory = useCallback((action: AnswerAction, question: string, originalPins?: Pin[]) =>
    historySubmit.current(action, question, originalPins), []);
  const retryButton = useMemo(() => retry && <button type="button" className="agent-action-btn" title="从头重试这个问题" onClick={() => submitFromHistory('retry', retry)}>
    <Icon name="refresh-cw" size={13} /><span>重试</span>
  </button>, [retry, submitFromHistory]);
  const hasPinsBar = pins.length > 0 || !!candidate;
  const previewIsCandidate = !!preview && !!candidate && same(preview, candidate) && !pins.some(p => same(p, candidate));
  const hasFootMeta = Boolean(task || state.reconnecting || state.uploading || compacting || compactNext || compressed > 0 || state.usedSkills.length > 0 || state.skillWarning || pins.length > 0);

  // Active-tab, reader cursor, scroll and composer UI changes do not rebuild
  // the history's keyed element list. Retain all message DOM/editor instances
  // for cross-message selection, anchor navigation and running answers.
  const messageItems = useMemo(() => [...page.messages, ...(!live && (pending || partial || state.activity.length) ? [undefined] : [])].map((message, index) => {
    const preview = !message || message === live;
    const id = message?.id ?? state.liveId ?? pending;
    const previous = page.messages[index - 1];
    const rows = preview ? state.activity : state.records[message.id];
    const user = message?.role === 'user';
    const body = (!preview || partial) && <MessageBody key="body" message={message} prefix={preview ? doc.analysis : readingModel}
      id={id} source={preview ? partial : readingModel.text.slice(message.from, message.from + message.text.length)} context={agentContext} preview={preview} />;
    return <article key={id} data-message-id={message?.id} className={preview
      ? `agent-turn-live ${pending ? 'is-streaming' : 'is-partial'}` : 'agent-message ' + message.role}>
      {preview && state.plan && <AgentPlan data={state.plan} />}
      {user ? <div className="agent-bubble">
        {message.pins?.map((pin, i) => <SentReference key={i} pin={pin} />)}
        {body}
      </div> : <>
        <div className="agent-byline">
          <span className={`agent-avatar${preview && !pending ? ' is-warn' : ''}`} aria-hidden="true">
            <Icon name={preview && !pending ? 'triangle-alert' : 'sparkles'} size={13} />
          </span>
          <span>{preview ? (pending ? name : partial ? '未完成的回答' : '处理过程') : message.model}</span>
        </div>
        {!!rows?.length && <Activity key={preview && !state.final ? 'progress' : 'final'}
          rows={rows} live={preview && !state.final} />}
        {body}
        {(!preview || partial) && <AnswerDetails message={message} model={preview ? name : message.model}
          at={previous?.role === 'user' ? previous.createdAt : undefined}
          account={preview && selected?.account.id !== 'codex-plus' ? answerAccount : undefined} rows={rows}
          answerText={preview ? partial : message?.text} live={preview && !!pending} />}
      </>}
      {preview ? (
        pending ? !state.inquiry && state.activity.at(-1)?.status !== 'running' &&
          <div className={partial ? 'agent-stream-tail' : 'agent-thinking'}>
            <LoadingIndicator size={partial ? 'inline' : undefined} compact={!partial} label={compacting ? '正在压缩早期对话' : '正在生成回答'} />
          </div> : partial && (
          <div className="agent-msg-actions is-visible">
            {retry && <button type="button" className="agent-action-btn" title="从中断处继续写" onClick={() => submitFromHistory('continue', retry)}>
              <Icon name="arrow-right" size={13} /><span>继续写</span>
            </button>}
            {retryButton}
            <button type="button" className="agent-action-btn" title="复制未完成的回答" onClick={async () => {
              await navigator.clipboard.writeText(partial);
              setCopiedPartial(true);
              window.setTimeout(() => setCopiedPartial(false), 1400);
            }}>
              <Icon name={copiedPartial ? 'check' : 'copy'} size={13} />
              <span>{copiedPartial ? '已复制' : '复制内容'}</span>
            </button>
          </div>
        )
      ) : <MessageActions message={message} pageId={page.id} doc={doc} context={context}
        regenerate={canRepeat && message.role === 'assistant' && previous?.role === 'user'
          ? () => submitFromHistory('regenerate', previous.text, previous.pins) : undefined}
        extend={canRepeat && message === last ? () => submitFromHistory('extend', '请从上一条回答的末尾继续写，不要重复已有内容。') : undefined} />}
      {user && !!rows?.length && <Activity rows={rows} />}
    </article>;
  }), [
    page, live, pending, partial, state.activity, state.liveId, state.records, state.plan, state.final,
    state.inquiry, doc, readingModel, agentContext, context, name, selected?.account.id, answerAccount,
    compacting, retry, retryButton, copiedPartial, canRepeat, last, submitFromHistory,
  ]);

  const isFloating = isFloatingViewId(context.navigationId ?? '');
  return <section className="agent-page" data-agent-page={page.id} data-agent-path={doc.id} data-agent-view={context.navigationId}>
    {!isFloating && <AgentPath path={doc.id} />}
    <div className="agent-log" ref={log} tabIndex={reader.enabled ? -1 : undefined}
      style={{ '--reader-light': reader.vimCursorLight || undefined, '--reader-dark': reader.vimCursorDark || undefined } as React.CSSProperties}
      onScroll={e => {
      const el = e.currentTarget;
      if (!active || !el.clientHeight || restoring.current) return;
      // Markdown and math can grow between a follow and its queued scroll
      // event. A larger gap at the same offset isn't a user scrolling up.
      // During an append, remounting the Markdown fragments can clamp the
      // viewport to zero and queue a scroll event before ResizeObserver fires.
      if (bottom.current && (el.scrollTop === followedTop.current ||
          (el.scrollHeight !== followedHeight.current && el.querySelector('.agent-md [data-render-pending]')))) return;
      const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
      // A short upward wheel gesture is enough to leave follow mode.
      // Only reaching the actual end opts back in.
      bottom.current = gap <= 1;
      updateScrollButton(gap);
      if (positionKey) {
        pendingPosition.current = captureAgentPosition(el, bottom.current);
        window.clearTimeout(positionSaveTimer.current);
        positionSaveTimer.current = window.setTimeout(() => {
          positionSaveTimer.current = undefined;
          if (restoring.current) return;
          const next = el.isConnected && el.clientHeight > 0 && !el.closest('[hidden], [aria-hidden="true"]')
            ? captureAgentPosition(el, bottom.current)
            : pendingPosition.current;
          pendingPosition.current = undefined;
          if (next) useStore.getState().setTabPosition(positionKey, next);
        }, 300);
      }
    }}><div className="agent-column agent-log-inner">
      {!page.messages.length && !page.error && !pending && !partial && <div className="agent-empty">
        <div className="agent-empty-badge" aria-hidden="true"><Icon name="sparkles" size={26} /></div>
        <h2>从一个问题开始</h2>
        <p>直接提问即可查找库中笔记，输入 @ 选择技能。</p>
      </div>}
      {/* One keyed list preserves the editor and its height map when a
          provisional turn becomes the final saved message. */}
      {messageItems}
      {!partial && retryButton && <div className="agent-msg-actions is-visible">{retryButton}</div>}
    </div></div>

    <AgentTurnNav active={active} bookmarks={state.bookmarks} toggleBookmark={chat.bookmark} page={page} log={log} onNavigate={() => {
      cancelRestore.current();
      bottom.current = false;
      reader.focus();
      if (positionKey && log.current) {
        const next = captureAgentPosition(log.current, false);
        if (next) useStore.getState().setTabPosition(positionKey, next);
      }
    }} />
    {active && !isFloating && <PageTabNav agent viewId={context.navigationId ?? 'main'} />}
    <div className="agent-dock">
      {scrolledUp && (page.messages.length > 0 || !!partial) && (
        <button type="button" className="agent-scroll-bottom" title="滚动到底部" aria-label="滚动到底部" onClick={scrollToBottom}>
          <Icon name="arrow-down" size={18} />
        </button>
      )}
      <div className="agent-column agent-bottom">
        {page.error && <div className="agent-banner is-error" role="alert">
          <Icon name="triangle-alert" size={16} /><span>{page.error}</span>
        </div>}
        {!host && <div className="agent-banner is-info">
          <Icon name="info" size={16} /><span>可在桌面端继续对话。</span>
        </div>}
        {error && <div className="agent-banner is-error" role="alert">
          <Icon name="triangle-alert" size={16} /><span>{error}</span>
          {state.backupId && host && <button type="button" className="agent-action-btn"
            onClick={() => void host.showAnswerBackup(state.backupId!).catch(() =>
              update({ error: '无法定位副本，请检查 Shale 数据目录中的 agent/unsaved 文件夹。' }))}>显示副本</button>}
          <button type="button" className="agent-icon-btn" aria-label="关闭提示" onClick={() => update({ error: '' })}><Icon name="x" size={14} /></button>
        </div>}
        {host && !page.error && <>
          {!loading && !available && <div className="agent-banner is-info">
            {catalogError || groups.find(g => g.error)?.error || '请在设置的「学习对话」中连接模型服务。'}
          </div>}
          {selected?.account.kind === 'codex' && <div className="agent-banner is-info">
            <Icon name="info" size={15} /><span>独立 Codex 运行时可能附加工具和协作指令。</span>
          </div>}
          {!state.inquiry && preview && <div className="agent-preview">
            <div className="agent-preview-head">
              <Icon name={preview.selection ? 'align-left' : 'file-text'} size={15} />
              <strong title={preview.path}>{preview.path}</strong>
              <span className="agent-preview-meta">{preview.text.length.toLocaleString()} 字</span>
              {previewIsCandidate && <button type="button" className="agent-preview-pin" disabled={!!pending} onClick={() => pin(preview)}>
                <Icon name="agent-pin" size={14} /><span>固定</span>
              </button>}
              <button type="button" className="agent-icon-btn" aria-label="关闭预览" title="关闭" onClick={() => show(undefined)}><Icon name="x" size={15} /></button>
            </div>
            <div className="agent-raw">{preview.text}</div>
          </div>}
          {skillsOpen && !pending && <AgentSkills ref={skillsRef} host={host} pagePath={doc.id} draft={draft} close={() => openSkills(false)}
            onInsert={next => { input.current?.insertSkill(next); openSkills(false); }} />}
          <div className="agent-box">
            {hasPinsBar && <div className="agent-pins">
              {pins.map((p, i) => {
                const active = !!preview && same(preview, p);
                return <span key={i} className={`agent-chip fixed${active ? ' is-previewing' : ''}`}>
                  <button type="button" title={p.path} onClick={() => show(active ? undefined : p)}>
                    <Icon name={p.selection ? 'align-left' : 'file-text'} size={13} />
                    <span>{p.label}</span>
                  </button>
                  <button type="button" className="agent-chip-action" disabled={!!pending} title="移除上下文"
                    onClick={() => { show(undefined); update({ pins: pins.filter(other => other !== p) }); }}><Icon name="x" size={13} /></button>
                </span>;
              })}
              {candidate && (() => {
                const active = !!preview && same(preview, candidate);
                return <span className={`agent-chip${active ? ' is-previewing' : ''}`}>
                  <button type="button" title={candidate.path} onClick={() => show(active ? undefined : candidate)}>
                    <Icon name={candidate.selection ? 'align-left' : 'file-text'} size={13} />
                    <span>{candidate.label}</span>
                  </button>
                  <button type="button" className="agent-chip-action" title="固定到上下文"
                    disabled={!!pending || pins.some(p => same(p, candidate))}
                    onMouseDown={e => e.preventDefault()} onClick={() => pin(candidate)}><Icon name="agent-pin" size={14} /></button>
                </span>;
              })()}
            </div>}
            <AgentDraft ref={input} doc={doc} context={agentContext} host={host} draft={draft} locked={!!state.uploading}
              skills={skillsRef} skillsOpen={skillsOpen} openSkills={openSkills} send={send} />
            {state.inquiry ? <AgentInquiryForm key={state.inquiry.token} data={state.inquiry}
              answer={chat.answer} respond={chat.respond} stop={chat.stop} /> : <div className="agent-tools">
              <button type="button" className="agent-icon-btn" title="选择学习技能" aria-expanded={skillsOpen}
                disabled={!!pending || state.uploading} onClick={() => openSkills(!skillsOpen)}><Icon name="plus" size={20} /></button>
              <span className="agent-access" data-mode={mode}>{mode ? agentModes[mode] : '权限未知'}</span>
              <ContextUsage usage={displayedUsage} viewId={context.navigationId} />
              <AgentModelPicker groups={groups} account={account} current={currentModel} effort={effort} verbosity={state.verbosity}
                disabled={!!pending || loading || !available} adjust={chat.setEffort} detail={verbosity => update({ verbosity })}
                choose={(account, m) => update({ account, model: m.id, error: '' })} />
              {pending && !canInterject
                ? <button type="button" className="agent-send is-stop" title="停止生成" onClick={chat.stop}><Icon name="stop" size={16} /></button>
                : <>
                  {pending && <button type="button" className="agent-send is-stop" title="停止生成并保留草稿" onClick={chat.stop}><Icon name="stop" size={16} /></button>}
                  <button type="button" className="agent-send" title={pending ? '中断并发送' : '发送'} disabled={!canSend} onClick={send}><Icon name="arrow-up" size={18} /></button>
                </>}
            </div>}
          </div>
        </>}
        <div className="agent-foot">
          <AccountQuotas />
          <AccountManagerButton />
          <AgentModelTest />
          {host && page.id && <button type="button" className="agent-source-btn" title="打开本对话的生成文件夹"
            onClick={() => void vaultRequestIdentity().then(key => host.outputs(key + '.' + page.id))
              .catch(error => update({ error: reason(error) }))}><Icon name="folder" size={14} /><span>生成文件</span></button>}
          <button type="button" className="agent-source-btn" onClick={source}><Icon name="code" size={14} /><span>源码模式</span></button>
          {hasFootMeta && <div className="agent-foot-meta">
            {task && <button type="button" className="agent-meta-pill is-accent" title="查看本机任务中的学习对话"
              onClick={async event => {
                const point = event.currentTarget.getBoundingClientRect();
                try {
                  const live = await host?.studyTask((await vaultRequestIdentity()) + '.' + page.id, taskPath);
                  setTask(live);
                  if (!live) return;
                  const menu = new Menu();
                  for (const member of live.pages) menu.addItem(item => item.setTitle(member.path.replace(/\.md$/i, ''))
                    .setChecked(member.id === page.id).onClick(() => {
                      if (member.id !== page.id) void useStore.getState().openFile(member.path, true, context.navigationId ?? 'main')
                        .catch(e => update({ error: reason(e) }));
                    }));
                  menu.addSeparator();
                  menu.addItem(item => item.setTitle('更改学习任务').onClick(() => { void command('task', ''); }));
                  menu.addItem(item => item.setTitle('退出任务').onClick(() => { void command('task', '-'); }));
                  menu.showAtPosition({ x: point.left, y: point.top });
                } catch (e) { update({ error: reason(e) }); }
              }}>任务 · {task.name}</button>}
            {state.reconnecting && <span className="agent-meta-pill is-warn" role="status">{state.reconnecting}</span>}
            {state.uploading && <span className="agent-meta-pill" role="status"><LoadingIndicator size="inline" label="正在保存图片" /><span>正在保存图片…</span></span>}
            {compacting
              ? <span className="agent-meta-pill" role="status"><LoadingIndicator size="inline" label="正在压缩早期对话" /><span>正在压缩早期对话…</span></span>
              : compactNext ? <span className="agent-meta-pill" role="status">下一轮发送前压缩历史</span>
              : compressed > 0 ? <span className="agent-meta-pill" title={stats
                ? '完整对话仍保存在本页 · 仅整理历史部分 · ' + stats.durationMs + ' ms · ' + stats.requests + ' 次请求' +
                  (stats.requests ? ' · 输入 ' + (stats.input ?? '未报告') + ' · 缓存 ' + (stats.cached ?? '未报告') + ' · 输出 ' + (stats.output ?? '未报告') : '')
                : '完整对话仍保存在本页'}>{stats ? ({ index: '本地索引', cache: '复用摘要', summary: '模型摘要', excerpt: '临时摘录' }[stats.method]) +
                  ' · ' + stats.inputTokens.toLocaleString() + ' → ' + stats.summaryTokens.toLocaleString() : '上次已压缩前 ' + compressed + ' 条消息'}</span> : null}
            {state.usedSkills.length > 0 && <span className="agent-meta-pill is-accent">上轮使用 {state.usedSkills.map(s => '@' + s).join(' ')}</span>}
            {state.skillWarning && <span className="agent-meta-pill is-warn">{state.skillWarning}</span>}
            {pins.length > 0 && <span className="agent-meta-pill">已固定 {pins.length} 项</span>}
          </div>}
        </div>
      </div>
    </div>
  </section>;
}
