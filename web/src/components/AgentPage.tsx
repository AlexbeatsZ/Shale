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
import { AgentSkills, skillQuery } from './AgentSkills';
import '../styles/agent-page.css';

function Message({ message, context, doc }: { message: AgentMessage; context: RenderContext; doc: DocumentSession }) {
  const host = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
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
  return <article className={'agent-message ' + message.role}>
    <div className="agent-byline">{message.role === 'user' ? '我' : '助手'}
      <button title="复制消息引用" onClick={async () => {
        await navigator.clipboard.writeText('[[^' + message.id + ']]'); setCopied(true); setTimeout(() => setCopied(false), 1300);
      }}>{copied ? '已复制' : <Icon name="copy" size={14} />}</button>
    </div>
    <div ref={host} />
  </article>;
}
function useCandidate() {
  const [candidate, set] = useState<Pin>();
  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = capturePin();
        if (next) set(next);
      });
    };
    const clear = () => set(undefined);
    const unsub = subscribeActiveNavigation(update);
    const events = ['selectionchange', 'pointerup', 'keyup', 'focusin'];
    events.forEach(event => document.addEventListener(event, update));
    window.addEventListener('vault-changed', clear);
    update();
    return () => {
      cancelAnimationFrame(frame); unsub(); window.removeEventListener('vault-changed', clear);
      events.forEach(event => document.removeEventListener(event, update));
    };
  }, []);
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
  const focused = useCandidate();
  const candidate = useMemo(() => {
    if (!focused || !focused.selection || !pins.some(p => same(p, focused))) return focused;
    const note = documents.get(focused.path);
    if (!note || note.snapshot.version !== focused.version) return;
    return { ...focused, selection: false, text: note.snapshot.text, label: focused.path.split('/').at(-1)! };
  }, [focused, pins]);
  const selected = accounts.find(a => a.id === account);
  const log = useRef<HTMLDivElement>(null), bottom = useRef(true);
  const input = useRef<HTMLTextAreaElement>(null);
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
  const choose = (account: string) => {
    update({ account, error: '' });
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
  }, [partial, page.messages.length]);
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
  const canSend = host && selected?.enabled && models.some(m => m.id === model) && draft.trim() && !page.error && !busy && !pending && !state.uploading;
  const send = () => { if (canSend) { openSkills(false); bottom.current = true; void chat.send(); } };
  const efforts = models.find(m => m.id === model)?.efforts ?? [];
  return <section className="agent-page" data-agent-page={page.id}>
    <div className="agent-log" ref={log} onScroll={e => {
      const el = e.currentTarget;
      bottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
    }}><div className="agent-column">
      {!page.messages.length && !page.error && <div className="agent-empty">
        <Icon name="quote" size={27} /><h2>从一个问题开始</h2>
        <p>在另一页选中文字，点图钉加入讨论。</p>
      </div>}
      {page.messages.map(message => <Message key={message.id} message={message} doc={doc} context={context} />)}
      {partial && <article className="agent-message"><div className="agent-byline">{pending ? '助手' : '未完成的回答'}</div>
        <div className="agent-raw">{partial}</div></article>}
    </div></div>
    <div className="agent-column agent-bottom">
      {page.error && <p role="alert">{page.error}</p>}
      {!host && <p>可在桌面端继续对话。</p>}
      {error && <p role="alert">{error}</p>}
      {host && !page.error && <>
        {(managing || !accounts.length) && <div className="agent-accounts">
          <button disabled={busy || !!pending} onClick={() => { setModels([]); update({ error: '' }); refresh(n => n + 1); }}>刷新服务</button>
          <button disabled={busy || !!pending} onClick={() => action(() => host.login())}>Continue with ChatGPT</button>
          <button disabled={busy || !!pending} onClick={() => action(() => host.importFile())}>导入 auth.json 或服务配置</button>
          {selected?.kind === 'plan' && <button disabled={busy || !!pending} onClick={() => action(() => host.login(account))}>重新授权</button>}
          {selected && selected.kind !== 'plus' && <button disabled={busy || !!pending} onClick={() => action(() => host.remove(account))}>移除账号</button>}
          {selected?.kind === 'plus' && <span>{selected.id === 'codex-plus'
            ? '使用 codex-plus 订阅池，按 Codex 计量。' : '使用 codex-plus 外部服务，可能单独计费。'}</span>}
          {busy && <span>请在系统窗口中完成操作</span>}
        </div>}
        {selected?.kind === 'codex' && <p>独立 Codex 运行时可能附加工具和协作指令。</p>}
        {selected && !selected.enabled && <p>该账号未获订阅权限或无法读取，请检查授权。</p>}
        {preview && <div className="agent-preview"><strong>{preview.path}</strong><button onClick={() => show(undefined)}>关闭</button>
          <div className="agent-raw">{preview.text}</div></div>}
        {skillsOpen && !pending && <AgentSkills host={host} draft={draft} auto={state.autoSkill}
          onAuto={autoSkill => update({ autoSkill })} close={() => openSkills(false)}
          onInsert={next => { update({ draft: next }); openSkills(false); input.current?.focus(); }} />}
        <div className="agent-box">
          <div className="agent-pins">
            {pins.map((p, i) => <span key={i} className="agent-chip fixed">
              <button title={p.path} onClick={() => show(p)}>{p.label}</button>
              <button disabled={!!pending} title="移除上下文" onClick={() => { show(undefined); update({ pins: pins.filter(other => other !== p) }); }}><Icon name="x" size={14} /></button>
            </span>)}
            {candidate && <span className="agent-chip">
              <button title={candidate.path} onClick={() => show(candidate)}>{candidate.label}</button>
              <button title="固定到上下文" disabled={!!pending || pins.some(p => same(p, candidate))} onMouseDown={e => e.preventDefault()} onClick={() => pin(candidate)}><Icon name="agent-pin" size={15} /></button>
            </span>}
          </div>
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
            onChange={e => { update({ draft: e.target.value }); openSkills(skillQuery(e.target.value) !== undefined); }} onKeyDown={e => {
              e.stopPropagation();
              if (e.key === 'Escape') openSkills(false);
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); send(); }
            }} />
          <div className="agent-tools">
            <button title="选择学习技能" aria-expanded={skillsOpen} disabled={!!pending || state.uploading} onClick={() => openSkills(!skillsOpen)}>
              {state.autoSkill ? '@ 自动' : '@ 技能'}
            </button>
            <button title="管理账号" onClick={() => manage(!managing)}><Icon name="settings" /></button>
            <select aria-label="账号" disabled={busy || !!pending} value={account} onChange={e => choose(e.target.value)}>
              <option value="">选择账号</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
            <select aria-label="模型" disabled={!!pending || !models.length} value={model} onChange={e => update({ model: e.target.value, effort: '' })}>
              {!models.length && <option value="">模型</option>}{models.map(m => <option key={m.id} value={m.id}>{m.label ?? m.id}</option>)}
            </select>
            {efforts.length > 0 && <select aria-label="推理强度" disabled={!!pending} value={effort} onChange={e => update({ effort: e.target.value })}>
              <option value="">默认推理</option>{efforts.map(e => <option key={e}>{e}</option>)}
            </select>}
            {models.find(m => m.id === model)?.verbosity && <select aria-label="回答详略" disabled={!!pending}
              value={state.verbosity} onChange={e => update({ verbosity: e.target.value })}>
              <option value="low">简洁</option><option value="medium">适中</option><option value="high">详细</option>
            </select>}
            {pending ? <button className="agent-send" title="停止生成" onClick={chat.stop}>■</button>
              : <button className="agent-send" title="发送" disabled={!canSend} onClick={send}><Icon name="arrow-right" size={20} style={{ transform: 'rotate(-90deg)' }} /></button>}
          </div>
        </div>
      </>}
      <div className="agent-foot"><button onClick={source}><Icon name="code" size={14} />源码模式</button>
        {state.uploading && <span role="status">正在保存图片…</span>}
        {compacting ? <span role="status">正在压缩早期对话…</span> : compressed > 0
          ? <span title="完整对话仍保存在本页">上次已压缩前 {compressed} 条消息</span> : null}
        {state.usedSkills.length > 0 && <span>上轮使用 {state.usedSkills.map(s => '@' + s).join(' ')}</span>}
        {state.skillWarning && <span>{state.skillWarning}</span>}
        {pins.length > 0 && <span>已固定 {pins.length} 项</span>}</div>
    </div>
  </section>;
}
