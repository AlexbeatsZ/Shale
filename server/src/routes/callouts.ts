import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/error.js';
import { readCalloutConfiguration, createCalloutConfiguration } from '../services/calloutConfiguration.js';

export const calloutsRouter = Router();
calloutsRouter.get('/', asyncHandler(async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(await readCalloutConfiguration());
}));
calloutsRouter.post('/', asyncHandler(async (req, res) => {
  const { vault } = z.object({ vault: z.string().min(1).max(100) }).strict().parse(req.body);
  res.json(await createCalloutConfiguration(vault));
}));
