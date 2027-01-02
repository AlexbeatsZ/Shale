import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { AgentQuota, AgentUsage } from '../../../desktop/src/agentTypes';
import { bindLinkActions } from '../lib/linkHotkeys';
import { useStore } from '../lib/store';
import Icon from './Icon';
import LoadingIndicator from './LoadingIndicator';
import { AgentAccountManagerModal } from './AgentAccountManager';
import '../styles/agent-usage.css';

export function UsagePopover({ label, trigger, children, refresh, panelClass }: {
  label: string; trigger: ReactNode; children: ReactNode | ((close: () => void) => ReactNode); refresh?: () => void; panelClass?: string;
}) {
  const footer = !!(refresh || panelClass);
  const [state, show] = useState<'closed' | 'hover' | 'open'>('closed');
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<number>();
  const visible = state !== 'closed';
  const clear = () => window.clearTimeout(timer.current);
  const leave = () => {
    clear();
    timer.current = window.setTimeout(() => show(s => s === 'hover' ? 'closed' : s), 150);
  };
  useEffect(() => clear, []);
  useLayoutEffect(() => {
    if (!visible) return;
    const box = panel.current!, anchor = button.current!;
    const place = () => {
      const rect = anchor.getBoundingClientRect();
      const left = footer ? rect.left : rect.left + (rect.width - box.offsetWidth) / 2;
      box.style.left = Math.max(8, Math.min(left, window.innerWidth - box.offsetWidth - 8)) + 'px';
      const above = rect.top > window.innerHeight - rect.bottom;
      box.style.top = above ? 'auto' : rect.bottom + 6 + 'px';
      box.style.bottom = above ? window.innerHeight - rect.top + 6 + 'px' : 'auto';
      box.style.maxHeight = Math.max(0, (above ? rect.top : window.innerHeight - rect.bottom) - 14) + 'px';
    };
    const outside = (e: Event) => {
      if (!anchor.contains(e.target as Node) && !box.contains(e.target as Node)) show('closed');
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (box.contains(document.activeElement)) anchor.focus();
      show('closed');
    };
    const observer = new ResizeObserver(place);
    observer.observe(anchor.closest('.agent-page') ?? anchor);
    observer.observe(anchor.parentElement!);
    place();
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', place, true);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape, true);
    };
  }, [visible, footer]);
  return <>
    <button type="button" ref={button} className={footer ? 'agent-quota-button' : 'agent-context-button'}
      aria-label={label} aria-expanded={visible}
      onPointerEnter={e => {
        clear();
        if (!footer && e.pointerType === 'mouse' && state === 'closed') show('hover');
      }}
      onPointerLeave={leave}
      onClick={() => {
        clear();
        if (state === 'open') show('closed');
        else { show('open'); refresh?.(); }
      }}>{trigger}</button>
    {visible && createPortal(<div ref={panel} className={'agent-usage-panel ' + (panelClass ?? (refresh ? 'agent-quotas' : 'agent-context'))}
      aria-label={label} onPointerEnter={clear} onPointerLeave={leave}>
      {typeof children === 'function' ? children(() => show('closed')) : children}
    </div>, document.body)}
  </>;
}

const numeric = (value?: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const count = (n?: number) => numeric(n) ? Math.round(n).toLocaleString('zh-CN') : '—';
const short = (n: number) => n < 1000 ? count(n) : Math.round(n / 100) / 10 + 'k';
const percentage = (n: number) => Math.max(0, Math.min(100, n));

function sourceAlias(source: string) {
  const parts = source.split('/');
  const parent = parts.at(-2);
  return parts.slice(parent === '_Prompts' || parent === '_Memory' ? -1 : -2).join('/');
}

export function ContextUsage({ usage, viewId, tasks, leave, disabled }: {
  usage?: AgentUsage; viewId?: string; tasks?: string[]; leave?(file: string): void; disabled?: boolean;
}) {
  const context = usage && numeric(usage.used) && numeric(usage.window) && usage.window > 0 ? usage : undefined;
  const percent = context ? percentage(Math.round(context.used / context.window * 100)) : 0;
  const covered = usage?.cacheReportedInput ?? usage?.input;
  const ratio = numeric(usage?.cached) && numeric(covered) && covered > 0 && usage.cached <= covered
    ? usage.cached / covered : undefined;
  const hit = ratio === undefined ? '—' : ratio > 0 && ratio < 0.001 ? '<0.1%' : Math.round(ratio * 1000) / 10 + '%';
  return <UsagePopover label="上下文用量" trigger={
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
      <circle cx="8" cy="8" r="6" opacity=".25" />
      {!!percent && <circle cx="8" cy="8" r="6" pathLength="100" strokeDasharray={percent + ' 100'} transform="rotate(-90 8 8)" />}
    </svg>
  }>
    <strong>背景信息窗口</strong>
    {context ? <>
      <div className="agent-context-percent">{context.estimated ? '约 ' : ''}{percent}% 已用</div>
      <div title={count(context.used) + ' / ' + count(context.window)}>
        已用 {short(context.used)} 个标记，共 {short(context.window)} 个
      </div>
    </> : <div>暂无用量数据</div>}
    <section>
      <strong>会话累计</strong>
      <dl>
        <dt>输入</dt><dd>{count(usage?.input)}</dd>
        <dt>其中缓存复用</dt><dd>{count(usage?.cached)}</dd>
        <dt>缓存命中率</dt><dd>{hit}</dd>
        <dt>输出</dt><dd>{count(usage?.output)}</dd>
      </dl>
      {numeric(usage?.input) && usage.input > 0 && <div className="agent-usage-source">
        {ratio === undefined ? '模型服务未报告缓存用量。'
          : usage.cacheReportedInput !== undefined ? '仅统计有缓存数据的 ' + count(covered) + ' 个输入标记。'
          : ratio === 0 ? '模型服务尚未复用之前的输入。' : '命中率为缓存复用的输入占比。'}
      </div>}
    </section>
    {!!tasks?.length && <section>
      <strong>当前任务</strong>
      <div className="agent-source-links agent-task-links">
        {tasks.map(file => <div key={file}>
          <a href={file} title={file} ref={anchor => {
            if (!anchor || anchor.hasAttribute('data-link-hotkeys')) return;
            bindLinkActions(anchor, intent => void useStore.getState().navigate(file, { ...intent, viewId }));
          }}>{file.split('/').at(-1)}</a>
          <button type="button" title="退出任务" disabled={disabled} onClick={() => leave?.(file)}><Icon name="x" size={13} /></button>
        </div>)}
      </div>
    </section>}
    {!!usage?.sources?.length && <section>
      <strong>上轮提示词与记忆</strong>
      <div className="agent-source-links">
        {usage.sources.map(source => <a key={viewId + ':' + source} href={source} ref={anchor => {
          if (!anchor || anchor.hasAttribute('data-link-hotkeys')) return;
          bindLinkActions(anchor, intent => void useStore.getState().navigate(source, { ...intent, viewId }));
        }}>{sourceAlias(source)}</a>)}
      </div>
    </section>}
  </UsagePopover>;
}

const time = (ms?: number) => numeric(ms) && ms > 0 && ms <= 8.64e15
  ? new Date(ms).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
  : undefined;

export function AccountQuotas() {
  const [accounts, set] = useState<AgentQuota[]>([]);
  const [busy, wait] = useState(false);
  const [failed, fail] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);
  const host = window.shaleDesktop?.agent;
  if (!host?.quotas) return null;
  const refresh = async () => {
    if (busy) return;
    wait(true); fail(false);
    try {
      const next = await host.quotas();
      if (!Array.isArray(next)) throw Error();
      set(next.filter(a => a && typeof a.label === 'string' && Array.isArray(a.windows)));
    } catch { fail(true); }
    finally { wait(false); }
  };
  return <>
    <UsagePopover label="账号剩余额度" refresh={refresh} trigger={<>
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" aria-hidden="true">
        <path d="M2.8 12a6.5 6.5 0 1 1 10.4 0M8 9l3-3" />
      </svg>
      额度
    </>}>
      {close => <>
        <header>
          <strong>账号剩余额度</strong>
          <div className="agent-quotas-head-actions">
            <button
              type="button"
              className="agent-quotas-manage-btn"
              onClick={() => { close(); setManagerOpen(true); }}
            >
              管理账户
            </button>
            <button type="button" aria-label="刷新额度" onClick={refresh} disabled={busy}>
              {busy ? <LoadingIndicator size="inline" label="正在刷新额度" /> : <Icon name="refresh-cw" size={16} />}
            </button>
          </div>
        </header>
        {failed && <div role="alert">{accounts.length ? '刷新失败，显示上次结果。' : '无法获取额度，请检查模型服务。'}</div>}
        {!failed && !busy && !accounts.length && <div>暂无额度数据</div>}
        {accounts.map((account, i) => {
          const updated = time(account.updatedAt);
          const windows = account.windows.filter(w => w && typeof w.name === 'string' && numeric(w.remaining));
          return <section key={i}>
            <strong>{account.label}</strong>
            {windows.length === 0 && <div>暂无额度数据</div>}
            {windows.map((w, j) => {
              const reset = time(w.resetsAt);
              const remaining = percentage(w.remaining);
              return <div className="agent-quota-window" key={j}>
                <div><span>{w.name}</span>{reset && <small>{reset} 重置</small>}<b>{Math.round(remaining * 10) / 10}%</b></div>
                <div className="agent-quota-track"><span style={{ width: remaining + '%' }} /></div>
              </div>;
            })}
            {updated && <small>更新于 {updated}</small>}
          </section>;
        })}
      </>}
    </UsagePopover>
    <AgentAccountManagerModal open={managerOpen} onClose={() => setManagerOpen(false)} />
  </>;
}

export function AccountManagerButton() {
  const [open, setOpen] = useState(false);
  const host = window.shaleDesktop?.agent;
  if (!host) return null;
  return <>
    <button type="button" className="agent-quota-button" aria-label="账户管理" onClick={() => setOpen(true)}>
      <Icon name="sliders" size={14} />
      <span>账户管理</span>
    </button>
    <AgentAccountManagerModal open={open} onClose={() => setOpen(false)} />
  </>;
}
