import { z } from 'zod/v4';
import type { Transport } from './agentResponses';

const jobId = z.string().uuid();
const handle = z.string().regex(/^[0-9a-f]{64}$/);
const model = z.string().min(1).max(256);
const count = z.number().int().nonnegative();
const effort = z.enum(['high', 'low']);
export const testRequest = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('overview') }),
  z.strictObject({ action: z.literal('start'), sources: z.array(handle).min(1).max(64),
    model, rounds: count.min(1).max(10), effort }),
  z.strictObject({ action: z.enum(['status', 'rescore']), jobId }),
  z.strictObject({ action: z.literal('astraCheck'), account: handle, batch: z.boolean().optional() }),
]).refine(r => r.action !== 'start' ||
  (r.sources.length * r.rounds <= 64 && new Set(r.sources).size === r.sources.length));

const overview = z.object({
  sources: z.array(z.object({ id: handle, kind: z.enum(['account', 'api']), label: z.string(), models: z.array(model) })),
  astraAccounts: z.array(z.object({ id: handle, label: z.string() })).optional(),
  running: jobId.nullable(),
  history: z.array(z.object({ jobId, completedAt: count.nullable(), targetCount: count.nullable(),
    canRescore: z.boolean(), rounds: count.nullable(), effort: effort.nullable() })).max(50),
});
const astraTopP = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), value: z.number().min(0).max(1) }),
  z.object({ status: z.literal('error'), message: z.string() }),
]);
const astraAudio = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), http: count }),
  z.object({ status: z.literal('rejected'), http: count, stream: z.boolean() }),
  z.object({ status: z.literal('error'), message: z.string() }),
]);
const astraCheckReply = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), model, topP: astraTopP, audio: astraAudio }),
  z.object({ status: z.literal('error'), model: model.optional(), message: z.string() }),
]);
const report = z.object({
  jobId, state: z.enum(['running', 'completed', 'failed']).nullable(), done: count.nullable(), total: count.nullable(),
  scoreFailed: z.boolean(), unsaved: z.boolean(), rounds: count.nullable(), effort: effort.nullable(),
  rows: z.array(z.object({
    state: z.string().nullable(), label: z.string(), requested: z.string(), reported: z.array(z.string()),
    valid: count.nullable(), reason: z.string(), decision: z.string().nullable(), candidate: z.string().nullable(),
    hits: count.nullable(), scoredRounds: count.nullable().optional(), stable: z.boolean(), rounds: z.array(z.object({
      stable: z.boolean(),
      partial: z.boolean().optional(),
      usedProbes: count.nullable().optional(),
      candidates: z.array(z.object({
        model,
        probability: z.number().min(0).max(1).nullable(),
        score: z.number().nullable().optional(),
      })).max(5),
    })).max(10),
  })),
});
export type TestRequest = z.infer<typeof testRequest>;
export type TestOverview = z.infer<typeof overview>;
export type TestReport = z.infer<typeof report>;
export type AstraCheckReply = z.infer<typeof astraCheckReply>;
export type TestReply = TestOverview | TestReport | AstraCheckReply | { jobId: string };

// Only called after connectPlus has verified the server proof. A lost start
// response can still mean an active, billable job. Never retry it here.
export async function requestModelTest(fetch: Transport, base: string, secret: string, request: TestRequest): Promise<TestReply> {
  const timeout = request.action === 'rescore' ? 100000 : request.action === 'astraCheck' ? 95000 : 12000;
  const res = await fetch(base + 'model-test', {
    method: 'POST', redirect: 'error', credentials: 'omit', body: JSON.stringify(request),
    headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(timeout),
  }).catch(() => null);
  if (!res?.ok) {
    if (request.action === 'start') throw Error(res?.status === 409
      ? '来源已变化或已有任务，请刷新测试面板。' : '无法确认是否启动，请刷新查看进度和历史。');
    if (request.action === 'astraCheck') throw Error(res?.status === 409
      ? '账户列表已变化，请刷新测试面板。' : 'Astra 快测请求失败，请检查 codex-plus。');
    throw Error(request.action === 'rescore' ? '离线重算失败，请检查 codex-plus 和 Node.js。' : '无法读取模型测试，请刷新或检查 codex-plus。');
  }
  const schema = request.action === 'overview' ? overview
    : request.action === 'start' ? z.object({ jobId })
    : request.action === 'astraCheck' ? astraCheckReply
    : report;
  const parsed = schema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw Error('模型测试数据无效，请检查 codex-plus 版本。');
  return parsed.data;
}
