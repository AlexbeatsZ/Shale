import { useEffect, useRef, useState } from 'react';
import type { TestOverview, TestReport, TestRequest } from '../../../desktop/src/agentModelTest';
import { UsagePopover } from './AgentUsage';
import LoadingIndicator from './LoadingIndicator';
import Icon from './Icon';
import '../styles/agent-model-test.css';

const probability = (p: number) => p > .9999 && p < 1 ? '>99.99%' : p > 0 && p < .0001 ? '<0.01%' : (p * 100).toFixed(2) + '%';
const date = (ms: number | null) => ms ? new Date(ms).toLocaleString('zh-CN', {
  month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
}) : '历史测试';
const verdicts: Record<string, string> = {
  NO_MAJORITY: '没有过半候选', INSUFFICIENT: '有效样本不足', NOT_MODEL: '数字序列异常',
};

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
      const label = row.state === 'skipped' ? '已跳过' : row.state === 'failed' ? '请求失败'
        : verdicts[row.decision ?? ''] ?? (row.candidate ? '旧版首选 ' + row.candidate : '未评分');
      return <section key={i}>
        <div className="fp-line"><strong>{row.label}</strong>
          <span>{row.valid ?? '—'}/{(report.rounds ?? 1) * 3} 有效</span></div>
        <div>请求 {row.requested} · 接口报告 {row.reported.join('、') || '—'}</div>
        {ranked ? <>
          <div>指纹首选 <b>{row.candidate}</b> · {row.requested === row.candidate ? '与请求一致' : '与请求不一致'}</div>
          <details>
            <summary>{row.rounds.length === 1 && best ? '库内概率 ' + probability(best.probability)
              : row.hits + '/' + row.rounds.length + ' 轮首选'} · {row.stable ? '排名稳定' : '排名对样本敏感'}</summary>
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
    {row.rounds.length > 1 && <strong>第 {i + 1} 轮{!r.candidates.length && ' · 未评分'}</strong>}
    {r.candidates.map(c => <div className="fp-line" key={c.model}><span>{c.model}</span>{probability(c.probability)}</div>)}
  </div>)}</>;
}

function TestPanel() {
  const [catalog, setCatalog] = useState<TestOverview>();
  const [model, setModel] = useState('');
  const [ids, select] = useState<string[]>([]);
  const [rounds, setRounds] = useState(1);
  const [effort, setEffort] = useState<'high' | 'low'>('high');
  const [report, setReport] = useState<TestReport>();
  const [history, showHistory] = useState(false);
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

  async function load(request: TestRequest, openHistory = false) {
    const seq = ++sequence.current;
    window.clearTimeout(timer.current);
    fail(''); wait(true);
    try {
      const reply = await host.modelTest(request);
      if (seq !== sequence.current) return;
      if ('sources' in reply) {
        setCatalog(reply);
        const all = reply.sources.flatMap(s => s.models);
        setModel(old => all.includes(old) ? old : all.includes('gpt-6.3-astra') ? 'gpt-6.3-astra' : all[0] ?? '');
        select(old => old.filter(id => reply.sources.some(s => s.id === id)));
        if (reply.running) return void load({ action: 'status', jobId: reply.running });
        if (openHistory && reply.history.length) return void load({ action: 'status', jobId: reply.history[0].jobId });
        setReport(undefined);
        showHistory(openHistory);
      } else if (!('rows' in reply)) {
        return void load({ action: 'status', jobId: reply.jobId });
      } else {
        setReport(reply);
        showHistory(true);
        mark(request.action === 'rescore');
        if (reply.state === 'running') {
          timer.current = window.setTimeout(() => void load({ action: 'status', jobId: reply.jobId }), 1800);
        } else if (!catalog?.history.some(h => h.jobId === reply.jobId)) {
          const next = await host.modelTest({ action: 'overview' });
          if (seq === sequence.current && 'sources' in next) setCatalog(next);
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
    void load({ action: 'overview' });
    return () => { ++sequence.current; window.clearTimeout(timer.current); };
  }, []);

  return <>
    <header className="fp-line">
      <strong>模型指纹测试</strong>
      <button type="button" aria-label="刷新模型测试" disabled={busy}
        onClick={() => void load({ action: 'overview' }, history)}>
        {busy && !running ? <LoadingIndicator size="inline" /> : <Icon name="refresh-cw" size={15} />}
      </button>
    </header>
    {error && <p role="alert">{error}</p>}
    {catalog && <>
      <div className="fp-tabs">
        <button type="button" aria-pressed={!history} disabled={busy || running}
          onClick={() => { showHistory(false); fail(''); }}>新测试</button>
        <button type="button" aria-pressed={history} disabled={busy || running}
          onClick={() => void load({ action: 'overview' }, true)}>
          {running ? '进行中' : '历史记录 · ' + catalog.history.length}
        </button>
      </div>
      {history ? running ? <section>
        <div className="fp-line"><strong>后台测试中</strong><span>{report.done} / {report.total}</span></div>
        <progress value={report.done ?? 0} max={report.total || 1} />
        <p>关闭面板后继续测试，请保持 codex-plus 运行。</p>
      </section> : <>
        {!!catalog.history.length && <div className="fp-line">
          <select aria-label="测试记录" value={entry?.jobId ?? ''} disabled={busy}
            onChange={e => void load({ action: 'status', jobId: e.target.value })}>
            {!entry && <option disabled value="">选择历史记录</option>}
            {catalog.history.map(h => <option key={h.jobId} value={h.jobId}>
              {date(h.completedAt)} · {h.targetCount ?? '—'} 组 · {h.rounds ? h.rounds + ' 轮' : '旧版'} {h.effort}
            </option>)}
          </select>
          {entry?.canRescore && <button type="button" className="fp-link" disabled={busy}
            onClick={() => void load({ action: 'rescore', jobId: entry.jobId })}>离线重算</button>}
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
            onClick={() => void load({ action: 'start', model, sources: selected.map(s => s.id), rounds, effort })}>开始测试</button>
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
