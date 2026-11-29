import { Router } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { getVaultRoot, resolveVaultPath, vaultPathKey } from '../services/vaultFile.js';
import { assertVaultIdentity } from '../services/vaultMaintenance.js';

/**
 * Unsaved-editor safety net. A note whose save keeps failing, or whose disk version differs, must never
 * exist only in renderer memory. Copies live in application data (not the Vault, never synced) and are
 * accepted even while the Vault maintenance lease refuses ordinary writes.
 */
export const draftsRouter = Router();
const KEEP_DISK_VERSIONS = 20;

async function locate(rel: unknown, identity: string | undefined): Promise<string> {
  if (typeof rel !== 'string' || !rel) throw Object.assign(new Error('path required'), { status: 400 });
  if (identity !== undefined) await assertVaultIdentity(identity);
  const root = await getVaultRoot();
  const relative = path.relative(root, await resolveVaultPath(root, rel));
  if (!relative || relative.startsWith('..')) throw Object.assign(new Error('Path escapes vault'), { status: 400 });
  return path.join(config.dataDir, 'drafts', createHash('sha256').update(vaultPathKey(root)).digest('hex').slice(0, 24), relative);
}

draftsRouter.post('/', async (req, res, next) => {
  try {
    const { path: rel, content, kind } = req.body ?? {};
    if (typeof content !== 'string' || !['draft', 'disk'].includes(kind)) throw Object.assign(new Error('content and kind required'), { status: 400 });
    const directory = await locate(rel, req.get('X-Vault-Identity') ?? undefined);
    await fs.mkdir(directory, { recursive: true });
    const name = kind === 'draft' ? 'draft.txt' : `disk-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`;
    const temporary = path.join(directory, `${name}.tmp-${randomUUID()}`);
    try { await fs.writeFile(temporary, content, 'utf8'); await fs.rename(temporary, path.join(directory, name)); }
    finally { await fs.unlink(temporary).catch(() => {}); }
    if (kind === 'disk') {
      const old = (await fs.readdir(directory)).filter(file => file.startsWith('disk-')).sort().slice(0, -KEEP_DISK_VERSIONS);
      for (const file of old) await fs.unlink(path.join(directory, file)).catch(() => {});
    }
    res.json({ ok: true, directory });
  } catch (error) { next(error); }
});

draftsRouter.delete('/', async (req, res, next) => {
  try {
    const directory = await locate(req.query.path, req.get('X-Vault-Identity') ?? undefined);
    await fs.unlink(path.join(directory, 'draft.txt')).catch(error => { if (error.code !== 'ENOENT') throw error; });
    res.json({ ok: true });
  } catch (error) { next(error); }
});
