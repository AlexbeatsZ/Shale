import { z } from 'zod/v4';
import type { AgentChecklist, AgentQuestion } from './agentTypes';

const line = (n: number) => z.string().trim().min(1).max(n);
const plan = z.strictObject({
  explanation: line(500).optional(),
  plan: z.array(z.strictObject({ step: line(240), status: z.enum(['pending', 'in_progress', 'completed']) })).min(1).max(24),
});
const questions = z.strictObject({
  questions: z.array(z.strictObject({
    id: line(64).regex(/^[a-zA-Z0-9_-]+$/), header: line(60).optional(), question: line(500),
    options: z.array(z.strictObject({ label: line(100), description: line(300).optional() })).max(10).optional(),
  })).min(1).max(5),
});
const search = z.strictObject({ query: line(200), offset: z.int().nonnegative().optional() });

function tool(name: string, description: string, schema: z.ZodType) {
  const { $schema, ...parameters } = z.toJSONSchema(schema);
  return { name, description, parameters };
}
export const interactionTools = [
  tool('update_plan', '复杂任务更新完整计划，最多一个 in_progress。普通进度直接用文字说明。', plan),
  tool('request_user_input', '仅当需要用户决定时提问，等待选择或自填。不要索要密码、密钥或操作授权。', questions),
];
export const searchTool = tool('tool_search', '搜索已启用的扩展。按名称或描述查询，* 列出全部，发现后按返回的参数调用。', search);

export function parsePlan(input: unknown): AgentChecklist {
  const data = plan.parse(input);
  if (data.plan.filter(s => s.status === 'in_progress').length > 1) throw Error('同一时间仅可进行一个步骤。');
  return data;
}

export function parseQuestions(input: unknown): AgentQuestion[] {
  const list = questions.parse(input).questions;
  if (new Set(list.map(q => q.id)).size !== list.length) throw Error('问题标识必须唯一。');
  return list;
}

export function discover<T extends { name: string; description: string }>(input: unknown, tools: T[]) {
  const { query, offset = 0 } = search.parse(input);
  const words = query.toLowerCase().split(/\s+/);
  const matches = query === '*' ? tools : tools.filter(t => words.some(w => (t.name + ' ' + t.description).toLowerCase().includes(w)));
  const found = matches.slice(offset, offset + 4);
  return { tools: found, next: offset + found.length < matches.length ? offset + found.length : undefined };
}

// Only the application window that started a turn may answer its current question.
export class AgentQuestions {
  private open = new Map<string, { owner: number; answer(values: unknown): void }>();
  ask(owner: number, token: string, list: AgentQuestion[], signal: AbortSignal) {
    signal.throwIfAborted();
    return new Promise<{ answers: Record<string, string> }>((resolve, reject) => {
      const close = () => { signal.removeEventListener('abort', cancel); this.open.delete(token); };
      const cancel = () => { close(); reject(signal.reason); };
      this.open.set(token, { owner, answer: values => {
        const checked = z.array(line(4096)).length(list.length).parse(values);
        close();
        resolve({ answers: Object.fromEntries(list.map((q, i) => [q.id, checked[i]])) });
      } });
      signal.addEventListener('abort', cancel, { once: true });
    });
  }
  respond(owner: number, token: string, values: unknown) {
    const current = this.open.get(token);
    if (!current || owner !== current.owner) throw Error('该提问已结束。');
    current.answer(values);
  }
}
