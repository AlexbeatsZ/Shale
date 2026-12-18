import { createInterface } from 'node:readline';

const tool = {
  name: 'describe_sample',
  description: '统计一组实数的个数、极值、均值、中位数、总体标准差和样本标准差。仅有一个值时样本标准差为 null。',
  inputSchema: {
    type: 'object',
    properties: { values: { type: 'array', items: { type: 'number' }, minItems: 1, maxItems: 10000 } },
    required: ['values'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true },
};

function describe(values) {
  if (!Array.isArray(values) || !values.length || values.length > 10000 || !values.every(Number.isFinite))
    return { isError: true, content: [{ type: 'text', text: '请输入 1 到 10000 个有限实数。' }] };
  // Welford's update avoids subtracting nearly equal sums of squares.
  let count = 0, mean = 0, sum = 0;
  for (const value of values) {
    const difference = value - mean;
    mean += difference / ++count;
    sum += difference * (value - mean);
  }
  if (!Number.isFinite(sum))
    return { isError: true, content: [{ type: 'text', text: '数值超出计算范围，请先换算单位。' }] };
  values.sort((a, b) => a - b);
  const middle = Math.floor(count / 2);
  const result = {
    count, min: values[0], max: values.at(-1), mean,
    median: count % 2 ? values[middle] : values[middle - 1] / 2 + values[middle] / 2,
    populationStdDev: Math.sqrt(sum / count),
    sampleStdDev: count > 1 ? Math.sqrt(sum / (count - 1)) : null,
  };
  return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
}

const send = message => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
for await (const line of createInterface({ input: process.stdin })) {
  let request;
  try { request = JSON.parse(line); }
  catch { send({ id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
  if (request?.id == null) continue; // Notifications never receive a response.
  const { id, method, params } = request;
  if (method === 'initialize') {
    const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
    send({ id, result: {
      protocolVersion: versions.includes(params?.protocolVersion) ? params.protocolVersion : versions[0],
      capabilities: { tools: {} }, serverInfo: { name: 'study-stats', version: '1.0.0' },
    } });
  } else if (method === 'ping') send({ id, result: {} });
  else if (method === 'tools/list') send({ id, result: { tools: [tool] } });
  else if (method === 'tools/call' && params?.name === tool.name) send({ id, result: describe(params.arguments?.values) });
  else if (method === 'tools/call') send({ id, error: { code: -32602, message: 'Unknown tool' } });
  else send({ id, error: { code: -32601, message: 'Method not found' } });
}
