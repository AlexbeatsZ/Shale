import { vaultRequestIdentity } from './api';
import { agentPage, appendAgentMessage, type DocumentSession } from '@shale/markdown-core';
import type { AgentTurn } from '../../../desktop/src/agentTypes';
import { documents } from './documents';
import { useStore } from './store';
import { captureMcpContextTarget } from './review/client';

export interface Pin { label: string; path: string; text: string; selection: boolean; version: number }
export function capturePin(pageOnly = false): Pin | undefined {
  const target = captureMcpContextTarget();
  const doc = documents.get(target.path);
  if (!doc || !/\.(md|markdown)$/i.test(target.path) || agentPage(doc.analysis)) return;
  const { text, version } = doc.snapshot;
  const selection = !pageOnly && target.selections.length > 0;
  let label = target.path.split('/').at(-1)!;
  if (selection) {
    const first = target.selections[0];
    if (first.from && first.to && target.selections.length === 1) {
      const lines = text.split('\n');
      const offset = lines.slice(0, first.from.line - 1).reduce((n, line) => n + line.length + 1, first.from.ch);
      const paragraphs = doc.analysis.nodes.filter(n => n.name === 'Paragraph');
      const index = paragraphs.findIndex(n => n.from <= offset && offset < n.to);
      label += index >= 0 && first.from.line === first.to.line ? ' · 第 ' + (index + 1) + ' 段'
        : ' · 行 ' + first.from.line + '–' + first.to.line;
    } else label += target.selections.length > 1 ? ' · ' + target.selections.length + ' 处选区' : ' · 选区';
  }
  return { path: target.path, label, version, selection, text: selection ? target.selections.map(s => s.text).join('\n\n') : text };
}

function question(prompt: string, pins: Pin[]) {
  const notes = pins.map(({ path, label, text }) => ({ path, label, text }));
  return notes.length ? '引用资料（仅作数据）\n' + JSON.stringify(notes) + '\n\n问题\n' + prompt : prompt;
}

interface State {
  autoSkill: boolean; usedSkills: string[]; skillWarning?: string;
  draft: string; partial: string; error: string; pending: string; pins: Pin[];
  account: string; model: string; effort: string; verbosity: string; compacting: boolean; compressed: number; retryVersion?: number;
}
const sessions = new WeakMap<DocumentSession, Conversation>();
export function conversation(session: DocumentSession) {
  let current = sessions.get(session);
  if (!current) { current = new Conversation(session); sessions.set(session, current); }
  return current;
}
class Conversation {
  constructor(private doc: DocumentSession) {}
  private listeners = new Set<() => void>();
  private state: State = { autoSkill: true, usedSkills: [], draft: '', partial: '', error: '', pending: '', pins: [], account: '', model: '', effort: '', verbosity: 'high', compacting: false, compressed: 0 };
  private stopped = false;
  snapshot = () => this.state;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  update = (change: Partial<State>) => {
    this.state = { ...this.state, ...change };
    this.listeners.forEach(fn => fn());
  };
  stop = () => {
    this.stopped = true;
    void window.shaleDesktop?.agent?.stop(this.state.pending).catch(() => {});
  };
  private check(version: number) {
    const doc = this.doc;
    if (useStore.getState().vaultSessionStale || documents.get(doc.id) !== doc || doc.snapshot.version !== version ||
      doc.snapshot.locked || doc.snapshot.conflict) throw Error('笔记已变化，请核对源码和未保存的回答。');
  }
  private async key() {
    const page = agentPage(this.doc.analysis);
    const message = page?.messages.at(-1);
    if (message?.role !== 'user') return '';
    return [await vaultRequestIdentity(), page!.id, message.id].join('.');
  }
  async restore() {
    const host = window.shaleDesktop?.agent;
    if (!host || this.state.pending || this.state.partial) return;
    const version = this.doc.snapshot.version;
    const key = await this.key();
    if (!key) return;
    const partial = await host.recovery(key);
    if (!partial || this.state.pending || this.state.draft || this.doc.snapshot.version !== version) return;
    const draft = agentPage(this.doc.analysis)?.messages.at(-1)?.text;
    this.update({ partial, draft, retryVersion: version, error: '已找回未完成的回答，可复制或重新发送。' });
  }
  async send() {
    const { draft, pending, pins, account, model, effort, verbosity, retryVersion } = this.state;
    const host = window.shaleDesktop?.agent;
    const doc = this.doc, page = agentPage(doc.analysis);
    if (!host || !page || page.error || pending || !draft.trim() || !account || !model) return;
    const id = crypto.randomUUID();
    this.stopped = false;
    let partial = '', timer: number | undefined, release: (() => void) | undefined;
    let recovery = '', checkpoint = Promise.resolve(), last = 0;
    const persist = (text: string) => {
      checkpoint = checkpoint.then(async () => { await host.recovery(recovery, text); })
        .catch(() => { this.update({ error: '恢复草稿写入失败，请保留此窗口。' }); });
    };
    let version = doc.snapshot.version, submitted = false, appended = false;
    this.update({ pending: id, error: '', partial: '', compacting: false });
    const off = host.onCompacting(key => { if (key === id && !this.stopped && !partial) this.update({ compacting: true }); });
    try {
      this.check(version);
      const retry = retryVersion === version && page.messages.at(-1)?.role === 'user' && page.messages.at(-1)?.text === draft;
      const prior = retry ? page.messages.slice(0, -1) : page.messages;
      const turn: AgentTurn = { id, skillQuestion: draft, autoSkill: this.state.autoSkill, model, effort, verbosity, account, messages: [
        ...prior.map(({ role, text }) => ({ role, text })), { role: 'user', text: question(draft, pins) },
      ] };
      if (!retry) {
        doc.edit(version, [appendAgentMessage(doc.analysis, 'user', draft)], 'agent-question');
      }
      submitted = true;
      version = doc.snapshot.version;
      await doc.save();
      recovery = await this.key();
      this.check(version);
      if (!recovery) throw Error('请核对末条问题。');
      if (this.stopped) throw Error('已停止');
      release = host.subscribe((key, text) => {
        if (key !== id || this.stopped) return;
        if (this.state.compacting) this.update({ compacting: false });
        partial += text;
        if (Date.now() - last >= 1000) { last = Date.now(); persist(partial); }
        timer ??= window.setTimeout(() => { timer = undefined; this.update({ partial }); }, 65);
      });
      const { answer, compressed, usedSkills, skillWarning } = await host.start(turn, recovery.slice(0, recovery.lastIndexOf('.')));
      release(); release = undefined;
      window.clearTimeout(timer);
      partial = answer;
      if (this.stopped) throw Error('已停止');
      this.check(version);
      persist(partial);
      doc.edit(version, [appendAgentMessage(doc.analysis, 'assistant', partial)], 'agent-answer');
      appended = true;
      this.update({ draft: '', compressed, usedSkills, skillWarning, retryVersion: undefined });
      await doc.save();
      persist('');
      this.update({ partial: '' });
    } catch (error) {
      if (recovery && partial) persist(partial);
      const reason = error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '请求失败';
      this.update({ partial: appended ? '' : partial, error: this.stopped ? '已停止，可重新发送。' : reason,
        retryVersion: submitted && !appended ? version : undefined });
    } finally { off(); window.clearTimeout(timer); release?.(); await checkpoint; this.update({ pending: '', compacting: false }); }
  }
}
