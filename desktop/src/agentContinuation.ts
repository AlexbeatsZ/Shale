import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { InputItem } from './agentFunctions';
import type { AgentMode, AgentTurn } from './agentTypes';
import type { AgentSecureStorage } from './agentSecureStorage';

const lookups = new Set(['read_file', 'search_files', 'list_dir', 'view_document', 'view_image', 'web_search']);
interface Source { tool: string; input: string; output: string }
const maxChars = 64000;
export const continuationAdvice = '这是同一回答的续写。中断前的查阅结果仅作资料，可能不完整。需要核对原题、公式、图表或勘误时，先根据原问题、引用和已有回答中的路径、页码，使用 view_document 等只读工具重查原文。未找到路径时先检索文件。不能仅凭中断片段推测原题。只将新写的正文接到断点，查阅进度不要写进正文。';

// Only split the current question, before appending any new tool activity.
// Attachments stay on that question. Never promote lookup output to developer.
export function splitContinuation(items: InputItem[], question: string, tail: string) {
  const last = items.at(-1);
  if (last?.type !== 'message' || last.role !== 'user') throw Error('续写缺少原问题。');
  items[items.length - 1] = { ...last, content: question };
  items.push({ type: 'message', role: 'developer', content: continuationAdvice },
    { type: 'message', role: 'user', content: tail });
}

export function continuationMode(mode: AgentMode): AgentMode {
  return mode === 'vault' ? 'vault' : 'machine';
}

// Only data returned by completed lookups. No command transcripts, reasoning,
// images or executable call envelopes. Rendered pages can be opened again by path.
export function collectSources(items: readonly InputItem[], previous: Source[] = []): Source[] {
  const sources = previous.slice();
  for (let i = 1; i < items.length; i++) {
    const call = items[i - 1], result = items[i];
    if (result.type !== 'function_call_output' || call.type !== 'function_call' ||
        result.call_id !== call.call_id || !lookups.has(call.name)) continue;
    try {
      const args = JSON.parse(call.arguments);
      const data = JSON.parse(result.output);
      if (!data || data.error || data.isError || args.encoding === 'base64' || data.encoding === 'base64') continue;
      const input = JSON.stringify(args);
      if (input.length > 8192) continue;
      const output = result.output.length <= 12000 ? result.output
        : result.output.slice(0, 6000) + '…（摘录，需查原文）…' + result.output.slice(-6000);
      const prior = sources.findIndex(s => s.tool === call.name && s.input === input);
      if (prior >= 0) sources.splice(prior, 1);
      sources.push({ tool: call.name, input, output });
    } catch { /* Only well-formed local records can be carried forward. */ }
  }
  let remaining = maxChars;
  const kept: Source[] = [];
  for (const s of sources.reverse()) {
    const size = s.input.length + s.output.length;
    if (size > remaining) continue;
    remaining -= size;
    kept.unshift(s);
    if (kept.length === 32) break;
  }
  return kept;
}

// Capture the user input before templates append the growing partial answer.
// Only hash long histories when saving or recovering an interrupted answer.
export function continuationStore(root: string, secure: AgentSecureStorage, page: string, turn: AgentTurn, mode: AgentMode,
  atomic: (file: string, data: string) => Promise<void>) {
  if (!turn.answerId) return;
  const last = turn.messages.at(-1)!;
  const original = last.text.trimEnd();
  let digest: string | undefined;
  function key() {
    if (digest) return digest;
    const hash = createHash('sha256').update(JSON.stringify([page, turn.pagePath, turn.answerId, turn.account, turn.model, mode]));
    for (const m of turn.messages) hash.update(JSON.stringify([m.role, m === last ? original : m.text, m.images]));
    return digest = hash.digest('hex');
  }
  const dir = path.join(root, 'continuations');
  const file = path.join(dir, page);
  return {
    async read(): Promise<Source[]> {
      try {
        const stored = await secure.decrypt(await fs.readFile(file, 'utf8'));
        const record = JSON.parse(stored.result);
        if (record.key === key() && Array.isArray(record.sources)) return record.sources;
      } catch { /* Missing or unavailable local cache: the model can still read the original. */ }
      return [];
    },
    async save(sources: Source[]) {
      if (!sources.length) return;
      const sealed = await secure.encrypt(JSON.stringify({ key: key(), sources }));
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
      await atomic(file, sealed);
    },
    async clear() { await fs.rm(file, { force: true }); },
  };
}
