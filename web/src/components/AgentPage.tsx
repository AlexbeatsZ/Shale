import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { fragmentRange, equationContext, type AgentPage as Page, type AgentMessage, type DocumentSession } from '@shale/markdown-core';
import { nonExecutingContext, type RenderContext } from '../lib/renderContext';
import { capturePin, conversation, type Pin } from '../lib/agentConversation';
import { bindPageNavigation } from '../lib/fragmentNavigation';
import { documents } from '../lib/documents';
import { subscribeActiveNavigation } from '../lib/activeEditor';
import type { AgentAccount, AgentModel } from '../../../desktop/src/agentTypes';
import { mountMarkdownFragment } from './MarkdownFragment';
import Icon from './Icon';
import LoadingIndicator from './LoadingIndicator';
import { AgentSkills, skillQuery, type AgentSkillsHandle } from './AgentSkills';
import '../styles/agent-page.css';

function Message({ message, context, doc }: { message: AgentMessage; context: RenderContext; doc: DocumentSession }) {
  const host = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState<'ref' | 'text' | ''>('');
  const timerRef = useRef<number>();
  useEffect(() => () => window.clearTimeout(timerRef.current), []);
  useEffect(() => {
    const model = doc.analysis;
    // MarkdownFragment queues its React unmount. Give each mount its own node,
    // so an old root cannot remove content belonging to a newer render.
    const node = document.createElement('div');
    host.current!.append(node);
    const dispose = mountMarkdownFragment(node, message.text, { id: message.id, mode: 'reading',
      context: { ...nonExecutingContext(context), allowBlockEffects: false, navigationId: undefined },
      equations: equationContext(model, message.from), mathSource: { model, from: message.from }, sourceFrom: message.from });
    return () => { node.remove(); dispose(); };
  }, [message.id, message.from, message.text, context, doc]);

  const copy = async (kind: 'ref' | 'text', text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(kind);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(''), 1400);
  };

  const isUser = message.role === 'user';
  return <article className={'agent-message ' + message.role}>
    {isUser ? (
      <div className="agent-bubble"><div ref={host} className="agent-md" /></div>
    ) : (
      <>
        <div className="agent-byline">
          <span className="agent-avatar" aria-hidden="true"><Icon name="sparkles" size={13} /></span>
          <span>助手</span>
        </div>
        <div ref={host} className="agent-md" />
      </>
    )}
    <div className={`agent-msg-actions${copied ? ' is-visible' : ''}`}>
      <button type="button" className="agent-action-btn" title="复制消息引用" onClick={() => void copy('ref', '[[^' + message.id + ']]')}>
        <Icon name={copied === 'ref' ? 'check' : 'link'} size={13} />
        <span>{copied === 'ref' ? '已复制' : '引用'}</span>
      </button>
      {!isUser && <button type="button" className="agent-action-btn" title="复制回答正文" onClick={() => void copy('text', message.text)}>
        <Icon name={copied === 'text' ? 'check' : 'copy'} size={13} />
        <span>{copied === 'text' ? '已复制' : '复制'}</span>
      </button>}
    </div>
  </article>;
}

// The workspace remounts a renamed file. Carry ephemeral UI state across that same session only.
const candidates = new WeakMap<DocumentSession, Pin>();
const carets = new WeakMap<DocumentSession, { view?: string; start: number; end: number }>();
function useCandidate(doc: DocumentSession) {
  const [candidate, set] = useState<Pin | undefined>(() => {
    const saved = candidates.get(doc);
    return saved && documents.get(saved.path)?.snapshot.version === saved.version ? saved : undefined;
  });
  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = capturePin();
        if (next) { candidates.set(doc, next); set(next); }
      });
    };
    const clear = () => { candidates.delete(doc); set(undefined); };
    const unsub = subscribeActiveNavigation(update);
    const events = ['selectionchange', 'pointerup', 'keyup', 'focusin'];
    events.forEach(event => document.addEventListener(event, update));
    window.addEventListener('vault-changed', clear);
    update();
    return () => {
      cancelAnimationFrame(frame); unsub(); window.removeEventListener('vault-changed', clear);
      events.forEach(event => document.removeEventListener(event, update));
    };
  }, [doc]);
  return candidate;
}

const same = (a: Pin, b: Pin) => a.path === b.path && a.text === b.text && a.selection === b.selection && a.label === b.label;
const reason = (e: unknown) => e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '操作失败';

export default function AgentPage({ doc, page, context, source }: {
  doc: DocumentSession; page: Page; context: RenderContext; source: () => void;
}) {
  const host = window.shaleDesktop?.agent;
  const chat = conversation(doc), state = useSyncExternalStore(chat.subscribe, chat.snapshot);
  const { draft, pins, pending, partial, account, model, effort, error, compacting, compressed } = state;
  const [accounts, setAccounts] = useState<AgentAccount[]>([]);
  const [models, setModels] = useState<AgentModel[]>([]);
  const [skillsOpen, openSkills] = useState(false);
  const [managing, manage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, show] = useState<Pin>();
  const [generation, refresh] = useState(0);
  const [scrolledUp, setScrolledUp] = useState(false);
  const [copiedPartial, setCopiedPartial] = useState(false);
  const focused = useCandidate(doc);
  const candidate = useMemo(() => {
    if (!focused || !focused.selection || !pins.some(p => same(p, focused))) return focused;
    const note = documents.get(focused.path);
    if (!note || note.snapshot.version !== focused.version) return;
    return { ...focused, selection: false, text: note.snapshot.text, label: focused.path.split('/').at(-1)! };
  }, [focused, pins]);
  const selected = accounts.find(a => a.id === account);
  const log = useRef<HTMLDivElement>(null), bottom = useRef(true);
  const input = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const original = doc.id, box = input.current, caret = carets.get(doc);
    if (!box) return;
    if (caret && caret.view === context.navigationId) {
      carets.delete(doc);
      if (document.activeElement === document.body) {
        box.focus({ preventScroll: true });
        box.setSelectionRange(caret.start, caret.end);
      }
    }
    return () => {
      if (original !== doc.id && document.activeElement === box)
        carets.set(doc, { view: context.navigationId, start: box.selectionStart, end: box.selectionEnd });
    };
  }, [doc, context.navigationId]);
  const skillsRef = useRef<AgentSkillsHandle>(null);
  const update = chat.update;

  useEffect(() => { void chat.restore().catch(e => update({ error: reason(e) })); }, [chat]);
  useLayoutEffect(() => bindPageNavigation(context.navigationId ?? 'main', doc.id, request => {
    const fragment = request.fragment || request.location?.fragment;
    const range = fragment ? fragmentRange(doc.analysis, fragment) : undefined;
    if (fragment && !range) return { status: 'missing' };
    const from = range?.focus.from ?? request.range?.from ?? request.location?.anchor;
    if (from !== undefined) {
      const index = page.messages.findIndex(m => m.from - 1 <= from && from <= m.from + m.text.length);
      const node = log.current?.querySelectorAll<HTMLElement>('.agent-message')[index];
      if (!node) { source(); return null; }
      bottom.current = false;
      node.scrollIntoView({ block: 'center' });
      node.animate([{ backgroundColor: 'var(--agent-tint)' }, { backgroundColor: 'transparent' }], { duration: 1250 });
    }
    return { status: 'opened', location: { viewId: context.navigationId ?? 'main', path: doc.id, fragment, anchor: from } };
  }), [doc, context, page, source]);

  const choose = (nextAccount: string) => {
    update({ account: nextAccount, error: '' });
    setModels([]);
  };

  useEffect(() => {
    let alive = true;
    if (host) void host.accounts().then(list => {
      if (!alive) return;
      setAccounts(list);
      if (!list.some(a => a.id === account)) {
        if (!account && list[0]?.id === 'codex-plus') choose(list[0].id);
        else if (!account && list.length === 1) choose(list[0].id);
        else if (account) choose('');
      }
    }).catch(e => { if (alive) update({ error: reason(e) }); });
    return () => { alive = false; };
  }, [generation, host, account]);

  useEffect(() => {
    if (!host || !selected?.enabled || pending) return;
    let alive = true;
    void host.models(account).then(list => {
      if (!alive || chat.snapshot().account !== account) return;
      setModels(list);
      const current = list.find(m => m.id === chat.snapshot().model);
      if (!current) update({ model: list[0]?.id || '', effort: '' });
      else if (chat.snapshot().effort && !current.efforts.includes(chat.snapshot().effort)) update({ effort: '' });
      if (!list.length) update({ error: selected.kind === 'plus' ? '请在 codex-plus 启用对应服务、读取模型并保存，然后刷新服务。' : '当前账号没有可用模型。' });
    }).catch(e => { if (alive) update({ error: reason(e) }); });
    return () => { alive = false; };
  }, [account, selected?.enabled, generation, host]);

  useLayoutEffect(() => {
    const root = log.current!;
    if (bottom.current) root.scrollTop = root.scrollHeight;
    const observer = new ResizeObserver(() => { if (bottom.current) root.scrollTop = root.scrollHeight; });
    observer.observe(root.firstElementChild!);
    return () => observer.disconnect();
  }, [partial, pending, page.messages.length]);

  useLayoutEffect(() => {
    if (input.current) {
      input.current.style.height = 'auto';
      input.current.style.height = input.current.scrollHeight + 'px';
    }
  }, [draft]);

  const action = async (fn: () => Promise<void>) => {
    setBusy(true); update({ error: '' });
    try { await fn(); refresh(n => n + 1); } catch (e) { update({ error: reason(e) }); }
    finally { setBusy(false); }
  };

  const pin = (p: Pin) => {
    if (!p.text.trim() || p.text.length > 60000) { update({ error: '请选择非空且不超过 60000 字符的内容。' }); return; }
    if (!pins.some(other => same(other, p))) update({ pins: [...pins, p], error: '' });
    show(undefined);
  };

  const scrollToBottom = () => {
    const root = log.current;
    if (!root) return;
    bottom.current = true;
    setScrolledUp(false);
    root.scrollTo({ top: root.scrollHeight, behavior: 'smooth' });
  };

  const canSend = host && selected?.enabled && models.some(m => m.id === model) && draft.trim() && !page.error && !busy && !pending && !state.uploading;
  const send = () => { if (canSend) { openSkills(false); bottom.current = true; setScrolledUp(false); void chat.send(); } };
  const currentModel = models.find(m => m.id === model);
  const efforts = currentModel?.efforts ?? [];
  const hasPinsBar = pins.length > 0 || !!candidate;
  const previewIsCandidate = !!preview && !!candidate && same(preview, candidate) && !pins.some(p => same(p, candidate));
  const hasFootMeta = Boolean(state.uploading || compacting || compressed > 0 || state.usedSkills.length > 0 || state.skillWarning || pins.length > 0);

  return <section className="agent-page" data-agent-page={page.id}>
    <div className="agent-log" ref={log} onScroll={e => {
      const el = e.currentTarget;
      const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
      bottom.current = gap < 64;
      setScrolledUp(gap > 160);
    }}><div className="agent-column agent-log-inner">
      {!page.messages.length && !page.error && !pending && !partial && <div className="agent-empty">
        <div className="agent-empty-badge" aria-hidden="true"><Icon name="sparkles" size={26} /></div>
        <h2>从一个问题开始</h2>
        <p>在旁侧笔记中选中文字并固定上下文，或输入 @ 调用学习技能。</p>
      </div>}
      {page.messages.map(message => <Message key={message.id} message={message} doc={doc} context={context} />)}
      {pending && !partial && <article className="agent-turn-live is-streaming">
        <div className="agent-byline">
          <span className="agent-avatar" aria-hidden="true"><Icon name="sparkles" size={13} /></span>
          <span>助手</span>
        </div>
        <div className="agent-thinking"><LoadingIndicator compact label={compacting ? '正在压缩早期对话' : '正在生成回答'} /></div>
      </article>}
      {partial && <article className={`agent-turn-live ${pending ? 'is-streaming' : 'is-partial'}`}>
        <div className="agent-byline">
          <span className={`agent-avatar${pending ? '' : ' is-warn'}`} aria-hidden="true">
            <Icon name={pending ? 'sparkles' : 'triangle-alert'} size={13} />
          </span>
          <span>{pending ? '助手' : '未完成的回答'}</span>
        </div>
        <div className="agent-raw">{partial}</div>
        {pending ? <div className="agent-stream-tail"><LoadingIndicator size="inline" label="正在生成回答" /></div> : (
          <div className="agent-msg-actions is-visible">
            <button type="button" className="agent-action-btn" title="复制未完成的回答" onClick={async () => {
              await navigator.clipboard.writeText(partial);
              setCopiedPartial(true);
              window.setTimeout(() => setCopiedPartial(false), 1400);
            }}>
              <Icon name={copiedPartial ? 'check' : 'copy'} size={13} />
              <span>{copiedPartial ? '已复制' : '复制内容'}</span>
            </button>
          </div>
        )}
      </article>}
    </div></div>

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
          <button type="button" className="agent-icon-btn" aria-label="关闭提示" onClick={() => update({ error: '' })}><Icon name="x" size={14} /></button>
        </div>}
        {host && !page.error && <>
          {(managing || !accounts.length) && <div className="agent-accounts">
            <div className="agent-accounts-head">
              <div className="agent-accounts-title">
                <strong>{accounts.length ? '模型服务与账号' : '连接模型服务'}</strong>
                {selected?.kind === 'plus' && <span>{selected.id === 'codex-plus'
                  ? '使用 codex-plus 订阅池，按 Codex 计量。' : '使用 codex-plus 外部服务，可能单独计费。'}</span>}
                {!accounts.length && <span>登录后即可开始对话，凭据仅保存在本机。</span>}
              </div>
              {accounts.length > 0 && <button type="button" className="agent-icon-btn" aria-label="关闭账号管理" title="关闭" onClick={() => manage(false)}><Icon name="x" size={16} /></button>}
            </div>
            <div className="agent-accounts-actions">
              <button type="button" disabled={busy || !!pending} onClick={() => { setModels([]); update({ error: '' }); refresh(n => n + 1); }}>
                <Icon name="refresh-cw" size={14} /><span>刷新服务</span>
              </button>
              <button type="button" disabled={busy || !!pending} onClick={() => action(() => host.login())}>Continue with ChatGPT</button>
              {selected?.kind === 'plan' && <button type="button" disabled={busy || !!pending} onClick={() => action(() => host.login(account))}>重新授权</button>}
              {selected && selected.kind !== 'plus' && <button type="button" className="is-danger" disabled={busy || !!pending} onClick={() => action(() => host.remove(account))}>移除账号</button>}
              <button type="button" disabled={busy || !!pending} onClick={() => action(() => host.importFile())}>导入 auth.json 或服务配置</button>
            </div>
            {busy && <div className="agent-accounts-busy"><LoadingIndicator size="inline" label="等待系统窗口操作" /><span>请在系统窗口中完成操作</span></div>}
          </div>}
          {selected?.kind === 'codex' && <div className="agent-banner is-info">
            <Icon name="info" size={15} /><span>独立 Codex 运行时可能附加工具和协作指令。</span>
          </div>}
          {selected && !selected.enabled && <div className="agent-banner is-error">
            <Icon name="triangle-alert" size={15} /><span>该账号未获订阅权限或无法读取，请检查授权。</span>
          </div>}
          {preview && <div className="agent-preview">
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
          {skillsOpen && !pending && <AgentSkills ref={skillsRef} host={host} draft={draft} auto={state.autoSkill}
            onAuto={autoSkill => update({ autoSkill })} close={() => openSkills(false)}
            onInsert={next => { update({ draft: next }); openSkills(false); input.current?.focus(); }} />}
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
            <textarea ref={input} rows={1} placeholder="输入问题，@ 选择技能，Shift + Enter 换行" value={draft} readOnly={!!pending || state.uploading}
              onPaste={e => {
                const files = Array.from(e.clipboardData.files).filter(file => file.type.startsWith('image/'));
                if (!files.length) return;
                e.preventDefault();
                e.stopPropagation();
                openSkills(false);
                const box = e.currentTarget;
                void chat.paste(files, box.selectionStart, box.selectionEnd).then(position => {
                  if (position !== undefined) requestAnimationFrame(() => {
                    if (box === input.current && box.value === chat.snapshot().draft) box.setSelectionRange(position, position);
                  });
                });
              }}
              onChange={e => { update({ draft: e.target.value }); openSkills(skillQuery(e.target.value) !== undefined); }}
              onKeyDown={e => {
                e.stopPropagation();
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Escape') { openSkills(false); return; }
                if (skillsOpen && skillQuery(draft) !== undefined) {
                  if (e.key === 'ArrowDown') { e.preventDefault(); skillsRef.current?.move(1); return; }
                  if (e.key === 'ArrowUp') { e.preventDefault(); skillsRef.current?.move(-1); return; }
                  if ((e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) && skillsRef.current?.pick()) { e.preventDefault(); return; }
                }
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
              }} />
            <div className="agent-tools">
              <button type="button" className={`agent-tool-pill${state.autoSkill ? ' is-auto' : ''}`} title="选择学习技能"
                aria-expanded={skillsOpen} disabled={!!pending || state.uploading} onClick={() => openSkills(!skillsOpen)}>
                {state.autoSkill ? '@ 自动' : '@ 技能'}
              </button>
              <button type="button" className={`agent-icon-btn${managing ? ' is-active' : ''}`} title="管理账号"
                aria-expanded={managing} onClick={() => manage(!managing)}>
                <Icon name="settings" size={16} />
              </button>
              <span className="agent-tools-sep" aria-hidden="true" />
              <span className="agent-select-wrap is-account">
                <select aria-label="账号" disabled={busy || !!pending} value={account} onChange={e => choose(e.target.value)}>
                  <option value="">选择账号</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
                </select>
                <Icon name="chevron-down" size={14} className="agent-select-chevron" />
              </span>
              <span className="agent-select-wrap is-model">
                <select aria-label="模型" disabled={!!pending || !models.length} value={model} onChange={e => update({ model: e.target.value, effort: '' })}>
                  {!models.length && <option value="">模型</option>}{models.map(m => <option key={m.id} value={m.id}>{m.label ?? m.id}</option>)}
                </select>
                <Icon name="chevron-down" size={14} className="agent-select-chevron" />
              </span>
              {efforts.length > 0 && <span className="agent-select-wrap is-compact">
                <select aria-label="推理强度" disabled={!!pending} value={effort} onChange={e => update({ effort: e.target.value })}>
                  <option value="">默认推理</option>{efforts.map(e => <option key={e}>{e}</option>)}
                </select>
                <Icon name="chevron-down" size={14} className="agent-select-chevron" />
              </span>}
              {currentModel?.verbosity && <span className="agent-select-wrap is-compact">
                <select aria-label="回答详略" disabled={!!pending} value={state.verbosity} onChange={e => update({ verbosity: e.target.value })}>
                  <option value="low">简洁</option><option value="medium">适中</option><option value="high">详细</option>
                </select>
                <Icon name="chevron-down" size={14} className="agent-select-chevron" />
              </span>}
              {pending
                ? <button type="button" className="agent-send is-stop" title="停止生成" onClick={chat.stop}><Icon name="stop" size={16} /></button>
                : <button type="button" className="agent-send" title="发送" disabled={!canSend} onClick={send}><Icon name="arrow-up" size={18} /></button>}
            </div>
          </div>
        </>}
        <div className="agent-foot">
          <button type="button" className="agent-source-btn" onClick={source}><Icon name="code" size={14} /><span>源码模式</span></button>
          {hasFootMeta && <div className="agent-foot-meta">
            {state.uploading && <span className="agent-meta-pill" role="status"><LoadingIndicator size="inline" label="正在保存图片" /><span>正在保存图片…</span></span>}
            {compacting
              ? <span className="agent-meta-pill" role="status"><LoadingIndicator size="inline" label="正在压缩早期对话" /><span>正在压缩早期对话…</span></span>
              : compressed > 0 ? <span className="agent-meta-pill" title="完整对话仍保存在本页">上次已压缩前 {compressed} 条消息</span> : null}
            {state.usedSkills.length > 0 && <span className="agent-meta-pill is-accent">上轮使用 {state.usedSkills.map(s => '@' + s).join(' ')}</span>}
            {state.skillWarning && <span className="agent-meta-pill is-warn">{state.skillWarning}</span>}
            {pins.length > 0 && <span className="agent-meta-pill">已固定 {pins.length} 项</span>}
          </div>}
        </div>
      </div>
    </div>
  </section>;
}
