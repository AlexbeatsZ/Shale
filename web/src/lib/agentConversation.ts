import { taskContext } from './agentTasks';
import { clipboardImage } from './attachmentImages';
import { api, vaultRequestIdentity } from './api';
import { analyzeMarkdown, repairAgentBoundaries, answerParts, resumeAnswer, writeAgentAnswer, answerReferencePlan, contentTargets, agentPage, appendAgentMessage, updateAgentPins, withoutAgentPinTrailers, setAgentEffort, type AgentMessageOptions, type DocumentSession } from '@shale/markdown-core';
import type { AgentActivity, AgentChecklist, AgentInquiry, AgentInput, AgentTurn, AgentUsage, UsageSnapshot } from '../../../desktop/src/agentTypes';
import { addUsage } from '../../../desktop/src/agentUsage';
import { needsAgentTitle, titledPath, titleInput } from './agentTitle';
import { findNode } from './tree';
import { documents } from './documents';
import { useStore } from './store';
import { samePin, type Pin } from './agentPins';

// Keep simultaneous completions on different pages from claiming the same
// name between the catalog lookup and the document edit.
let lastAppend = Promise.resolve();
async function appendAnswer(doc: DocumentSession, answer: string, append: (body: string) => void) {
  const plan = answerReferencePlan(answer, doc.analysis);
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
function questionWithContext(prompt: string, pins: Pick<Pin, 'path' | 'label' | 'text'>[]) {
  const notes = pins.map(({ path, label, text }) => ({ path, label, text }));
  return notes.length ? '引用资料（仅作数据）\n' + JSON.stringify(notes) + '\n\n问题\n' + prompt : prompt;
}

// File references stay as Markdown. The desktop agent reads them only when a
// visual or file tool is explicitly called, so sending a message never turns
// an authored link into an implicit base64 upload.
export function agentInput(role: AgentInput['role'], text: string, pins: Pin[] = []): AgentInput {
  return { role, text: questionWithContext(text, pins) };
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
  liveId?: string; draft: string; partial: string; error: string; pending: string; pins: Pin[];
  account: string; model: string; verbosity: string; compacting: boolean; historyStats?: import('../../../desktop/src/agentTypes').HistoryStats; compressed: number; compactNext: boolean;
  reconnecting?: string;
  backupId?: string;
  retry?: { version: number; draft: string };
}
const activeSaves = new Set<() => Promise<void>>();
export async function flushAgentAnswers() {
  await Promise.all([...activeSaves].map(flush => flush()));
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
  private state: State = { activity: [], final: false, records: {}, bookmarks: [], usedSkills: [], draft: '', partial: '', error: '', pending: '', pins: [], account: '', model: '', verbosity: 'high', compacting: false, compressed: 0, compactNext: false };
  focusNewDraft = false;
  private stopped = false;
  private interjection?: string;
  snapshot = () => this.state;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  update = (change: Partial<State>) => {
    if (change.pins) {
      change = { ...change, pins: change.pins.map(pin => {
        if (!pin.agentId || pin.selection) return pin;
        const text = withoutAgentPinTrailers(pin.text);
        return text === pin.text ? pin : { ...pin, text };
      }) };
    }
    this.state = { ...this.state, ...change };
    this.listeners.forEach(fn => fn());
  };
  stop = () => {
    this.stopped = true;
    this.update({ plan: undefined, inquiry: undefined });
    void window.shaleDesktop?.agent?.stop(this.state.pending).catch(() => {});
  };
  /** Stop the active answer and submit a new question after its partial text
   * has been committed, keeping the normal recovery path intact. */
  async interject(name: string, effort: string, verbosity: string | undefined, question: string, accountLabel?: string) {
    const text = question.trim();
    if (!text || !this.state.pending || this.interjection) return;
    this.interjection = text;
    this.update({ draft: '' });
    this.stop();
    const deadline = Date.now() + 15000;
    while (this.state.pending && Date.now() < deadline)
      await new Promise(resolve => window.setTimeout(resolve, 25));
    if (this.interjection !== text) return;
    if (this.state.pending) {
      this.interjection = undefined;
      this.update({ draft: this.state.draft || text, error: '当前回答仍在停止，请稍后重试。' });
      return;
    }
    this.interjection = undefined;
    this.update({ retry: undefined });
    await this.send(name, effort, verbosity, undefined, text, undefined, accountLabel);
  }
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
  private check(version: number): void {
    const doc = this.doc;
    if (useStore.getState().vaultSessionStale || documents.get(doc.id) !== doc || doc.snapshot.locked ||
        doc.snapshot.conflict || doc.snapshot.version !== version)
      throw Error('笔记已变化，无法确认本轮写入位置。已保留你的修改。');
  }
  private loaded = false;
  private saving = Promise.resolve();
  private persistInfo() {
    this.loaded = true;
    const page = agentPage(this.doc.analysis), host = window.shaleDesktop?.agent;
    if (!page?.id || !host) return;
    const { bookmarks, usage } = this.state;
    const last = page.messages.findLast(m => m.role === 'assistant' && m.state !== 'streaming')?.id;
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
      const { version, dirty } = this.doc.snapshot;
      this.doc.edit(version, setAgentEffort(this.doc.analysis, effort), 'agent-settings');
      if (this.state.retry?.version === version)
        this.update({ retry: { ...this.state.retry, version: this.doc.snapshot.version } });

      if (!dirty && documents.isTemporary(this.doc.id) && !page.messages.length)
        this.doc.rebase(this.doc.snapshot.raw, undefined);
      else void this.doc.save().catch(() => this.update({ error: '无法保存对话推理强度。' }));
    } catch (e) { this.update({ error: e instanceof Error ? e.message : String(e) }); }
  };
  requestCompaction = () => {
    if (this.state.pending) return;
    this.update({ compactNext: true, error: '' });
  };
  async renameAuto() {
    const page = agentPage(this.doc.analysis), last = page?.messages.at(-1), previous = page?.messages.at(-2);
    if (!page || last?.role !== 'assistant' || previous?.role !== 'user' || !this.state.account || !this.state.model) {
      this.update({ error: '需要先完成至少一轮问答，才能自动总结标题。' });
      return;
    }
    const turn: AgentTurn = { id: crypto.randomUUID(), purpose: 'title', account: this.state.account, model: this.state.model,
      effort: '', skillQuestion: previous.text, messages: [{ role: 'user', text: titleInput(previous.text, last.text) }] };
    try { await this.namePage(this.doc.id, page.id, turn, last.text, true); }
    catch (error) { this.update({ error: error instanceof Error ? error.message : '自动重命名失败。' }); }
  }
  private restoring?: Promise<void>;
  restore(): Promise<void> {
    if (this.restoring) return this.restoring;
    const job = this.restoreImpl().finally(() => { if (this.restoring === job) this.restoring = undefined; });
    this.restoring = job;
    return job;
  }
  private async restoreImpl() {
    const host = window.shaleDesktop?.agent;
    if (!host || this.state.pending || this.state.partial) return;
    const version = this.doc.snapshot.version;
    const page = agentPage(this.doc.analysis);
    if (page?.id && !this.loaded) {
      const info = await host.pageInfo([await vaultRequestIdentity(), page.id].join('.'));
      if (!this.loaded && this.doc.snapshot.version === version) {
        const last = page.messages.findLast(m => m.role === 'assistant' && m.state !== 'streaming')?.id;
        this.loaded = true;
        this.update({ bookmarks: info.bookmarks, usage: last && last === info.last ? info.usage : undefined });
      }
    }
    const last = page?.messages.at(-1);
    const interrupted = last?.state === 'streaming' ? last : undefined;
    const message = interrupted ? page?.messages.at(-2) : last;
    if (!page || message?.role !== 'user' || this.state.retry?.version === version) return;
    const draft = message.text;
    const key = [await vaultRequestIdentity(), page.id, message.id].join('.');
    const partial = interrupted ? resumeAnswer(interrupted) : await host.importFragment(key);
    const current = () => !this.state.pending && !this.state.draft && this.doc.snapshot.version === version;
    if (!current()) return;
    const liveId = interrupted?.id ?? 'msg-a-' + crypto.randomUUID().replaceAll('-', '');
    if (partial && !interrupted) {
      const { body, rest } = answerParts(partial, true);
      await appendAnswer(this.doc, body, resolved => {
        if (!current()) throw Error('对话已变化，原片段仍保留。');
        this.check(version);
        this.doc.edit(version, [writeAgentAnswer(this.doc.analysis, liveId, resolved, rest, '', {}, true)], 'agent-import');
      });
      const imported = this.doc.snapshot.version;
      await this.doc.save();
      if (this.doc.snapshot.version !== imported || this.doc.snapshot.dirty || this.doc.snapshot.conflict) return;
      await host.importFragment(key, true);
      if (this.state.pending || this.doc.snapshot.version !== imported) return;
    }
    this.update({ retry: { version: this.doc.snapshot.version, draft },
      ...(!this.state.pins.length && message.pins && { pins: message.pins }),
      ...(partial && { liveId, partial, draft, error: '已找回未完成的回答，内容已保存在笔记中。点「继续写」可从中断处接着生成。' }) });
  }
  async paste(files: File[], from: number, to: number) {
    const { draft, pending, uploading } = this.state;
    if (pending || uploading) return;
    this.update({ uploading: true, error: '' });
    const uploads: { path: string; image: boolean }[] = [], errors: string[] = [];
    try {
      const source = this.doc.id;
      for (const file of files) {
        try {
          const image = file.type.startsWith('image/');
          const upload = image ? clipboardImage(file) : file;
          uploads.push({ path: (await api.upload(upload, undefined, source)).path, image });
        } catch (e) { errors.push(e instanceof Error ? e.message : '保存附件失败。'); }
      }
      if (!uploads.length) return;
      if (source !== this.doc.id || documents.get(source) !== this.doc || this.state.draft !== draft) {
        errors.push('草稿已变化，附件已保存到 ' + uploads.map(item => item.path).join('、'));
        return;
      }
      const before = draft.slice(0, from), after = draft.slice(to);
      const prefix = before && !before.endsWith('\n') ? '\n' : '';
      const suffix = after.startsWith('\n') ? '' : '\n';
      const insert = prefix + uploads.map(({ path, image }) => (image ? '![' : '[') + '[' + path + ']]').join('\n') + suffix;
      this.update({ draft: before + insert + after });
      return from + insert.length;
    } finally { this.update({ uploading: false, error: errors.join(' ') }); }
  }
  private async namePage(from: string, page: string, turn: AgentTurn, answer: string, allowCustom = false) {
    const host = window.shaleDesktop?.agent;
    const doc = this.doc;
    const { version, revision } = doc.snapshot;
    if (!host || !revision || doc.id !== from || (!allowCustom && !needsAgentTitle(from))) return;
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
    // Title generation is best effort. If a provider returns an empty title or
    // NONE, keep the conversation discoverable by falling back to its question.
    const generatedTitle = result.answer.trim();
    const titleCandidate = /^(?:none|未命名)$/i.test(generatedTitle)
      ? (turn.skillQuestion || answer)
      : (generatedTitle || turn.skillQuestion || answer);
    const next = titledPath(from, titleCandidate, (folder?.children ?? []).map(node => node.name), allowCustom);
    if (next) await state.renamePath(from, next, revision);
  }
  async send(name: string, effort: string, verbosity?: string, action?: AnswerAction, question?: string, originalPins?: Pin[], accountLabel?: string) {
    const { pending, account, model, retry, compactNext } = this.state;
    const pins = originalPins?.length
      ? [...originalPins, ...this.state.pins.filter(pin => !originalPins.some(p => samePin(p, pin)))]
      : this.state.pins;
    const host = window.shaleDesktop?.agent;
    const doc = this.doc, page = agentPage(doc.analysis);
    const draft = question ?? this.state.draft;
    if (question && this.state.draft && this.state.draft !== question) return;
    if (!host || !page || page.error || this.state.uploading || pending || !draft.trim() || !account || !model) return;
    // Saving can trim trailing newlines or quote a fence. Match the submitted draft.
    const last = page.messages.at(-1);
    const matching = retry?.version === doc.snapshot.version && retry.draft === draft;
    const continuing = action === 'continue' && matching && !!this.state.partial &&
      ((last?.state === 'streaming' && last.id === this.state.liveId) || last?.role === 'user');
    const reuse = !!matching && last?.role === 'user';
    if ((action === 'continue' && !continuing) || (action === 'retry' && !matching)) return;
    const prefix = continuing ? this.state.partial : '';
    const priorAccounts = continuing && last?.account ? last.account.split('、') : [];
    let currentAccounts: string[] = [];
    let currentTopP: number | undefined;
    const source = () => {
      const names = [...priorAccounts, ...currentAccounts.filter(label => !priorAccounts.includes(label))];
      return names.join('、') || (account === 'codex-plus' ? undefined : accountLabel);
    };
    if (continuing && !prefix) return;
    const id = crypto.randomUUID();
    const liveId = continuing && last?.state === 'streaming' ? last.id : 'msg-a-' + id.replaceAll('-', '');
    const originalPath = doc.id;
    let nameAfterSave: (() => Promise<void>) | undefined;
    this.stopped = false;
    let partial = prefix, timer: number | undefined, release: (() => void) | undefined;
    let version = doc.snapshot.version, submitted = false, started = false, appended = false;
    let checkpoint = Promise.resolve(), saveTimer: number | undefined, epoch = 0, expedited = false;
    let baseLength = doc.snapshot.text.length, baseAnswer = '';
    // Rebase only if the entire submitted turn, including its IDs, pins
    // and provisional answer, survived the external replacement verbatim.
    let expected = doc.analysis;
    const checkTurn = () => {
      if (version !== doc.snapshot.version && !doc.snapshot.locked && !doc.snapshot.conflict &&
          !useStore.getState().vaultSessionStale && documents.get(doc.id) === doc) {
        const previous = agentPage(expected);
        const current = agentPage(doc.analysis);
        const question = previous?.messages.findLast(m => m.role === 'user');
        const next = current?.messages.findLast(m => m.role === 'user');
        if (question && next && next.id === question.id && current?.id === page.id && !current.error &&
            expected.text.slice(question.from) === doc.analysis.text.slice(next.from) &&
            JSON.stringify(question.pins) === JSON.stringify(next.pins)) {
          // Earlier source edits may themselves have opened a formula.
          const repaired = repairAgentBoundaries(doc.analysis, liveId);
          if (repaired.changes.length) doc.edit(doc.snapshot.version, repaired.changes, 'agent-repair');
          baseLength += agentPage(doc.analysis)!.messages.findLast(m => m.role === 'user')!.from - question.from;
          version = doc.snapshot.version;
          expected = doc.analysis;
        }
      }
      this.check(version);
    };
    let savedRaw = prefix, savedBody = prefix;
    const projection = () => partial.startsWith(savedRaw) ? savedBody + partial.slice(savedRaw.length) : partial;
    let backedUp = '';
    const retireBackup = async (raw: string) => {
      if (!backedUp || !raw.startsWith(backedUp) || doc.snapshot.dirty || doc.snapshot.conflict ||
          doc.snapshot.version !== version) return;
      await host.retireAnswerBackup(id, backedUp).catch(() => {});
      backedUp = '';
      this.update({ backupId: undefined, error: '' });
    };
    const backup = async (raw: string, reason: string) => {
      try {
        await host.backupAnswer(id, raw);
        backedUp = raw;
        this.update({ backupId: id });
        return reason + ' 回答已另存到本机，点「显示副本」查看。';
      } catch {
        this.update({ backupId: undefined });
        return reason + ' 本机副本也未能保存。请先复制窗口中的回答，暂时不要关闭页面。';
      }
    };
    // Always combine with the frozen header from before this attempt. A streamed
    // checkpoint already includes this attempt and must never be added twice.
    const prior = continuing && last?.state === 'streaming' ? last : undefined;
    const previousCounts = { input: prior?.inputTokens, cached: prior?.cachedTokens,
      output: prior?.outputTokens, cacheReportedInput: prior?.cacheReportedInput };
    let snapshot: UsageSnapshot | undefined;
    let startedAt = 0;
    let finalUsage: AgentUsage | undefined;
    const counts = () => addUsage(previousCounts, snapshot?.counts ?? finalUsage ?? {});
    const usageDetails = (pending: boolean, usage?: AgentUsage): AgentMessageOptions => {
      const sum = counts();
      const toolCalls = (prior?.toolCalls ?? carried.filter(row => 'tool' in row).length) +
        this.state.activity.slice(carried.length).filter(row => 'tool' in row).length;
      return {
        inputTokens: sum.input?.toString(), cachedTokens: sum.cached?.toString(),
        cacheReportedInput: sum.cacheReportedInput?.toString(), outputTokens: sum.output?.toString(),
        usedTokens: usage?.used?.toString(), contextWindow: usage?.window?.toString(),
        usageEstimated: usage?.estimated?.toString(),
        durationMs: String((prior?.durationMs ?? 0) + Math.max(0, Math.round(performance.now() - startedAt))),
        toolCalls: String(toolCalls),
        ...(continuing && { continuations: String((prior?.continuations ?? 0) + 1) }),
        ...(pending || (continuing && (prior?.usageIncomplete || prior?.usageReports === undefined)) || snapshot?.incomplete || usage?.estimated ? { usageIncomplete: 'true' } : {}),
        ...(snapshot && { usageReports: String((prior?.usageReports ?? 0) + snapshot.reports) }),
      };
    };
    let lastWrite = 0;
    const write = async (raw: string, pending: boolean, generation: number, details?: AgentMessageOptions) => {
      if (generation !== epoch || !raw.trim()) return;
      checkTurn();
      if (pending && savedRaw === raw && !details) {
        await doc.save();
        await retireBackup(raw);
        return;
      }
      lastWrite = Date.now();
      const { body, rest } = answerParts(raw, pending);
      await appendAnswer(doc, body, resolved => {
        if (generation !== epoch || (!pending && this.stopped)) return;
        checkTurn();
        const change = writeAgentAnswer(doc.analysis, liveId, resolved, rest, name,
          { modelId: model, effort, verbosity, account: source(), topP: currentTopP?.toString(), ...(details ?? usageDetails(true)) }, pending);
        doc.edit(version, [change], 'checkpoint:' + id);
        version = doc.snapshot.version;
        expected = doc.analysis;
        appended = !pending;
        savedRaw = raw;
        savedBody = resolved + rest;
        this.update({ partial: pending ? projection() : '', liveId: pending ? liveId : undefined });
      });
      if (generation !== epoch) return;
      if (!pending && !appended) throw Error('已停止');
      const maxAttempts = pending ? 4 : 20;
      for (let attempt = 0; ; attempt++) {
        try { await doc.save(); break; }
        catch (error) {
          if ((error as { code?: string })?.code !== 'VAULT_BUSY' || attempt >= maxAttempts) throw error;
          await new Promise(resolve => setTimeout(resolve, 500));
        }
      }
      await retireBackup(raw);
    };
    const saveFailure = async (e: unknown, generation: number) => {
      if (generation === epoch && partial.trim())
        this.update({ error: await backup(partial, e instanceof Error ? e.message : String(e)) });
    };
    // Coalesce deltas while a catalog lookup or file save is in flight.
    const schedule = (urgent: boolean) => {
      if (saveTimer !== undefined && (!urgent || expedited)) return;
      expedited = urgent;
      window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        saveTimer = undefined;
        const generation = epoch;
        checkpoint = checkpoint.then(() => write(partial, true, generation)).catch(e => saveFailure(e, generation));
      }, urgent ? Math.max(35, lastWrite + 150 - Date.now()) : 650);
    };
    const drain = async () => {
      window.clearTimeout(timer);
      window.clearTimeout(saveTimer);
      await checkpoint;
    };
    // Progress can precede the first answer token. In that case the question
    // is the only durable identity available for this interrupted attempt.
    const previous = this.state.activity;
    const carried = continuing ? previous : [];
    const records = !continuing && previous.length && last && (last.role === 'user' || last.id === this.state.liveId)
      ? { ...this.state.records, [last.id]: [...(this.state.records[last.id] ?? []), ...previous] }
      : this.state.records;
    this.update({ pending: id, backupId: undefined, pins: [], final: false, records, activity: carried, draft: '', error: '', partial, liveId, compacting: false, compactNext: false, plan: undefined, inquiry: undefined });
    const flush = () => {
      window.clearTimeout(saveTimer);
      saveTimer = undefined;
      const generation = epoch;
      const saved = checkpoint.then(() => write(partial, true, generation));
      checkpoint = saved.catch(e => saveFailure(e, generation));
      return saved;
    };
    // Live public commentary never enters the answer checkpoint or Markdown.
    // The next tool/phase snapshot includes the committed comment exactly once.
    let publicText = '', publicTimer: number | undefined;
    let stableActivity = this.state.activity;
    const publishComment = () => {
      publicTimer = undefined;
      if (this.state.pending !== id || this.stopped || !publicText) return;
      this.update({ activity: [...stableActivity, {status:'comment', text: publicText}], final:false });
    };
    const unsubscribeInteraction = host.onInteraction((key, event) => {
      if (key !== id || this.stopped) return;
      if (event.type === 'usage') snapshot = event.data;
      else if (event.type === 'accounts') currentAccounts = event.data;
      else if (event.type === 'reconnecting') this.update({ reconnecting: event.data });
      else if (event.type === 'commentary') {
        const first = !publicText;
        publicText += event.delta;
        if (first) publishComment();
        else publicTimer ??= window.setTimeout(publishComment, 40);
      } else if (event.type === 'activity') {
        window.clearTimeout(publicTimer);
        publicTimer = undefined;
        publicText = '';
        stableActivity = [...carried, ...event.data];
        window.clearTimeout(timer);
        timer = undefined;
        window.clearTimeout(saveTimer);
        saveTimer = undefined;
        epoch++;
        // An unphased provider may switch to a tool call after emitting text.
        // Drop only this request's provisional message, never a concurrent edit.
        if (savedRaw !== prefix) {
          checkpoint = checkpoint.then(async () => {
            checkTurn();
            doc.edit(version, [{ from: baseLength, to: doc.snapshot.text.length, insert: baseAnswer }], 'checkpoint:' + id);
            version = doc.snapshot.version;
            expected = doc.analysis;
            await doc.save();
          }).catch(e => this.update({ error: String(e) }));
        }
        partial = savedRaw = savedBody = prefix;
        this.update({ partial, compacting: false, activity: stableActivity, final: event.final });
      } else if (event.type === 'plan') this.update({ plan: event.data });
      else this.update({ inquiry: event.data && { ...event.data, replies: event.data.questions.map(() => ({ text: '' })) } });
    });
    const offInteraction = () => {
      window.clearTimeout(publicTimer);
      unsubscribeInteraction();
    };
    const off = host.onCompacting(key => { if (key === id && !this.stopped && !partial) this.update({ compacting: true }); });
    try {
      const tasks = page.tasks?.length ? await taskContext(originalPath, page.tasks) : [];
      this.check(version);
      const repaired = repairAgentBoundaries(doc.analysis, continuing ? liveId : undefined);
      const history = agentPage(repaired.model)!.messages;
      const prior = continuing && last?.state === 'streaming' ? history.slice(0, -2) : reuse ? history.slice(0, -1) : history;
      const turn: AgentTurn = { id, answerId: liveId, pagePath: originalPath, skillQuestion: draft, model, effort, verbosity, account,
        forceCompaction: compactNext,
        continuation: prefix || undefined, regenerate: action === 'regenerate', messages: [
        ...prior.map(({ role, text }) => agentInput(role, text)), { role: 'user', text: questionWithContext(draft, [...tasks, ...pins]) },
      ] };
      const change = continuing || reuse ? updateAgentPins(repaired.model, pins)
        : appendAgentMessage(repaired.model, 'user', draft, '', { pins, createdAt: new Date().toISOString() });
      // Probe a formula-bearing reply and the next question before committing.
      const text = repaired.model.text;
      const candidate = change ? analyzeMarkdown(text.slice(0, change.from) + change.insert + text.slice(change.to)) : repaired.model;
      writeAgentAnswer(candidate, liveId, prefix + '\n\\[x\\]\n\n$$y$$', '', name, {}, false);
      // All repairs precede the question or its pin trailer. Publish the
      // repairs and submission as a single version and a single undo step.
      const edits = [...repaired.changes];
      if (change) {
        const offset = text.length - doc.snapshot.text.length;
        edits.push({ from: change.from - offset, to: change.to - offset, insert: change.insert });
      }
      if (edits.length) doc.edit(version, edits, 'agent-question');
      submitted = true;
      version = doc.snapshot.version;
      expected = doc.analysis;
      baseLength = doc.snapshot.text.length;
      if (continuing && last?.state === 'streaming') {
        // A lookup may arrive after a checkpoint of unphased progress. Restore
        // the exact pre-continuation message, including the original tail marker.
        const interrupted = agentPage(expected)!.messages.at(-1)!;
        baseLength = expected.text.lastIndexOf('\n@', interrupted.from - 1) + 1;
        baseAnswer = expected.text.slice(baseLength);
      }
      await doc.save();
      checkTurn();
      const questionId = continuing && last?.state === 'streaming' ? page.messages.at(-2)!.id : agentPage(doc.analysis)?.messages.at(-1)?.id;
      const pageKey = [await vaultRequestIdentity(), page.id].join('.');
      checkTurn();
      if (!questionId) throw Error('请核对末条问题。');
      if (this.stopped) throw Error('已停止');
      activeSaves.add(flush);
      release = host.subscribe((key, text, topP) => {
        if (key !== id || this.stopped) return;
        currentTopP = topP;
        if (this.state.compacting) this.update({ compacting: false });
        const boundary = partial.slice(-3) + text;
        partial += text;
        schedule(!savedRaw || /(\x60{3}|~{3}|\$\$|\\\]|\n\n|\^[\w-]+\n)/.test(boundary));
        timer ??= window.setTimeout(() => { timer = undefined; this.update({ partial: projection() }); }, 65);
      });
      started = true;
      startedAt = performance.now();
      const { answer, topP, accounts, activity, usage, usageSnapshot, compressed, historyStats, usedSkills, skillWarning, interrupted } = await host.start(turn, pageKey);
      snapshot = usageSnapshot ?? snapshot;
      finalUsage = usage;
      currentTopP = topP;
      if (accounts?.length) currentAccounts = accounts;
      activeSaves.delete(flush);
      offInteraction();
      release(); release = undefined;
      await drain();
      partial = prefix + answer;
      if (this.stopped) throw Error('已停止');
      checkTurn();
      if (interrupted) {
        if (activity) this.update({ activity: [...carried, ...activity] });
        throw Error(interrupted);
      }
      const completed = activity?.length ? [...carried, ...activity] : this.state.activity;
      if (activity?.length) this.update({ activity: completed });
      await write(partial, false, epoch, usageDetails(false, usage));
      const reply = agentPage(doc.analysis)?.messages.at(-1);
      const savedRecords = completed.length && reply?.role === 'assistant'
        ? { ...this.state.records, [reply.id]: completed } : this.state.records;
      this.update({ records: savedRecords, activity: [], partial: '' });
      if (usage) {
        this.update({ usage: { ...usage, ...addUsage(this.state.usage, counts()) } });
        this.persistInfo();
      }
      this.update({ compressed, historyStats, usedSkills, skillWarning, retry: undefined });
      if (!this.stopped && !doc.snapshot.dirty && !doc.snapshot.conflict && doc.id === originalPath) {
        void host.memorySaved(id, questionId).catch(() => {});
      }
      this.update({ partial: '', error: '', backupId: undefined });
      nameAfterSave = () => this.namePage(originalPath, pageKey, turn, partial);
    } catch (error) {
      activeSaves.delete(flush);
      offInteraction(); release?.();
      await drain();
      let reason = error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '请求失败';
      if (this.stopped) reason = partial.trim() ? '已停止，可继续写或重新发送。' : '已停止，可重试。';
      if (!started) {
        reason = '未调用模型，问题已保留。' + reason;
      } else if (partial.trim()) {
        try {
          if (appended) { checkTurn(); await doc.save(); await retireBackup(partial); }
          else await write(partial, true, epoch, partial !== prefix || snapshot?.reports ? usageDetails(true) : undefined);
          reason = appended ? '回答已重新保存到笔记。' : reason + ' 已接收的内容已写入笔记，可点「继续写」。';
          this.update({ backupId: undefined });
        } catch (e) {
          const failure = e instanceof Error ? e.message : String(e);
          reason = await backup(partial, reason === failure ? reason : reason + ' ' + failure);
        }
      }
      // Tool-stage commentary is progress metadata. Keep it in activity so a
      // retry does not present a status sentence as an unfinished answer.
      const activity: AgentActivity[] = this.state.activity.map(row =>
        row.status === 'running' ? { ...row, status: 'interrupted' } : row);
      this.update({ activity, partial: appended ? '' : (partial || projection()), error: reason,
        ...(!appended && !this.interjection && {
          ...(!this.state.draft && { draft }),
          pins: [...pins, ...this.state.pins.filter(pin => !pins.some(p => samePin(p, pin)))],
        }),
        retry: submitted && !appended ? { version, draft } : started ? undefined : retry });
    } finally {
      offInteraction(); off(); window.clearTimeout(timer); release?.();
      this.update({ plan: undefined, inquiry: undefined, compacting: false, reconnecting: undefined });
      this.update({ pending: '' });
    }
    // A failed or preempted title must never mark a saved answer as failed.
    void nameAfterSave?.().catch(() => {});
  }
}
