import { Router } from 'express';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createNativeMcpServer } from '../operations/mcpServer.js';
import { mcpInstructionNotes } from '../services/operations.js';
import { asyncHandler } from '../middleware/error.js';

// Stateless MCP shares the existing loopback listener and local-access guard.
export const mcpRouter = Router();
// No OAuth is provided locally; discovery must not fall through to SPA HTML.
mcpRouter.all(/^\/\.well-known\/(?:oauth-protected-resource|oauth-authorization-server)(?:\/.*)?$/, (_req, res) => {
  res.status(404).json({ error: 'not_found' });
});
// Read on each dispatch so an already running stdio client observes a toggle too.
export async function requireMcpEnabled() {
  const raw = await fs.readFile(path.join(config.dataDir, 'mcp-access.json'), 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (raw !== undefined && JSON.parse(raw)?.enabled !== true)
    throw Object.assign(new Error('此设备已关闭 MCP'), { status: 403 });
}
mcpRouter.post('/mcp', asyncHandler(async (req, res) => {
  await requireMcpEnabled();
  const notes = await mcpInstructionNotes(false).catch(() => []);
  const server = createNativeMcpServer(`http://127.0.0.1:${req.socket.localPort}`, notes);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.once('close', () => { void server.close().catch(error => console.error('[MCP close]', error)); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}));
mcpRouter.all('/mcp', (_req, res) => {
  res.status(405).setHeader('Allow', 'POST');
  res.json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Method not allowed' } });
});
