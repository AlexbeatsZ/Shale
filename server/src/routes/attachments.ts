import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/error.js';
import { AttachmentCleanupService } from '../services/attachment-cleanup/service.js';

const executeSchema = z.object({
  token: z.string().uuid(), paths: z.array(z.string().min(1).max(2048)).min(1).max(10_000),
  confirm: z.literal(true),
}).strict();

/** Mount once at /api/attachments after the coordinator supplies the real mutation lease. */
export function createAttachmentsRouter(service: AttachmentCleanupService) {
  const router = Router();
  // Only a local image-only scan; no user-selectable folders or extension filters.
  router.post('/scan', asyncHandler(async (_req, res) => {
    res.json(await service.preview('local'));
  }));
  router.post('/execute', asyncHandler(async (req, res) => {
    const parsed = executeSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: '需要有效扫描令牌、选中路径及明确确认', code: 'CLEANUP_NOT_STARTED' }); return; }
    try { res.json(await service.execute(parsed.data.token, parsed.data.paths, 'local')); }
    catch (error) {
      const failure = error as Error & { code?: string; status?: number };
      if (failure.code !== 'CLEANUP_NOT_STARTED') throw error;
      res.status(failure.status ?? 409).json({ error: failure.message, code: failure.code });
    }
  }));
  return router;
}
