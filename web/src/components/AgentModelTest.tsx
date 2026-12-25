import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { AstraCheckReply, TestOverview, TestReport, TestRequest } from '../../../desktop/src/agentModelTest';
import { UsagePopover } from './AgentUsage';
import LoadingIndicator from './LoadingIndicator';
import Icon from './Icon';
import '../styles/agent-model-test.css';

const probability = (p: number) => p > .9999 && p < 1 ? '>99.99%' : p > 0 && p < .0001 ? '<0.01%' : (p * 100).toFixed(2) + '%';
const date = (ms: number | null) => ms ? new Date(ms).toLocaleString('zh-CN', {
  month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
}) : '历史测试';
const verdicts: Record<string, string> = {
  NO_MAJORITY: '没有过半候选', INSUFFICIENT: '有效样本不足', NOT_MODEL: '数字序列异常', PARTIAL: '部分样本排名',
};

interface AstraCheckEntry {
  busy?: boolean;
  text: string;
  warn?: boolean;
  time?: string;
}

interface AstraSnapshot {
  checks: ReadonlyMap<string, AstraCheckEntry>;
  batch: { done: number; total: number } | null;
}

const astraListeners = new Set<() => void>();
let astraSnapshot: AstraSnapshot = { checks: new Map(), batch: null };

function updateAstra(next: Partial<AstraSnapshot>) {
  astraSnapshot = { ...astraSnapshot, ...next };
  for (const listener of astraListeners) listener();
}

function setAstraEntry(id: string, entry: AstraCheckEntry) {
  const checks = new Map(astraSnapshot.checks);
  checks.set(id, entry);
  updateAstra({ checks });
}

function pruneAstraEntries(ids: string[]) {
  const valid = new Set(ids);
  let changed = false;
  for (const key of astraSnapshot.checks.keys()) {
    if (!valid.has(key)) { changed = true; break; }
  }
  if (!changed) return;
  const checks = new Map<string, AstraCheckEntry>();
  for (const [key, value] of astraSnapshot.checks) {
    if (valid.has(key)) checks.set(key, value);
  }
  updateAstra({ checks });
}

function useAstraState() {
  return useSyncExternalStore(
    cb => { astraListeners.add(cb); return () => astraListeners.delete(cb); },
    () => astraSnapshot,
  );
}

function formatAstraResult(reply: AstraCheckReply): Pick<AstraCheckEntry, 'text' | 'warn'> {
  if (reply.status === 'error') {
    return { text: `Astra 快测 · ${reply.message || '请求失败'}`, warn: true };
  }
  const topP = reply.topP;
  const audio = reply.audio;
  const top = topP.status === 'ok'
    ? (topP.value === 1 ? 'top_p 1.0' : topP.value === 0.98 ? 'top_p 0.98（异常）' : `top_p ${topP.value}`)
    : `top_p 未获取（${topP.message || '无返回值'}）`;
  let sound = `请求失败（${audio.status === 'error' ? audio.message || '无返回值' : '无返回值'}）`;
  if (audio.status === 'ok') sound = `通过（HTTP ${audio.http}）`;
  if (audio.status === 'rejected') {
    sound = audio.stream ? `被拒（HTTP ${audio.http}，流内拒绝）` : `被拒（HTTP ${audio.http}）`;
  }
  return {
    text: `${top} · 1 秒静音${sound}`,
    warn: (topP.status === 'ok' && topP.value === 0.98) || audio.status === 'rejected',
  };
}

function AstraPanel({ accounts, busy }: { accounts: TestOverview['astraAccounts']; busy: boolean }) {
  const { checks, batch } = useAstraState();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const host = window.shaleDesktop!.agent!;

  if (accounts === undefined) {
    return <p>当前 codex-plus 版本暂不支持在 Shale 中运行 Astra 快测，请更新并重启 codex-plus 后刷新。</p>;
  }
  if (!accounts.length) {
    return <p>暂无已保存订阅账户，请在 codex-plus 添加账户。</p>;
  }
  const list = accounts;

  async function runOne(id: string, isBatch = false) {
    if (astraSnapshot.checks.get(id)?.busy) return;
    setAstraEntry(id, { busy: true, text: '' });
    try {
      const reply = await host.modelTest({ action: 'astraCheck', account: id, batch: isBatch });
      if (!('status' in reply)) throw Error('Astra 快测数据无效。');
      setAstraEntry(id, { ...formatAstraResult(reply), time: date(Date.now()) });
    } catch (e) {
      const msg = e instanceof Error ? e.message.replace(/^.*?Error: /, '') : '请求失败';
      setAstraEntry(id, { text: `Astra 快测 · ${msg}`, warn: true, time: date(Date.now()) });
    }
  }

  async function runBatch() {
    if (astraSnapshot.batch) return;
    const queue = list.map(a => a.id).filter(id => !astraSnapshot.checks.get(id)?.busy);
    if (!queue.length) return;
    const state = { done: 0, total: queue.length };
    updateAstra({ batch: { ...state } });
    async function worker() {
      while (queue.length && mounted.current) {
        const id = queue.shift()!;
        await runOne(id, true);
        state.done++;
        updateAstra({ batch: { ...state } });
      }
    }
    try { await Promise.all([worker(), worker()]); }
    finally { updateAstra({ batch: null }); }
  }

  return <>
    <div className="fp-line">
      <strong>全部已保存账户 · {accounts.length}</strong>
      <button type="button" className="fp-start" disabled={busy || !!batch} onClick={() => void runBatch()}
        title="测试全部已保存账户，不受 GPT-6.3 Astra 模型勾选或参与状态影响。每账户最多两次请求。">
        {batch ? `快测 ${batch.done}/${batch.total}` : `全部快测 · ${accounts.length}`}
      </button>
    </div>
    <div className="fp-astra-list">
      {accounts.map(account => {
        const entry = checks.get(account.id);
        return <div className="fp-astra-row" key={account.id}>
          <div className="fp-line">
            <span className="fp-astra-label">{account.label}</span>
            <button type="button" className="fp-astra-btn" disabled={busy || !!batch || !!entry?.busy}
              aria-label={`快测 ${account.label} 的 GPT-6.3 Astra`}
              title="快测 GPT-6.3 Astra 的 top_p 和 1 秒静音，不受模型勾选或参与状态影响"
              onClick={() => void runOne(account.id)}>
              {entry?.busy ? <LoadingIndicator size="inline" /> : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                  <path d="M14 2 4 14h7l-1 8 10-12h-7z" />
                </svg>
              )}
            </button>
          </div>
          {entry?.text && <div className="fp-astra-result" role="status" data-warn={String(!!entry.warn)} title={entry.time}>
            {entry.text}
          </div>}
        </div>;
      })}
    </div>
    <p>覆盖全部已保存账户，不受 GPT-6.3 Astra 勾选、账户池参与状态或额度保留阈值影响。每账户最多 2 次请求，结果仅为经验信号，不能证明模型身份。</p>
  </>;
}

function Results({ report }: { report: TestReport }) {
  if (report.state === 'failed') return <p role="alert">测试未完成，请在 codex-plus 检查 CLI 和评分器。</p>;
  return <>
    {report.unsaved && <p role="alert">历史写入失败，结果仅在本次运行中可用。</p>}
    {report.scoreFailed && <p role="alert">评分失败，可稍后离线重算。</p>}
    {!report.rounds && <p>旧版记录只保留了当时的结果。</p>}
    <p>Dubias 首选是库内匹配，不能证明实际模型身份。账号名称与当前额度列表一致。</p>
    {report.rows.map((row, i) => {
      const ranked = row.candidate && row.rounds.length > 0;
      const best = row.rounds[0]?.candidates[0];
      const isPartial = row.decision === 'PARTIAL' || row.rounds.some(r => r.partial);
      const label = row.state === 'skipped' ? '已跳过' : row.state === 'failed' ? '请求失败'
        : verdicts[row.decision ?? ''] ?? (row.candidate ? '旧版首选 ' + row.candidate : '未评分');
      const summaryLead = row.rounds.length === 1 && best
        ? (best.probability != null ? '库内概率 ' + probability(best.probability)
          : '部分样本（' + (row.rounds[0]?.usedProbes ?? row.valid ?? 0) + '/3 有效，未校准概率）')
        : row.hits + '/' + (row.scoredRounds || row.rounds.length) + ' 轮首选' + (isPartial ? '（含部分样本）' : '');
      const stability = isPartial ? '样本不足 3 条' : row.stable ? '排名稳定' : '排名对样本敏感';
      return <section key={i}>
        <div className="fp-line"><strong>{row.label}</strong>
          <span>{row.valid ?? '—'}/{(report.rounds ?? 1) * 3} 有效</span></div>
        <div>请求 {row.requested} · 接口报告 {row.reported.join('、') || '—'}</div>
        {ranked ? <>
          <div>指纹首选 <b>{row.candidate}</b> · {row.requested === row.candidate ? '与请求一致' : '与请求不一致'}</div>
          <details>
            <summary>{summaryLead} · {stability}</summary>
            <Ranking row={row} />
          </details>
        </> : <><b>{label}</b>{row.rounds.some(r => r.candidates.length > 0) &&
          <details><summary>各轮排名</summary><Ranking row={row} /></details>}</>}
        {row.reason && <div role="alert">{row.reason}</div>}
      </section>;
    })}
  </>;
}

function Ranking({ row }: { row: TestReport['rows'][number] }) {
  return <>{row.rounds.map((r, i) => <div key={i}>
    {row.rounds.length > 1 && <strong>第 {i + 1} 轮{r.partial ? `（${r.usedProbes ?? 0}/3 有效）` : ''}{!r.candidates.length && ' · 未评分'}</strong>}
    {r.candidates.map(c => <div className="fp-line" key={c.model}><span>{c.model}</span>
      {c.probability != null ? probability(c.probability) : c.score != null ? `分 ${c.score.toFixed(3)}` : '—'}
    </div>)}
  </div>)}</>;
}

type PanelTab = 'new' | 'astra' | 'history';

function TestPanel() {
  const [catalog, setCatalog] = useState<TestOverview>();
  const [model, setModel] = useState('');
  const [ids, select] = useState<string[]>([]);
  const [rounds, setRounds] = useState(1);
  const [effort, setEffort] = useState<'high' | 'low'>('high');
  const [report, setReport] = useState<TestReport>();
  const [tab, setTab] = useState<PanelTab>('new');
  const [busy, wait] = useState(true);
  const [error, fail] = useState('');
  const [rescored, mark] = useState(false);
  const sequence = useRef(0);
  const timer = useRef<number>();
  const host = window.shaleDesktop!.agent!;
  const sources = catalog?.sources ?? [];
  const models = [...new Set(sources.flatMap(s => s.models))];
  const available = sources.filter(s => s.models.includes(model));
  const accounts = available.filter(s => s.kind === 'account');
  const selected = available.filter(s => ids.includes(s.id));
  const count = selected.length * rounds;
  const running = report?.state === 'running';
  const entry = catalog?.history.find(h => h.jobId === report?.jobId);

  async function load(request: TestRequest, targetTab: PanelTab = 'new') {
    const seq = ++sequence.current;
    window.clearTimeout(timer.current);
    fail(''); wait(true);
    try {
      const reply = await host.modelTest(request);
      if (seq !== sequence.current) return;
      if ('sources' in reply) {
        setCatalog(reply);
        if (reply.astraAccounts) pruneAstraEntries(reply.astraAccounts.map(a => a.id));
        const all = reply.sources.flatMap(s => s.models);
        setModel(old => all.includes(old) ? old : all.includes('gpt-6.3-astra') ? 'gpt-6.3-astra' : all[0] ?? '');
        select(old => old.filter(id => reply.sources.some(s => s.id === id)));
        if (reply.running && targetTab !== 'astra') return void load({ action: 'status', jobId: reply.running }, 'history');
        if (targetTab === 'history' && reply.history.length) return void load({ action: 'status', jobId: reply.history[0].jobId }, 'history');
        if (targetTab !== 'astra') setReport(undefined);
        setTab(targetTab);
      } else if ('jobId' in reply && !('rows' in reply)) {
        return void load({ action: 'status', jobId: reply.jobId }, 'history');
      } else if ('rows' in reply) {
        setReport(reply);
        setTab('history');
        mark(request.action === 'rescore');
        if (reply.state === 'running') {
          timer.current = window.setTimeout(() => void load({ action: 'status', jobId: reply.jobId }, 'history'), 1800);
        } else if (!catalog?.history.some(h => h.jobId === reply.jobId)) {
          const next = await host.modelTest({ action: 'overview' });
          if (seq === sequence.current && 'sources' in next) {
            setCatalog(next);
            if (next.astraAccounts) pruneAstraEntries(next.astraAccounts.map(a => a.id));
          }
        }
      }
    } catch (e) {
      if (seq === sequence.current) {
        fail(e instanceof Error ? e.message.replace(/^.*?Error: /, '') : '模型测试失败，请刷新。');
        if (request.action === 'start') setCatalog(undefined);
      }
    } finally {
      if (seq === sequence.current) wait(false);
    }
  }
  useEffect(() => {
    void load({ action: 'overview' }, 'new');
    return () => { ++sequence.current; window.clearTimeout(timer.current); };
  }, []);

  return <>
    <header className="fp-line">
      <strong>模型指纹测试</strong>
      <button type="button" aria-label="刷新模型测试" disabled={busy}
        onClick={() => void load({ action: 'overview' }, tab)}>
        {busy && !running ? <LoadingIndicator size="inline" /> : <Icon name="refresh-cw" size={15} />}
      </button>
    </header>
    {error && <p role="alert">{error}</p>}
    {catalog && <>
      <div className="fp-tabs">
        <button type="button" aria-pressed={tab === 'new'} disabled={busy || running}
          onClick={() => { setTab('new'); fail(''); }}>新测试</button>
        <button type="button" aria-pressed={tab === 'astra'} disabled={busy}
          onClick={() => { setTab('astra'); fail(''); }}>Astra 快测</button>
        <button type="button" aria-pressed={tab === 'history'} disabled={busy || running}
          onClick={() => void load({ action: 'overview' }, 'history')}>
          {running ? '进行中' : '历史记录 · ' + catalog.history.length}
        </button>
      </div>
      {tab === 'astra' ? <AstraPanel accounts={catalog.astraAccounts} busy={busy} />
      : tab === 'history' ? running ? <section>
        <div className="fp-line"><strong>后台测试中</strong><span>{report.done} / {report.total}</span></div>
        <progress value={report.done ?? 0} max={report.total || 1} />
        <p>关闭面板后继续测试，请保持 codex-plus 运行。</p>
      </section> : <>
        {!!catalog.history.length && <div className="fp-line">
          <select aria-label="测试记录" value={entry?.jobId ?? ''} disabled={busy}
            onChange={e => void load({ action: 'status', jobId: e.target.value }, 'history')}>
            {!entry && <option disabled value="">选择历史记录</option>}
            {catalog.history.map(h => <option key={h.jobId} value={h.jobId}>
              {date(h.completedAt)} · {h.targetCount ?? '—'} 组 · {h.rounds ? h.rounds + ' 轮' : '旧版'} {h.effort}
            </option>)}
          </select>
          {entry?.canRescore && <button type="button" className="fp-link" disabled={busy}
            onClick={() => void load({ action: 'rescore', jobId: entry.jobId }, 'history')}>离线重算</button>}
        </div>}
        {rescored && <p>已重算，未消耗模型额度，原记录保留。</p>}
        {report ? <Results report={report} /> : <p>暂无测试记录</p>}
      </> : !models.length ? <p>暂无可测模型，请在 codex-plus 启用订阅或 API 模型。</p> : <>
        <label className="fp-line">测试模型<select value={model} onChange={e => { setModel(e.target.value); select([]); }}>
          {models.map(m => <option key={m}>{m}</option>)}
        </select></label>
        <section>
          <div className="fp-line"><strong>来源 · 已选 {selected.length} / {available.length}</strong>
            {!!accounts.length && <button type="button" className="fp-link" onClick={() =>
              select([...new Set([...ids, ...accounts.map(s => s.id)])])}>全选账号</button>}
            <button type="button" className="fp-link" onClick={() => select([])}>清空</button>
          </div>
          <div className="fp-sources">{available.map(s => <label key={s.id}>
            <input type="checkbox" checked={ids.includes(s.id)} onChange={e =>
              select(e.target.checked ? [...ids, s.id] : ids.filter(id => id !== s.id))} />
            {s.kind === 'api' ? 'API · ' + s.label : s.label}
          </label>)}</div>
        </section>
        <section className="fp-line">
          <label>轮数<select value={rounds} onChange={e => setRounds(Number(e.target.value))}>
            {Array.from({ length: 10 }, (_, i) => <option key={i}>{i + 1}</option>)}
          </select></label>
          {!!accounts.length && <label>订阅推理<select value={effort} onChange={e => setEffort(e.target.value === 'low' ? 'low' : 'high')}>
            <option value="high">高</option><option value="low">低</option>
          </select></label>}
        </section>
        <p>每个来源每轮 3 条探针，消耗所选来源的额度。订阅账号逐条检查额度，不能确认时停止。</p>
        <div className="fp-line">
          {count > 64 ? <span role="alert">来源数 × 轮数不能超过 64</span> : <span>最多 {count * 3} 条探针</span>}
          <button type="button" className="fp-start" disabled={busy || !count || count > 64}
            onClick={() => void load({ action: 'start', model, sources: selected.map(s => s.id), rounds, effort }, 'history')}>开始测试</button>
        </div>
      </>}
    </>}
  </>;
}

export default function AgentModelTest() {
  if (!window.shaleDesktop?.agent?.modelTest) return null;
  return <UsagePopover label="模型指纹测试" panelClass="agent-model-test" trigger={<>
    <svg width="14" height="14" viewBox="0 0 16 16" stroke="currentColor" fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5.5 1.75h5M6.5 2v4l-4 6.1Q1.4 14 3.6 14h8.8q2.2 0 1.1-1.9L9.5 6V2M4.5 9.5h7" />
    </svg>测试
  </>}><TestPanel /></UsagePopover>;
}
