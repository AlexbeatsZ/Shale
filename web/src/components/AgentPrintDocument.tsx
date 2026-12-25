import { Component, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  analyzeMarkdown,
  answerReadingText,
  equationContext,
  type AgentMessage,
  type AgentPage as Page,
  type DocumentSnapshot,
  type MarkdownModel,
} from '@shale/markdown-core';
import { nativeVimDisabled } from '../lib/nativeVim';
import { agentTitle } from '../lib/agentTabs';
import { nonExecutingContext, type RenderContext } from '../lib/renderContext';
import Icon from './Icon';
import MarkdownView from './MarkdownView';

const messageExtensions = nativeVimDisabled.of(true);

class PrintBoundary extends Component<{ onError: (error: Error) => void; children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { this.props.onError(error); }
  render() { return this.state.error ? <span role="alert">{this.state.error.message}</span> : this.props.children; }
}

function formatMessageTime(value?: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return undefined;
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function PrintMessageBody({ message, source, readingModel, context, onReady }: {
  message: AgentMessage;
  source: string;
  readingModel: MarkdownModel;
  context: RenderContext;
  onReady: (id: string) => void;
}) {
  const readySent = useRef(false);
  const messageContext = useMemo<RenderContext>(() => ({
    ...nonExecutingContext(context),
    sourceFragment: true,
    allowBlockEffects: false,
    navigationId: undefined,
    answerMode: message.role === 'assistant' ? 'saved' : undefined,
    equations: equationContext(readingModel, message.from),
    mathSource: { model: readingModel, from: message.from },
  }), [context, message.from, message.role, readingModel]);

  const snapshot = useMemo<DocumentSnapshot>(() => ({
    id: message.id,
    version: readingModel.version,
    text: source,
    raw: source,
    dirty: false,
    saving: false,
    conflict: false,
    revision: undefined,
  }), [message.id, readingModel.version, source]);

  return (
    <div className="agent-md" data-source-from={message.from}>
      <MarkdownView
        snapshot={snapshot}
        context={messageContext}
        mode="reading"
        layout="embedded"
        showTitle={false}
        extensions={messageExtensions}
        onReady={view => {
          if (view && !readySent.current) {
            readySent.current = true;
            onReady(message.id);
          }
        }}
      />
    </div>
  );
}

function AgentPrintView({ snapshot, model, page, context, onReady }: {
  snapshot: DocumentSnapshot;
  model: MarkdownModel;
  page: Page;
  context: RenderContext;
  onReady: () => void;
}) {
  const readingModel = useMemo(() => {
    let text = model.text;
    for (const message of page.messages) {
      const body = answerReadingText(message);
      if (body !== message.text) text = text.slice(0, message.from) + body + text.slice(message.from + body.length);
    }
    return text === model.text ? model : analyzeMarkdown(text, snapshot.id, model.version);
  }, [model, page.messages, snapshot.id]);

  const readyIds = useRef(new Set<string>());
  const doneRef = useRef(false);

  useEffect(() => {
    if (!page.messages.length && !doneRef.current) {
      doneRef.current = true;
      onReady();
    }
  }, [page.messages.length, onReady]);

  const markReady = (id: string) => {
    readyIds.current.add(id);
    if (!doneRef.current && readyIds.current.size >= page.messages.length) {
      doneRef.current = true;
      onReady();
    }
  };

  const folder = snapshot.id.includes('/') ? snapshot.id.slice(0, snapshot.id.lastIndexOf('/') + 1) : '';
  const title = agentTitle(snapshot.id);

  return (
    <section className="agent-page agent-print-page" data-agent-page={page.id} data-agent-path={snapshot.id}>
      <header className="agent-print-header">
        {folder && <span className="agent-print-folder">{folder}</span>}
        <h1 className="agent-print-title">{title}</h1>
      </header>
      <div className="agent-column agent-log-inner">
        {!page.messages.length && <p className="agent-print-empty">空白对话</p>}
        {page.messages.map((message, index) => {
          const previous = page.messages[index - 1];
          const isUser = message.role === 'user';
          const bodySource = readingModel.text.slice(message.from, message.from + message.text.length);
          const time = !isUser && previous?.role === 'user' ? formatMessageTime(previous.createdAt) : undefined;
          return (
            <article key={message.id} data-message-id={message.id} className={'agent-message ' + message.role}>
              {isUser ? (
                <div className="agent-bubble">
                  {!!message.pins?.length && (
                    <div className="agent-print-refs">
                      {message.pins.map((pin, pinIndex) => (
                        <div key={pinIndex} className="agent-print-ref">
                          <Icon name={pin.selection ? 'align-left' : 'file-text'} size={13} />
                          <span className="agent-print-ref-link">{pin.label}</span>
                          <span className="agent-print-ref-meta">
                            {pin.selection ? '选段' : '全文'} · {pin.text.length.toLocaleString()} 字
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <PrintMessageBody
                    message={message}
                    source={bodySource}
                    readingModel={readingModel}
                    context={context}
                    onReady={markReady}
                  />
                </div>
              ) : (
                <>
                  <div className="agent-byline">
                    <span className="agent-avatar" aria-hidden="true">
                      <Icon name="sparkles" size={13} />
                    </span>
                    <span className="agent-byline-name">{message.model || '助手'}</span>
                    {time && <span className="agent-byline-meta">{time}</span>}
                  </div>
                  <PrintMessageBody
                    message={message}
                    source={bodySource}
                    readingModel={readingModel}
                    context={context}
                    onReady={markReady}
                  />
                </>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

export function mountAgentPrintDocument(
  host: HTMLElement,
  snapshot: DocumentSnapshot,
  model: MarkdownModel,
  page: Page,
  context: RenderContext,
  callbacks: { onReady: () => void; onError: (error: Error) => void },
): () => void {
  host.dataset.renderPending = 'true';
  const root = createRoot(host);
  let destroyed = false;

  const finishReady = () => {
    if (destroyed) return;
    delete host.dataset.renderPending;
    callbacks.onReady();
  };
  const finishError = (error: Error) => {
    if (destroyed) return;
    delete host.dataset.renderPending;
    host.dataset.renderError = 'agent-print';
    callbacks.onError(error);
  };

  root.render(
    <PrintBoundary onError={finishError}>
      <AgentPrintView
        snapshot={snapshot}
        model={model}
        page={page}
        context={context}
        onReady={finishReady}
      />
    </PrintBoundary>,
  );

  return () => {
    if (destroyed) return;
    destroyed = true;
    delete host.dataset.renderPending;
    queueMicrotask(() => root.unmount());
  };
}
