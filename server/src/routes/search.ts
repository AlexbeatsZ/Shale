import { parseLinkTarget } from '@shale/markdown-core';
import { readCalloutConfiguration } from '../services/calloutConfiguration.js';
import { Router } from 'express';
import { asyncHandler } from '../middleware/error.js';
import { resolveVirtualDocument } from '../services/virtualDocuments.js';
import { qmd } from '../services/search.js';
import { backlinksFor, graphData, resolveLink } from '../services/links.js';
import { resolveIndexedTarget } from '../services/fileindex.js';
import { readPropertyTypes, setPropertyType } from '../services/propertytypes.js';
import { notifyIndexChanged } from '../services/realtime.js';
import { drainFileUpdates, rebuildFileIndexes } from '../services/fileupdates.js';
import { rebuildVaultIndex } from '../services/vaultindex.js';
import { catalog } from '../services/catalog.js';
import { getSettings } from '../services/settings.js';
import { resolveAgentOutput } from '../services/vaultFile.js';

export const searchRouter = Router();

searchRouter.get('/agent-task-links', asyncHandler(async (_req, res) => {
  await drainFileUpdates();
  const links: { page: string; tasks: string[] }[] = [];
  for (const [page, note] of catalog.notes) {
    if (note.agentTasks?.length) links.push({ page, tasks: note.agentTasks });
  }
  res.json(links);
}));

searchRouter.post('/agent-memory-sources', asyncHandler(async (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || ids.length > 512 || ids.some(id => typeof id !== 'string' || !/^msg-u-[a-f0-9]{32}$/.test(id)))
    throw Object.assign(new Error('Invalid question IDs'), { status: 400 });
  res.json(ids.map(id => {
    const result = catalog.resolve('^' + id);
    return result.status === 'resolved' ? result.path : null;
  }));
}));

searchRouter.post('/occupied-content-ids', asyncHandler(async (req, res) => {
  const names = req.body?.names;
  if (!Array.isArray(names) || names.some(id => typeof id !== 'string' || !id))
    throw Object.assign(new Error('Invalid identity list'), { status: 400 });
  res.json(catalog.occupiedContentIds(new Set<string>(names)));
}));

searchRouter.get('/content-reference-files', asyncHandler(async (req,res) => {
  let raw: unknown;
  try { raw = JSON.parse(String(req.query.ids ?? '[]')); }
  catch { throw Object.assign(new Error('Invalid identity list'), {status:400}); }
  if(!Array.isArray(raw)||raw.length>200||raw.some(id=>typeof id!=='string'))throw Object.assign(new Error('Invalid identity list'),{status:400});
  const ids=new Set(raw),paths:string[]=[];
  for(const [path,note] of catalog.notes)if(note.links.some(link=>{
    let decoded=link;try{decoded=decodeURIComponent(link);}catch{/* literal percent */}
    const fragment=parseLinkTarget(decoded).fragment;
    return fragment.startsWith('^')&&ids.has(fragment.slice(1));
  }))paths.push(path);
  res.json({paths});
}));

searchRouter.get(
  '/content-targets',
  asyncHandler(async (req, res) => {
    const query = String(req.query.query ?? ''), limit = Number(req.query.limit ?? 50);
    const path = typeof req.query.path === 'string' ? req.query.path : undefined;
    const preferred = typeof req.query.preferred === 'string' ? req.query.preferred : undefined;
    res.json({ targets: catalog.suggestContentTargets(query, limit, path, undefined, (await readCalloutConfiguration()).configuration, preferred),
      equations: catalog.suggestUnidentifiedEquations(query, limit, path, preferred) });
  }),
);

searchRouter.get(
  '/search',
  asyncHandler(async (req, res) => {
    const q = String(req.query.q ?? '');
    // limit omitted / 0 → return every match; the client renders them incrementally.
    const limit = Math.max(0, Number(req.query.limit ?? 0) || 0);
    const controller = new AbortController();
    const cancel = () => controller.abort();
    res.once('close', cancel);
    try {
      const hits = await qmd.search(q, limit, req.query.mode === 'pinyin' ? 'pinyin' : 'literal', controller.signal);
      if (!res.destroyed) res.json({ query: q, hits });
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      res.off('close', cancel);
    }
  }),
);

// Per-note match contexts for the rendered batch of results (Shale-style
// grouped search). Reads bodies lazily so broad queries stay cheap.
searchRouter.post(
  '/search/matches',
  asyncHandler(async (req, res) => {
    const { query, paths, matchCase, phrase, mode } = req.body ?? {};
    // phrase=true → match the whole query as one needle (e.g. unlinked mentions
    // look for the exact note title, not each word of it).
    const terms = phrase
      ? [String(query ?? '').trim()].filter((t) => t.length >= 2)
      : qmd.queryTerms(String(query ?? ''));
    const list = (Array.isArray(paths) ? paths : []).slice(0, 80).map((p) => String(p));
    const chinese = !phrase && mode === 'pinyin' ? (await getSettings()).search.chinese : undefined;
    const matches = await Promise.all(
      list.map((p) =>
        qmd.matchesFor(p, terms, {
          caseSensitive: !!matchCase,
          pinyin: chinese?.enabled ? chinese : undefined,
          pinyinQuery: chinese?.enabled ? qmd.queryText(String(query ?? '')) : undefined,
        }),
      ),
    );
    res.json({ matches });
  }),
);

searchRouter.get(
  '/tags',
  asyncHandler(async (_req, res) => {
    res.json({ tags: qmd.allTags() });
  }),
);

searchRouter.get(
  '/properties',
  asyncHandler(async (_req, res) => {
    res.json({ properties: qmd.allProperties() });
  }),
);

searchRouter.get(
  '/property-types',
  asyncHandler(async (_req, res) => {
    res.json(await readPropertyTypes());
  }),
);

searchRouter.post(
  '/property-types',
  asyncHandler(async (req, res) => {
    const { key, type, expected } = req.body ?? {};
    if (typeof key !== 'string' || typeof type !== 'string') {
      res.status(400).json({ error: 'key and type required' });
      return;
    }
    res.json(await setPropertyType(key, type, expected));
  }),
);

searchRouter.get(
  '/backlinks',
  asyncHandler(async (req, res) => {
    const rel = String(req.query.path ?? '');
    res.json({ path: rel, backlinks: backlinksFor(rel) });
  }),
);

searchRouter.get(
  '/resolve',
  asyncHandler(async (req, res) => {
    const target = String(req.query.target ?? '');
    const sourcePath = String(req.query.sourcePath ?? '');
    const physical = resolveIndexedTarget(target, sourcePath);
    let result = physical.status === 'missing' ? await resolveVirtualDocument(target, sourcePath) ?? physical : physical;
    if (result.status === 'missing') {
      const output = await resolveAgentOutput(parseLinkTarget(target).path);
      if (output) result = { ...result, status: 'resolved', path: output, candidates: [output] };
    }
    res.json({
      target,
      path: result.status === 'resolved' ? result.path : null,
      status: result.status,
      candidates: result.candidates,
      fragment: result.fragment,
      normalizedTarget: result.path,
      ...('targetOccurrences' in result && result.targetOccurrences ? { targetOccurrences: result.targetOccurrences } : {}),
    });
  }),
);

searchRouter.get(
  '/graph',
  asyncHandler(async (_req, res) => {
    res.json(graphData());
  }),
);

searchRouter.post(
  '/reindex',
  asyncHandler(async (_req, res) => {
    await rebuildFileIndexes(async () => {
      await rebuildVaultIndex();
    });
    notifyIndexChanged();
    res.json({ ok: true });
  }),
);

searchRouter.get(
  '/catalog',
  asyncHandler(async (_req, res) => {
    res.json({
      entries: [...catalog.entries.values()].map(({ path, kind, title, aliases, tags, headings }) => ({
        path,
        kind,
        title,
        aliases,
        tags,
        headings,
      })),
    });
  }),
);
