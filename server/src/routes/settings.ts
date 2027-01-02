import { Router } from 'express';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { asyncHandler } from '../middleware/error.js';
import { getSettings, updateSettings, redactSettings, ensureVaultBrowsable } from '../services/settings.js';
import { config } from '../config.js';
import { broadcast } from '../services/realtime.js';
import { withVaultMaintenance } from '../services/vaultMaintenance.js';
import { drainFileUpdates } from '../services/fileupdates.js';
import { selectVaultWorkspace } from '../services/uistate.js';
import { z } from 'zod';
import { readVimSnippets, setVimSnippetEnabled } from '../services/vimSnippets.js';
import { readCssSnippets, readCssSnippet, setCssSnippetEnabled } from '../services/cssSnippets.js';
import { MCP_CONFIGURATION_PATH, readMcpPreferences, saveMcpPreferences } from '../services/mcpPreferences.js';
import { readHotkeys, patchHotkeys, HOTKEY_CONFIGURATION_PATH } from '../services/hotkeySettings.js';
import { readMarkdownSyntax, saveMarkdownSyntax, MARKDOWN_SYNTAX_FILE, MARKDOWN_SYNTAX_PATH } from '../services/markdownSyntax.js';
import { DebugLog } from '../services/debugLog.js';
import { effectiveUi, patchVaultUi } from '../services/vaultUi.js';
import { UiSettingsSchema } from '../contracts/uiSettings.js';
import { FilePlacementSchema } from '../contracts/filePlacement.js';
import { readVaultConfiguration } from '../services/vaultConfiguration.js';
import { gitPreferences, redactGitPreferences, saveGitPreferences } from '../services/gitPreferences.js';

let switchRuntime = async (_commit: () => Promise<void>): Promise<void> => { throw new Error('Vault switch runtime is not ready'); };
/** The server owns its existing watcher and index lifecycle. */
export function configureVaultSwitch(handler: typeof switchRuntime): void { switchRuntime = handler; }

export const settingsRouter = Router();
const debugLog = new DebugLog(path.join(config.dataDir, 'debug'));
settingsRouter.post('/debug', asyncHandler(async (req, res) => {
  if (!(await getSettings()).ui.debugRecording) throw Object.assign(new Error('调试记录未开启'), { status: 409 });
  const events = z.array(z.object({ session: z.string().max(80), sequence: z.number().int().nonnegative(),
    time: z.string().max(40), elapsed: z.number(), type: z.string().max(100), data: z.unknown() }).strict()).min(1).max(256).parse(req.body);
  if (Buffer.byteLength(JSON.stringify(events)) > 2 * 1024 * 1024) throw Object.assign(new Error('调试批次过大'), { status: 413 });
  await debugLog.append(events); res.json({ ok: true });
}));
settingsRouter.get('/debug', asyncHandler(async (_req, res) => { res.json({ text: await debugLog.read() }); }));
settingsRouter.delete('/debug', asyncHandler(async (_req, res) => { await debugLog.clear(); res.json({ ok: true }); }));
settingsRouter.get('/vim-snippets', asyncHandler(async (_req, res) => { res.json(await readVimSnippets()); }));
settingsRouter.put('/vim-snippets', asyncHandler(async (req, res) => {
  const input = z.object({ vault: z.string(), revision: z.string().optional(), name: z.string(), enabled: z.boolean() }).strict().parse(req.body);
  const value = await setVimSnippetEnabled(input);
  broadcast({ type: 'vault-configuration-changed', path: '.shale/vim.jsonc', event: 'change' });
  res.json(value);
}));
settingsRouter.get('/css-snippets', asyncHandler(async (_req, res) => { res.json(await readCssSnippets()); }));
settingsRouter.get('/embed-properties', asyncHandler(async (_req, res) => { res.json(await readVaultConfiguration('embeds.css', undefined, ['.css'])); }));
settingsRouter.put('/css-snippets', asyncHandler(async (req, res) => {
  const input = z.object({ source: z.object({ path: z.literal('appearance.json'), content: z.string().max(1024 * 1024),
    exists: z.boolean(), revision: z.string().optional(), vault: z.string() }).strict(), name: z.string(), enabled: z.boolean() }).strict().parse(req.body);
  const value = await setCssSnippetEnabled(input.source, input.name, input.enabled);
  broadcast({ type: 'vault-configuration-changed', path: '.shale/appearance.json', event: 'change' });
  res.json(value);
}));
settingsRouter.get('/css-snippets/:name', asyncHandler(async (req, res) => {
  const css = await readCssSnippet(req.params.name, String(req.query.vault ?? ''));
  res.setHeader('Cache-Control', 'no-cache'); res.type('text/css').send(css);
}));

settingsRouter.get('/mcp', asyncHandler(async (_req, res) => { res.json(await readMcpPreferences()); }));
settingsRouter.put('/mcp', asyncHandler(async (req, res) => {
  const input = z.object({ source: z.object({ path: z.literal('mcp.jsonc'), content: z.string().max(1024 * 1024),
    exists: z.boolean(), revision: z.string().optional(), vault: z.string() }).strict(), preferences: z.unknown() }).strict().parse(req.body);
  const value = await saveMcpPreferences(input.source, input.preferences);
  broadcast({ type: 'vault-configuration-changed', path: MCP_CONFIGURATION_PATH, event: 'change' });
  res.json(value);
}));

settingsRouter.get('/markdown-syntax', asyncHandler(async (_req, res) => { res.json(await readMarkdownSyntax()); }));
settingsRouter.put('/markdown-syntax', asyncHandler(async (req, res) => {
  const input = z.object({ source: z.object({ path: z.literal(MARKDOWN_SYNTAX_FILE), content: z.string().max(1024 * 1024),
    exists: z.boolean(), revision: z.string().optional(), vault: z.string() }).strict(), configuration: z.unknown() }).strict().parse(req.body);
  const value = await saveMarkdownSyntax(input.source, input.configuration);
  broadcast({ type: 'vault-configuration-changed', path: MARKDOWN_SYNTAX_PATH, event: 'change' });
  res.json(value);
}));

settingsRouter.get('/hotkeys', asyncHandler(async (_req, res) => { res.json(await readHotkeys()); }));
settingsRouter.put('/hotkeys', asyncHandler(async (req, res) => {
  const value = await patchHotkeys(req.body);
  broadcast({ type: 'vault-configuration-changed', path: HOTKEY_CONFIGURATION_PATH, event: 'change' });
  res.json(value);
}));

settingsRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const settings = await getSettings();
    res.json({ ...redactSettings(settings), ui: await effectiveUi(settings.ui), git: redactGitPreferences(await gitPreferences()) });
  }),
);

// Patch a subset of settings. Secret fields are only overwritten when present.
settingsRouter.put(
  '/',
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    if (body.git && body.vault?.path !== undefined)
      throw Object.assign(new Error('请先切换 Vault，再修改该 Vault 的 Git 配置'), { status: 400 });
    const ui = body.ui === undefined ? undefined : UiSettingsSchema.partial().strict().safeParse(body.ui);
    if (ui && !ui.success) throw Object.assign(new Error(ui.error.message), { status: 400 });
    if (body.vault?.path !== undefined && ui?.success && Object.keys(ui.data).length)
      throw Object.assign(new Error('请先切换笔记库，再修改外观'), {status: 400});
    const placement = FilePlacementSchema.partial().safeParse(body.vault ?? {});
    if (!placement.success) throw Object.assign(new Error(placement.error.message), { status: 400 });
    let previous = await getSettings();
    let previousRoot = previous.vault.path;
    // A changed vault.path turns the whole files API into read/write over that
    // tree, so constrain it to the allowed roots (same gate as Browse…) and
    // require it to be an existing directory before persisting.
    if (body.vault && typeof body.vault.path === 'string') {
      if (!body.vault.path.trim()) throw Object.assign(new Error('Vault path is required'), { status: 400 });
      await assertVaultPathAllowed(body.vault);
    }
    let updated = previous;
    const commit = async () => { updated = await updateSettings(async (d) => {
      if (body.vault) {
        Object.assign(d.vault, sanitizeVault(body.vault));
        ensureVaultBrowsable(d);
      }
      if (body.search) {
        const { chinese, ...rest } = body.search;
        Object.assign(d.search, rest);
        if (chinese) Object.assign(d.search.chinese, chinese);
      }
      if (ui?.success) await patchVaultUi(d.ui, ui.data);
    }); };
    if (typeof body.vault?.path === 'string') {
      await withVaultMaintenance(drainFileUpdates, async () => {
        // Existing settings requests may have completed while the lease drained.
        previous = await getSettings(); previousRoot = previous.vault.path;
        if (path.resolve(body.vault.path) === path.resolve(previousRoot)) { await commit(); return; }
        try {
          await switchRuntime(commit);
          await selectVaultWorkspace(previousRoot, updated.vault.path);
        } catch (error) {
          // Restore the same persisted settings and runtime before releasing
          // the editor lease if a new folder cannot be indexed or watched.
          await switchRuntime(async () => {
            await updateSettings(draft => { Object.assign(draft, previous); });
          });
          throw error;
        }
        broadcast({ type: 'vault-changed' });
      });
    } else {
      if (body.git) {
        await saveGitPreferences(body.git);
        broadcast({ type: 'vault-configuration-changed', path: '.shale/git.jsonc', event: 'change' });
      }
      // A Git-only edit belongs entirely to the Vault; avoid a second app-data write.
      if (Object.keys(body).some(key => key !== 'git')) await commit();
    }
    res.json({ ...redactSettings(updated), ui: await effectiveUi(updated.ui), git: redactGitPreferences(await gitPreferences()) });
  }),
);

function validateTrashPath(raw: string): string {
  const normalized = raw.replace(/\\/g, '/').trim().replace(/\/+$/, '');
  const parts = normalized.split('/');
  if (!normalized || normalized.startsWith('/') || raw.includes('\\') || raw.includes('\0') ||
      parts.some(p => !p || p === '.' || p === '..' || p.toLowerCase() === '.git')) {
    throw Object.assign(new Error('Trash directory must be a relative subfolder inside the vault'), { status: 400 });
  }
  return normalized;
}

function sanitizeVault(v: any) {
  const out: any = {};
  if (typeof v.path === 'string') out.path = v.path;
  if (typeof v.trash === 'string') out.trash = validateTrashPath(v.trash);
  if (v.deleteMode === 'trash' || v.deleteMode === 'permanent') out.deleteMode = v.deleteMode;
  Object.assign(out, FilePlacementSchema.partial().parse(v));
  if (Array.isArray(v.allowedRoots)) {
    // allowedRoots is the gate for vault.path / Browse, so keep it well-formed:
    // only non-empty strings, normalised to absolute paths. Drops anything else
    // instead of persisting garbage (objects/numbers) that later crash path.* .
    out.allowedRoots = v.allowedRoots
      .filter((r: unknown): r is string => typeof r === 'string' && r.trim() !== '')
      .map((r: string) => path.resolve(r));
  }
  return out;
}

/** The roots a new vault path may live under — mirrors GET /browse. */
async function effectiveRoots(newAllowed?: unknown): Promise<string[]> {
  // Server-configured `config.allowedRoots` is an immutable upper bound; request body cannot bypass it.
  if (config.allowedRoots.length) return config.allowedRoots.map((r) => path.resolve(r));
  const s = await getSettings();
  const fromBody = Array.isArray(newAllowed)
    ? (newAllowed as unknown[]).filter((r): r is string => typeof r === 'string' && r.trim() !== '')
    : [];
  const roots = s.vault.allowedRoots.length
    ? s.vault.allowedRoots
    : fromBody.length
      ? fromBody
      : [os.homedir()];
  return roots.map((r) => path.resolve(r));
}

async function resolveReal(p: string): Promise<string> {
  try { return await fs.realpath(p); } catch { return path.resolve(p); }
}

export async function assertVaultPathAllowed(v: any): Promise<void> {
  const target = path.resolve(String(v.path));
  const roots = await effectiveRoots(v.allowedRoots);
  const realTarget = await resolveReal(target);
  const realRoots = await Promise.all(roots.map(resolveReal));
  const within = realRoots.some((r) => realTarget === r || realTarget.startsWith(r + path.sep));
  if (!within) {
    throw Object.assign(new Error('Vault path is outside the allowed roots'), { status: 403 });
  }
  const st = await fs.stat(realTarget).catch(() => null);
  if (!st || !st.isDirectory()) {
    throw Object.assign(new Error('Vault path is not an existing directory'), { status: 400 });
  }
}

/** Safe folder browser for picking a vault path, limited to allowed roots. */
settingsRouter.get(
  '/browse',
  asyncHandler(async (req, res) => {
    const roots = await effectiveRoots();
    const dir = req.query.dir ? path.resolve(String(req.query.dir)) : roots[0];
    const realDir = await resolveReal(dir);
    const realRoots = await Promise.all(roots.map(resolveReal));

    const allowed = realRoots.some((rr) => realDir === rr || realDir.startsWith(rr + path.sep));
    if (!allowed) {
      res.status(403).json({ error: 'Path outside allowed roots', roots });
      return;
    }
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const folders = entries
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => ({ name: e.name, path: path.join(dir, e.name) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    res.json({ dir, parent: path.dirname(dir), roots, folders });
  }),
);
