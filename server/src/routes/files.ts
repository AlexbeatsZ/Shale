import { promises as fs } from 'node:fs';
import { Router } from 'express';
import { checkBoardEditors } from '../services/operationWorkspace.js';
import { z } from 'zod';
import { SourceDocument, installFramePresentation } from '@shale/markdown-core';
import multer from 'multer';
import path from 'node:path';
import { asyncHandler } from '../middleware/error.js';
import * as vault from '../services/vault.js';
import { resolveInVault, listTree, isTextFile, readFileSnapshot, resolveDirCaseInsensitive, exists } from '../services/vaultFile.js';
import { getSettings } from '../services/settings.js';
import { resolveFile } from '../services/fileindex.js';
import { mimeFor } from '../services/mime.js';
import { sendFileWithRange } from '../services/httpfile.js';
import { vaultConfigurationIdentity } from '../services/vaultConfiguration.js';
import { defaultFileFolder, VaultFolderSchema } from '../contracts/filePlacement.js';
import type { TreeNode } from '../contracts.js';
import { describeVirtualDocuments, defaultVirtualManifest, saveVirtualManifest, disableVirtualDocument, validateVirtualManifestText, prepareVirtualSourceRename } from '../services/virtualDocuments.js';

export const filesRouter = Router();

// Browsers send multipart filenames as UTF-8; multer's latin1 default garbles CJK names.
// multer 2 supports this option; @types/multer has not declared it yet.
const uploadOptions: multer.Options & { defParamCharset: 'utf8' } = {
  storage: multer.memoryStorage(), defParamCharset: 'utf8', limits: { fileSize: 512 * 1024 * 1024 },
};
const upload = multer(uploadOptions);

filesRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json(await describeVirtualDocuments(await listTree()));
  }),
);

filesRouter.put('/virtual-document', asyncHandler(async (req, res) => {
  const { folder, manifest, revision } = req.body ?? {};
  if (typeof folder !== 'string' || revision !== undefined && typeof revision !== 'string')
    throw Object.assign(new Error('Invalid continuous document configuration'), { status: 400 });
  let next = manifest;
  if (next === undefined) {
    const root = await listTree(), stack = [root];
    let target: TreeNode | undefined;
    while (stack.length) { const node = stack.pop()!; if (node.path === folder) target = node; stack.push(...node.children ?? []); }
    if (!target || target.type !== 'folder') throw Object.assign(new Error('找不到资料文件夹'), { status: 404 });
    next = defaultVirtualManifest(target);
  }
  res.json({ ok: true, ...await saveVirtualManifest(folder, next, revision) });
}));
filesRouter.delete('/virtual-document', asyncHandler(async (req, res) => {
  const { folder, revision } = req.body ?? {};
  if (typeof folder !== 'string' || typeof revision !== 'string') throw Object.assign(new Error('Invalid configuration revision'), { status: 400 });
  res.json({ ok: true, trashed: await disableVirtualDocument(folder, revision) });
}));

filesRouter.get(
  '/content',
  asyncHandler(async (req, res) => {
    let rel = String(req.query.path ?? '');
    if (!rel) {
      res.status(400).json({ error: 'path required' });
      return;
    }
    // Only link resources opt into name lookup. File-identity reads have no
    // fallback if the requested path has been removed or moved.
    const sourcePath = req.query.sourcePath;
    if (typeof sourcePath === 'string' && (sourcePath || !(await exists(rel)))) {
      const resolved = resolveFile(rel, sourcePath);
      if (resolved) rel = resolved;
    }
    if (req.query.htmlPreview === '1') {
      if (!/\.html?$/i.test(rel)) throw Object.assign(new Error('需要 HTML 附件'), { status: 400 });
      const abs = await resolveInVault(rel), stat = await fs.stat(abs);
      if (stat.size > 8 * 1024 * 1024) throw Object.assign(new Error('HTML 附件超过 8 MiB'), { status: 413 });
      const html = await fs.readFile(abs, 'utf8');
      const token = String(req.query.resizeToken || '');
      if (!/^[a-f0-9-]{36}$/i.test(token)) throw Object.assign(new Error('无效的 HTML 预览请求'), { status: 400 });
      // A separate navigation response avoids inheriting the app's inline-script
      // policy. Its own opaque sandbox and offline CSP are strictly scoped here.
      res.setHeader('Content-Security-Policy', "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'");
      res.setHeader('X-Frame-Options', 'SAMEORIGIN'); res.setHeader('Cache-Control', 'no-store');
      const sizing = '<script>(' + installFramePresentation.toString() + ')(' + JSON.stringify(token) + ');</script>';
      res.type('html').send(/<\/body\s*>/i.test(html) ? html.replace(/<\/body\s*>/i, () => sizing + '</body>') : html + sizing);
    } else if (isTextFile(rel) && req.query.raw !== '1') {
      if (req.query.board === '1') await checkBoardEditors(rel);
      res.json({ path: rel, ...(await readFileSnapshot(rel)), encoding: 'utf8', vault: (await vaultConfigurationIdentity()).vault });
    } else {
      // Stream with Range support so embedded <video>/<audio> can seek.
      const abs = await resolveInVault(rel);
      await sendFileWithRange(req, res, abs, mimeFor(rel));
    }
  }),
);

const boardPatch = z.array(z.object({
  from: z.number().int().nonnegative(), to: z.number().int().nonnegative(), insert: z.string(),
})).min(1);

filesRouter.put(
  '/content',
  asyncHandler(async (req, res) => {
    const { path: rel, baseRevision, createOnly, boardChanges } = req.body ?? {};
    let content = req.body?.content;
    if (boardChanges !== undefined) {
      if (typeof rel !== 'string' || !/\.(?:md|board)$/i.test(rel) || typeof baseRevision !== 'string' ||
          createOnly || content !== undefined) throw Object.assign(new Error('无效白板修改'), { status: 400 });
      const changes = boardPatch.parse(boardChanges);
      const disk = await readFileSnapshot(rel);
      if (disk.revision !== baseRevision)
        throw Object.assign(new Error('白板已更改，请重新读取 state'), { status: 409, code: 'REVISION_CONFLICT' });
      const doc = new SourceDocument(disk.content);
      doc.apply(changes);
      content = doc.raw;
      // Approval may have taken time. Check the live windows immediately before
      // the standard revision-checked write, which also catches a racing save.
      await checkBoardEditors(rel);
    }
    if (typeof rel !== 'string' || typeof content !== 'string') {
      res.status(400).json({ error: 'path and content required' });
      return;
    }
    if (baseRevision !== undefined && typeof baseRevision !== 'string') {
      res.status(400).json({ error: 'baseRevision must be a string' });
      return;
    }
    if (createOnly !== undefined && (typeof createOnly !== 'boolean' || (createOnly && baseRevision !== undefined))) {
      res.status(400).json({ error: 'createOnly must be a boolean without baseRevision' }); return;
    }
    if (path.posix.basename(rel) === '.virtual-document.json') await validateVirtualManifestText(path.posix.dirname(rel), content);
    const snapshot = await vault.writeFileText(rel, content, baseRevision, { createOnly: createOnly === true });
    res.json({ ok: true, path: rel, ...snapshot });
  }),
);

filesRouter.post(
  '/folder',
  asyncHandler(async (req, res) => {
    const { path: rel } = req.body ?? {};
    if (typeof rel !== 'string') {
      res.status(400).json({ error: 'path required' });
      return;
    }
    await vault.createFolder(rel);
    res.json({ ok: true, path: rel });
  }),
);

filesRouter.post(
  '/upload',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    const selected = req.body?.dir ?? defaultFileFolder(settings.vault, String(req.body?.sourcePath ?? ''), true);
    const folder = VaultFolderSchema.safeParse(selected);
    if (!folder.success) throw Object.assign(new Error('请输入有效的附件文件夹路径'), { status: 400 });
    const dir = folder.data;
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'file required' });
      return;
    }
    // Reuse an existing folder that differs only in case (e.g. an Shale vault's
    // "Attachments") instead of creating a duplicate "attachments". See vaultFile.ts.
    const resolvedDir = dir ? await resolveDirCaseInsensitive(dir) : '';
    const rel = await vault.createFileBuffer(resolvedDir, path.posix.basename(file.originalname.replace(/\\/g, '/')), file.buffer);
    res.json({ ok: true, path: rel, size: file.size });
  }),
);

filesRouter.patch(
  '/rename',
  asyncHandler(async (req, res) => {
    const { from, to, baseRevision, virtualDocument } = req.body ?? {};
    if (typeof from !== 'string' || typeof to !== 'string') {
      res.status(400).json({ error: 'from and to required' });
      return;
    }
    if (baseRevision !== undefined && typeof baseRevision !== 'string') {
      res.status(400).json({ error: 'baseRevision must be a string' }); return;
    }
    if (virtualDocument !== undefined && (typeof virtualDocument?.path !== 'string' || typeof virtualDocument?.revision !== 'string'))
      throw Object.assign(new Error('Invalid continuous document identity'), { status: 400 });
    const updateManifest = virtualDocument ? await prepareVirtualSourceRename(virtualDocument.path, virtualDocument.revision, from, to) : undefined;
    await vault.rename(from, to, baseRevision, updateManifest);
    res.json({ ok: true, from, to });
  }),
);

filesRouter.patch(
  '/rename-batch',
  asyncHandler(async (req, res) => {
    const raw = req.body?.items;
    if (!Array.isArray(raw)) {
      res.status(400).json({ error: 'items array required' });
      return;
    }
    const items: { from: string; to: string }[] = [];
    for (const entry of raw) {
      if (!entry || typeof entry.from !== 'string' || typeof entry.to !== 'string') {
        res.status(400).json({ error: 'each item requires string from and to' });
        return;
      }
      items.push({ from: entry.from, to: entry.to });
    }
    const result = await vault.renameBatch(items);
    res.json({ ok: true, ...result });
  }),
);

filesRouter.post(
  '/copy',
  asyncHandler(async (req, res) => {
    const { from, to } = req.body ?? {};
    if (typeof from !== 'string' || typeof to !== 'string') {
      res.status(400).json({ error: 'from and to required' });
      return;
    }
    await vault.copy(from, to);
    res.json({ ok: true, from, to });
  }),
);

// --- Trash (FR-1) -----------------------------------------------------------
// Listed/mutated via dedicated /trash* routes; the plain DELETE / below either
// trashes or permanently removes depending on settings.vault.deleteMode.

filesRouter.get(
  '/trash',
  asyncHandler(async (_req, res) => {
    res.json({ items: await vault.listTrash() });
  }),
);

filesRouter.post(
  '/trash/restore',
  asyncHandler(async (req, res) => {
    const rel = String(req.body?.path ?? '');
    if (!rel) {
      res.status(400).json({ error: 'path required' });
      return;
    }
    const restored = await vault.restoreFromTrash(rel);
    res.json({ ok: true, restored });
  }),
);

// Permanently delete one trashed item.
filesRouter.delete(
  '/trash/item',
  asyncHandler(async (req, res) => {
    const rel = String(req.query.path ?? '');
    if (!rel) {
      res.status(400).json({ error: 'path required' });
      return;
    }
    await vault.deleteFromTrash(rel);
    res.json({ ok: true });
  }),
);

// Empty the whole trash.
filesRouter.delete(
  '/trash',
  asyncHandler(async (_req, res) => {
    await vault.emptyTrash();
    res.json({ ok: true });
  }),
);

filesRouter.delete(
  '/',
  asyncHandler(async (req, res) => {
    const rel = String(req.query.path ?? '');
    if (!rel) {
      res.status(400).json({ error: 'path required' });
      return;
    }
    const s = await getSettings();
    if (s.vault.deleteMode === 'permanent') {
      await vault.remove(rel);
      res.json({ ok: true, deleted: rel });
      return;
    }
    const dest = await vault.trash(rel);
    res.json({ ok: true, trashed: dest });
  }),
);
