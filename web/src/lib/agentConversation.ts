import { clipboardImage } from './attachmentImages';
import { api, vaultRequestIdentity } from './api';
import { answerReferencePlan, contentTargets, agentPage, analyzeMarkdown, imageEmbeds, appendAgentMessage, setAgentEffort, type DocumentSession } from '@shale/markdown-core';
import type { AgentActivity, AgentChecklist, AgentInquiry, AgentInput, AgentTurn, AgentUsage } from '../../../desktop/src/agentTypes';
import { addUsage } from '../../../desktop/src/agentUsage';
import { needsAgentTitle, titledPath, titleInput } from './agentTitle';
import { findNode } from './tree';
import { documents } from './documents';
import { useStore } from './store';
import { captureMcpContextTarget } from './review/client';

// Keep simultaneous completions on different pages from claiming the same
// name between the catalog lookup and the document edit.
let lastAppend = Promise.resolve();
async function appendAnswer(answer: string, append: (body: string) => void) {
  const plan = answerReferencePlan(answer);
  if (!plan) return append(answer);
  const run = lastAppend.then(async () => {
    const indexed = await api.occupiedContentIds(plan.names);
    const dirty = new Set(documents.snapshots().filter(s => s.dirty || s.saving).map(s => s.id));
    const used = new Set(indexed.filter(entry => entry.paths.some(path => !dirty.has(path))).map(entry => entry.id));
    for (const path of dirty) {
      const session = documents.get(path);
      if (!session) continue;
      const { targets, issues } = contentTargets(session.analysis);
      for (const item of targets) used.add(item.id);
      for (const issue of issues) used.add(issue.id);
    }
    append(plan.resolve(used));
  });
  lastAppend = run.catch(() => {});
  return run;
}

export type AnswerAction = 'continue' | 'retry' | 'regenerate' | 'extend';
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

// Only explicit embeds in the user's own Markdown participate, never pinned quotations or replies.
export function agentInput(role: AgentInput['role'], text: string, pins: Pin[] = []): AgentInput {
  const result: AgentInput = { role, text: question(text, pins) };
  if (role === 'user' && text.includes('![[')) {
    const images = imageEmbeds(analyzeMarkdown(text))
      .filter(e => text.startsWith('![[', e.from) && !/^\w+:/.test(e.target) && /\.(png|jpe?g|webp)$/i.test(e.target))
      .map(e => e.target);
    if (images.length) result.images = images;
  }
  return result;
}

export interface Inquiry extends AgentInquiry {
  replies: { option?: number; text: string }[];
  sending?: boolean;
  error?: string;
}

interface State {
  plan?: AgentChecklist;
  inquiry?: Inquiry;
  bookmarks: string[]; uploading?: boolean; usage?: AgentUsage;
  activity: AgentActivity[]; final: boolean;
  records: Record<string, AgentActivity[]>;
  usedSkills: string[]; skillWarning?: string;
  draft: string; partial: string; error: string; pending: string; pins: Pin[];
  account: string; model: string; verbosity: string; compacting: boolean; compressed: number;
  retry?: { version: number; draft: string };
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
  private state: State = { activity: [], final: false, records: {}, bookmarks: [], usedSkills: [], draft: '', partial: '', error: '', pending: '', pins: [], account: '', model: '', verbosity: 'high', compacting: false, compressed: 0 };
  private stopped = false;
  snapshot = () => this.state;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  update = (change: Partial<State>) => {
    this.state = { ...this.state, ...change };
    this.listeners.forEach(fn => fn());
  };
  stop = () => {
    this.stopped = true;
    this.update({ plan: undefined, inquiry: undefined });
    void window.shaleDesktop?.agent?.stop(this.state.pending).catch(() => {});
  };
  answer = (token: string, index: number, reply: Inquiry['replies'][number]) => {
    const { inquiry } = this.state;
    if (!inquiry || inquiry.token !== token || inquiry.sending) return;
    const replies = inquiry.replies.map((item, i) => i === index ? reply : item);
    this.update({ inquiry: { ...inquiry, replies, error: undefined } });
  };
  respond = async (token: string) => {
    const host = window.shaleDesktop?.agent;
    const { inquiry } = this.state;
    if (!host || !inquiry || inquiry.token !== token || inquiry.sending) return;
    const answers = inquiry.replies.map(({ option, text }, i) =>
      option === undefined ? text.trim() : inquiry.questions[i].options![option].label);
    if (answers.some(answer => !answer)) return;
    this.update({ inquiry: { ...inquiry, sending: true } });
    try {
      await host.respond(token, answers);
      // A following question can arrive before the reply acknowledgement.
      if (this.state.inquiry?.token === token) this.update({ inquiry: undefined });
    } catch (e) {
      if (this.state.inquiry?.token === token) this.update({ inquiry: { ...inquiry,
        error: e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '回答未能提交，请重试。' } });
    }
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
  private loaded = false;
  private saving = Promise.resolve();
  private persistInfo() {
    this.loaded = true;
    const page = agentPage(this.doc.analysis), host = window.shaleDesktop?.agent;
    if (!page?.id || !host) return;
    const { bookmarks, usage } = this.state;
    const last = page.messages.findLast(m => m.role === 'assistant')?.id;
    const vault = vaultRequestIdentity();
    this.saving = this.saving.then(async () => {
      await host.pageInfo([await vault, page.id].join('.'), { bookmarks, usage, last });
    }).catch(() => this.update({ error: '无法保存本机书签和用量。' }));
  }
  bookmark = (id: string) => {
    const next = new Set(this.state.bookmarks);
    if (next.has(id)) next.delete(id); else next.add(id);
    this.update({ bookmarks: [...next] });
    this.persistInfo();
  };
  setEffort = (effort: string) => {
    if (this.state.pending) return;
    const page = agentPage(this.doc.analysis);
    if (!page || page.error || page.effort === effort) return;
    try {
      const { version } = this.doc.snapshot;
      this.doc.edit(version, setAgentEffort(this.doc.analysis, effort), 'agent-settings');
      if (this.state.retry?.version === version)
        this.update({ retry: { ...this.state.retry, version: this.doc.snapshot.version } });

      void this.doc.save().catch(() => this.update({ error: '无法保存对话推理强度。' }));
    } catch (e) { this.update({ error: e instanceof Error ? e.message : String(e) }); }
  };
  async restore() {
    const host = window.shaleDesktop?.agent;
    if (!host || this.state.pending || this.state.partial) return;
    const version = this.doc.snapshot.version;
    const page = agentPage(this.doc.analysis);
    if (page?.id && !this.loaded) {
      const info = await host.pageInfo([await vaultRequestIdentity(), page.id].join('.'));
      if (!this.loaded && this.doc.snapshot.version === version) {
        const last = page.messages.findLast(m => m.role === 'assistant')?.id;
        this.loaded = true;
        this.update({ bookmarks: info.bookmarks, usage: last && last === info.last ? info.usage : undefined });
      }
    }
    const key = await this.key();
    if (!key) return;
    const partial = await host.recovery(key);
    if (this.state.pending || this.state.draft || this.doc.snapshot.version !== version) return;
    const draft = agentPage(this.doc.analysis)?.messages.at(-1)?.text;
    if (draft) this.update({ retry: { version, draft },
      ...(partial && { partial, draft, error: '已找回未完成的回答，可继续写或重新回答。' }) });
  }
  async paste(files: File[], from: number, to: number) {
    const { draft, pending, uploading } = this.state;
    if (pending || uploading) return;
    this.update({ uploading: true, error: '' });
    const paths: string[] = [], errors: string[] = [];
    try {
      const source = this.doc.id;
      for (const file of files) {
        try {
          if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw Error('请粘贴 PNG、JPEG 或 WebP 图片。');
          if (file.size > 20 * 1024 * 1024) throw Error('图片超过 20 MiB，请缩小后再粘贴。');
          paths.push((await api.upload(clipboardImage(file), undefined, source)).path);
        } catch (e) { errors.push(e instanceof Error ? e.message : '保存图片失败。'); }
      }
      if (!paths.length) return;
      if (source !== this.doc.id || documents.get(source) !== this.doc || this.state.draft !== draft) {
        errors.push('草稿已变化，图片已保存到 ' + paths.join('、'));
        return;
      }
      const before = draft.slice(0, from), after = draft.slice(to);
      const prefix = before && !before.endsWith('\n') ? '\n' : '';
      const suffix = after.startsWith('\n') ? '' : '\n';
      const insert = prefix + paths.map(p => '![[' + p + ']]').join('\n') + suffix;
      this.update({ draft: before + insert + after });
      return from + insert.length;
    } finally { this.update({ uploading: false, error: errors.join(' ') }); }
  }
  private async namePage(from: string, page: string, turn: AgentTurn, answer: string) {
    const host = window.shaleDesktop?.agent;
    const doc = this.doc;
    const { version, revision } = doc.snapshot;
    if (!host || !revision || doc.id !== from || !needsAgentTitle(from)) return;
    const { account, model } = turn;
    const result = await host.start({
      id: crypto.randomUUID(), purpose: 'title', account, model, effort: '',
      messages: [{ role: 'user', text: titleInput(turn.skillQuestion ?? '', answer) }],
    }, page);
    const state = useStore.getState();
    if (state.vaultSessionStale || state.renamingPath === from || documents.get(from) !== doc ||
        doc.id !== from || doc.snapshot.version !== version || doc.snapshot.revision !== revision ||
        doc.snapshot.dirty || doc.snapshot.locked || doc.snapshot.conflict || this.state.pending || this.state.uploading) return;
    const dir = from.split('/').slice(0, -1).join('/');
    const folder = dir ? findNode(state.tree, dir) : state.tree;
    const next = titledPath(from, result.answer, (folder?.children ?? []).map(node => node.name));
    if (next) await state.renamePath(from, next, revision);
  }
  async send(name: string, effort: string, verbosity?: string, action?: AnswerAction, question?: string) {
    const { pending, pins, account, model, retry } = this.state;
    const host = window.shaleDesktop?.agent;
    const doc = this.doc, page = agentPage(doc.analysis);
    const draft = question ?? this.state.draft;
    if (question && this.state.draft && this.state.draft !== question) return;
    if (!host || !page || page.error || this.state.uploading || pending || !draft.trim() || !account || !model) return;
    // Saving can trim trailing newlines or quote a fence. Match the submitted draft.
    const reuse = retry?.version === doc.snapshot.version && retry.draft === draft && page.messages.at(-1)?.role === 'user';
    if ((action === 'continue' || action === 'retry') && !reuse) return;
    const prefix = action === 'continue' ? this.state.partial : '';
    if (action === 'continue' && !prefix) return;
    const id = crypto.randomUUID();
    const originalPath = doc.id;
    let nameAfterSave: (() => Promise<void>) | undefined;
    this.stopped = false;
    const fallback = reuse ? this.state.partial : '';
    let partial = prefix, timer: number | undefined, release: (() => void) | undefined;
    let recovery = '', checkpoint = Promise.resolve(), last = 0;
    const persist = (text: string) => {
      checkpoint = checkpoint.then(async () => { await host.recovery(recovery, text); })
        .catch(() => { this.update({ error: '恢复草稿写入失败，请保留此窗口。' }); });
    };
    let version = doc.snapshot.version, submitted = false, appended = false;
    this.update({ pending: id, final: false, activity: [], draft: '', error: '', partial, compacting: false, plan: undefined, inquiry: undefined });
    const offInteraction = host.onInteraction((key, event) => {
      if (key !== id || this.stopped) return;
      if (event.type === 'activity') {
        window.clearTimeout(timer);
        timer = undefined;
        if (partial && last) persist(prefix);
        partial = prefix;
        last = 0;
        this.update({ partial, compacting: false, activity: event.data, final: event.final });
      } else if (event.type === 'plan') this.update({ plan: event.data });
      else this.update({ inquiry: event.data && { ...event.data, replies: event.data.questions.map(() => ({ text: '' })) } });
    });
    const off = host.onCompacting(key => { if (key === id && !this.stopped && !partial) this.update({ compacting: true }); });
    try {
      this.check(version);
      const prior = reuse ? page.messages.slice(0, -1) : page.messages;
      const turn: AgentTurn = { id, pagePath: originalPath, skillQuestion: draft, model, effort, verbosity, account,
        continuation: prefix || undefined, regenerate: action === 'regenerate', messages: [
        ...prior.map(({ role, text }) => agentInput(role, text)), agentInput('user', draft, pins),
      ] };
      if (!reuse) {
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
      const pageKey = recovery.slice(0, recovery.lastIndexOf('.'));
      const { answer, activity, usage, compressed, usedSkills, skillWarning } = await host.start(turn, pageKey);
      offInteraction();
      release(); release = undefined;
      window.clearTimeout(timer);
      partial = prefix + answer;
      if (this.stopped) throw Error('已停止');
      this.check(version);
      persist(partial);
      await appendAnswer(partial, body => {
        if (this.stopped) throw Error('已停止');
        this.check(version);
        doc.edit(version, [appendAgentMessage(doc.analysis, 'assistant', body, name, { modelId: model, effort, verbosity })], 'agent-answer');
        appended = true;
      });
      const reply = agentPage(doc.analysis)?.messages.at(-1);
      const records = activity?.length && reply?.role === 'assistant'
        ? { ...this.state.records, [reply.id]: activity } : this.state.records;
      this.update({ records, activity: [], partial: '' });
      if (usage) {
        this.update({ usage: { ...usage, ...addUsage(this.state.usage, usage) } });
        this.persistInfo();
      }
      this.update({ compressed, usedSkills, skillWarning, retry: undefined });
      await doc.save();
      if (!doc.snapshot.dirty && !doc.snapshot.conflict && doc.id === originalPath)
        void host.memorySaved(id, recovery.slice(recovery.lastIndexOf('.') + 1)).catch(() => {});
      persist('');
      this.update({ partial: '' });
      nameAfterSave = () => this.namePage(originalPath, pageKey, turn, partial);
    } catch (error) {
      if (!partial && !appended) partial = fallback;
      if (recovery && partial) persist(partial);
      const reason = error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '请求失败';
      const activity: AgentActivity[] = this.state.activity.map(row =>
        row.status === 'running' ? { status: 'notice', text: row.tool + ' · 已中断' } : row);
      this.update({ activity, partial: appended ? '' : partial, error: this.stopped ? '已停止，可重新发送。' : reason,
        ...(!appended && !this.state.draft && { draft }),
        retry: submitted && !appended ? { version, draft } : undefined });
    } finally {
      offInteraction(); off(); window.clearTimeout(timer); release?.();
      this.update({ plan: undefined, inquiry: undefined, compacting: false });
      await checkpoint;
      this.update({ pending: '' });
    }
    // A failed or preempted title must never mark a saved answer as failed.
    void nameAfterSave?.().catch(() => {});
  }
}
