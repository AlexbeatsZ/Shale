import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ChangeSet, MapMode } from '@codemirror/state';
import { boxedEquations, equationLabel, extractMetadata, unboxEquation, type DocumentSession, type Equation, type MarkdownModel } from '@shale/markdown-core';
import { documents } from '../lib/documents';
import { copySourceContentReference, isCurrentSourceModel } from '../lib/contentReferenceCommands';
import { mathConfigurationRevision, mathDefinitionContext, renderMath, subscribeMathConfiguration } from '../lib/mathjax';
import { useStore } from '../lib/store';
import type { VirtualReadingSession } from '../lib/virtualReading';
import Icon from './Icon';
import LoadingIndicator from './LoadingIndicator';
import { RememberedDetails } from '../lib/sidebarPanelState';
import '../styles/boxed-equations.css';

type Source = { path: string; title: string; missing?: boolean };
type EquationRow = { equation: Equation; identity: number };
type Loaded = { session?: DocumentSession; model?: MarkdownModel; entries?: EquationRow[]; error?: string };
const markdown = /\.(md|markdown)$/i;
const noSubscription = () => () => {};

/** Leases belong to the open panel; unread chapters use the same registry as mounted chapters. */
function useSourceSessions(sources: readonly Source[], scope: string) {
  const [state, setState] = useState<{ scope: string; values: ReadonlyMap<string, Loaded> }>({ scope, values: new Map() });
  const paths = sources.map(source => source.path), identity = JSON.stringify([scope, paths]);
  useEffect(() => {
    let cancelled = false, cursor = 0;
    const releases: (() => void)[] = [], subscriptions: (() => void)[] = [];
    const values = new Map<string, Loaded>();
    const publish = () => { if (!cancelled) setState({ scope, values: new Map(values) }); };
    publish();
    const worker = async () => {
      while (!cancelled && cursor < sources.length) {
        const source = sources[cursor++];
        if (source.missing) { values.set(source.path, { error: '来源文件已不存在' }); publish(); continue; }
        try {
          const lease = await documents.acquire(source.path);
          if (cancelled) { lease.release(); return; }
          releases.push(lease.release);
          const session = lease.session;
          let length = session.snapshot.text.length, nextIdentity = 0;
          let identities = new Map<number, number>();
          const refresh = () => {
            const model = session.analysis;
            const entries = boxedEquations(model).map(equation => ({ equation,
              identity: identities.get(equation.from) ?? nextIdentity++ }));
            identities = new Map(entries.map(({ equation, identity }) => [equation.from, identity]));
            values.set(source.path, { session, model, entries }); publish();
          };
          // Follow exact Session edits so equal TeX and newly created IDs do
          // not swap rows or remount previews when preceding prose changes.
          subscriptions.push(session.subscribeChanges(edits => {
            const changes = ChangeSet.of(edits, length), mapped = new Map<number, number>();
            for (const [from, identity] of identities) {
              const position = changes.mapPos(from, 1, MapMode.TrackAfter);
              if (position !== null) mapped.set(position, identity);
            }
            identities = mapped; length = changes.newLength;
          }), session.subscribe(refresh));
          refresh();
        } catch (error) { values.set(source.path, { error: error instanceof Error ? error.message : String(error) }); publish(); }
      }
    };
    for (let index = 0; index < Math.min(3, sources.length); index++) void worker();
    return () => { cancelled = true; subscriptions.forEach(stop => stop()); releases.forEach(release => release()); };
  }, [identity]);
  return state.scope === scope ? state.values : new Map<string, Loaded>();
}

function EquationPreview({ equation, model, path }: { equation: Equation; model: MarkdownModel; path: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false), [width, setWidth] = useState(0), [error, setError] = useState('');
  const revision = useSyncExternalStore(subscribeMathConfiguration, mathConfigurationRevision);
  const definitions = mathDefinitionContext(model, equation.from);
  const definitionKey = JSON.stringify(definitions);
  useEffect(() => {
    const element = host.current!;
    const intersection = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setVisible(true);
    }, { rootMargin: '120px' });
    intersection.observe(element);
    const resize = new ResizeObserver(() => setWidth(Math.round(element.clientWidth)));
    resize.observe(element);
    return () => { intersection.disconnect(); resize.disconnect(); };
  }, []);
  useEffect(() => {
    if (!visible || !host.current || !width) return;
    const controller = new AbortController(); setError('');
    void renderMath(host.current, equation.tex, true, controller.signal, { sourcePath: path, definitions, container: host.current })
      .catch(error => { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : String(error)); });
    return () => controller.abort();
  }, [visible, width, equation.tex, definitionKey, path, revision]);
  return <><div ref={host} className="boxed-equation-preview" aria-label="公式预览" />{error && <p className="boxed-equation-status" role="alert">公式预览失败：{error}</p>}</>;
}

function EquationEntry({ session, equation, model, viewId, reader }: {
  session: DocumentSession; equation: Equation; model: MarkdownModel; viewId: string; reader?: VirtualReadingSession;
}) {
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const issue = session.snapshot.conflict ? '原笔记存在版本冲突，请先完成审阅'
    : session.snapshot.locked ? '原笔记正在移动，暂时不能创建引用'
      : equation.ambiguous ? '公式 ID 重复，请先修复'
        : !equation.referenceable ? '公式需要独占正文行才能创建引用' : '';
  const report = (message: string) => { if (alive.current) setMessage(message); useStore.getState().notify(message); };
  const navigate = () => {
    if (!isCurrentSourceModel(session, model)) { report('来源文档已改变，请在更新后的列表中重试'); return; }
    if (reader) {
      const line = model.text.slice(0, equation.from).split('\n').length - 1;
      reader.go({ path: session.id, line });
    } else void useStore.getState().navigate(session.id, { viewId, range: { from: equation.from, to: equation.to }, text: model.text.slice(equation.from, equation.to) })
      .catch(error => report(String(error)));
  };
  const copy = async (embed: boolean) => {
    if (busy) return;
    setBusy(true); setMessage('');
    try {
      await copySourceContentReference({ session, model, range: { from: equation.from, to: equation.to }, kind: 'equation' }, embed);
      report(embed ? '已复制显式引用' : '已复制隐式引用');
    } catch (error) { report('复制公式引用失败：' + (error instanceof Error ? error.message : String(error))); }
    finally { if (alive.current) setBusy(false); }
  };
  const unbox = async () => {
    if (busy) return;
    setBusy(true); setMessage('');
    try {
      if (!isCurrentSourceModel(session, model) || session.snapshot.conflict || session.snapshot.locked)
        throw new Error('来源文档已变化或存在冲突，请刷新后重试');
      const changes = unboxEquation(model, equation.from);
      if (changes.length) session.edit(session.snapshot.version, changes, 'input.unbox');
      await session.save();
      report('已解除全部 boxed');
    } catch (error) { report('解除 boxed 失败：' + (error instanceof Error ? error.message : String(error))); }
    finally { if (alive.current) setBusy(false); }
  };
  return <article className="boxed-equation-entry" data-equation-from={equation.from} data-equation-id={equation.id ?? ''} aria-label={equationLabel(equation) ? `Eq. ${equationLabel(equation)}` : 'Eq. 未编号'}>
    <div className="boxed-equation-heading"><strong>{equationLabel(equation) ? `Eq. ${equationLabel(equation)}` : 'Eq. 未编号'}</strong></div>
    <EquationPreview equation={equation} model={model} path={session.id} />
    <div className="boxed-equation-actions" aria-label="公式操作">
      <button type="button" aria-label="跳转" title="跳转到原公式" onClick={navigate}><Icon name="external-link" /></button>
      <button type="button" aria-label="显式引用" title="复制显式引用" disabled={busy || !!issue} onClick={() => void copy(true)}><Icon name="clipboard" /></button>
      <button type="button" aria-label="隐式引用" title="复制隐式引用" disabled={busy || !!issue} onClick={() => void copy(false)}><Icon name="link" /></button>
      <button type="button" aria-label="解除 boxed" title="解除此公式的全部 boxed" disabled={busy || !!session.snapshot.conflict || !!session.snapshot.locked} onClick={() => void unbox()}><Icon name="eraser" /></button>
    </div>
    {(issue || message) && <p className="boxed-equation-status" role="status">{issue || message}</p>}
  </article>;
}

function SourceList({ sources, scope, viewId, reader }: { sources: readonly Source[]; scope: string; viewId: string; reader?: VirtualReadingSession }) {
  const loaded = useSourceSessions(sources, scope);
  const rows = sources.map(source => ({ source, loaded: loaded.get(source.path) }));
  const groups = rows.flatMap(({ source, loaded }) => {
    const { session, model, entries } = loaded ?? {};
    return session && model && entries?.length ? [{ source, session, model, entries }] : [];
  });
  const pending = rows.some(row => !row.loaded);
  return <div className="sidebar-body boxed-equation-list" aria-busy={pending}>
    {pending && <p className="panel-empty" role="status"><LoadingIndicator compact label="正在读取公式" /></p>}
    {rows.flatMap(({ source, loaded }) => loaded?.error ? [<p key={source.path} className="boxed-equation-status" role="alert">{source.path}：{loaded.error}</p>] : [])}
    {!pending && !groups.length && !rows.some(row => row.loaded?.error) && <p className="panel-empty">暂无 boxed 展示公式</p>}
    {groups.map(({ source, session, model, entries }) => <section key={source.path} className="boxed-equation-source" data-boxed-source={source.path} aria-label={source.title}>
      {(() => {
        const headings = extractMetadata(model).headings.filter(heading => heading.level === 1);
        const sections = new Map<number, { title: string; entries: EquationRow[] }>();
        let index = -1;
        for (const row of entries) {
          while (index + 1 < headings.length && headings[index + 1].from < row.equation.from) index++;
          let section = sections.get(index);
          if (!section) { section = { title: headings[index]?.text || '无标题', entries: [] }; sections.set(index, section); }
          section.entries.push(row);
        }
        return [...sections].map(([index, section]) => <RememberedDetails key={index} identity={`boxed:${source.path}:${index}`} className="boxed-equation-group">
          <summary><Icon name="chevron-right" size={14} /><span>{section.title}</span></summary>
          <div>{section.entries.map(({ equation, identity }) => <EquationEntry key={identity} session={session} equation={equation} model={model} viewId={viewId} reader={reader} />)}</div>
        </RememberedDetails>);
      })()}
    </section>)}
  </div>;
}

export default function BoxedEquationsPanel({ path, viewId, reader }: { path: string | null; viewId: string; reader?: VirtualReadingSession }) {
  const state = useSyncExternalStore(reader?.subscribe ?? noSubscription, () => reader?.getSnapshot());
  const stream = reader?.document.streams.find(stream => stream.title === state?.stream);
  const sources = useMemo<readonly Source[]>(() => stream ? stream.files.filter(file => file.kind === 'markdown')
    : path && markdown.test(path) ? [{ path, title: path.split('/').at(-1)! }] : [], [stream, path]);
  const scope = JSON.stringify([viewId, path, state?.stream, sources.map(source => [source.path, source.missing])]);
  return <section className="boxed-equations-panel" aria-label="变量表">
    <div className="nav-header"><span className="nav-title">变量表</span>{stream && <span className="boxed-equation-scope">{stream.title}</span>}</div>
    {!reader && (!path || !markdown.test(path)) ? <div className="panel-empty">打开 Markdown 笔记查看 boxed 展示公式</div>
      : <SourceList key={scope} sources={sources} scope={scope} viewId={viewId} reader={reader} />}
  </section>;
}
