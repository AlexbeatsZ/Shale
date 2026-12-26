import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';

/**
 * Serve a binary file with HTTP Range support so embedded `<video>`/`<audio>`
 * can seek: browsers (Safari especially) request `Range: bytes=…` and need a
 * 206 partial response, otherwise the scrubber and playback break. Streams the
 * file instead of buffering it — vault media can be hundreds of MB.
 */
export async function sendFileWithRange(
  req: Request,
  res: Response,
  absPath: string,
  mime: string,
  extraHeaders: Record<string, string> = {},
): Promise<void> {
  const { size } = await stat(absPath);
  res.setHeader('Content-Type', mime);
  res.setHeader('Accept-Ranges', 'bytes');
  for (const [k, v] of Object.entries(extraHeaders)) res.setHeader(k, v);

  const streamToResponse = async (opts?: { start: number; end: number }) => {
    try {
      await pipeline(createReadStream(absPath, opts), res);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      // Normal when media/PDF players abort a range fetch mid-stream.
      if ((code === 'ERR_STREAM_PREMATURE_CLOSE' || code === 'ECONNRESET' || code === 'EPIPE') && (res.destroyed || req.destroyed)) return;
      throw error;
    }
  };

  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (m && (m[1] || m[2])) {
    let start: number;
    let end: number;
    if (!m[1] && m[2]) {
      // RFC 9110 suffix-byte-range-spec: `bytes=-N` requests the final N bytes.
      const suffix = Number(m[2]);
      if (!Number.isFinite(suffix) || suffix <= 0 || size === 0) {
        res.status(416).setHeader('Content-Range', `bytes */${size}`).end();
        return;
      }
      start = Math.max(0, size - suffix);
      end = size - 1;
    } else {
      start = Number(m[1]);
      end = Math.min(m[2] ? Number(m[2]) : size - 1, size - 1);
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
      res.status(416).setHeader('Content-Range', `bytes */${size}`).end();
      return;
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
    res.setHeader('Content-Length', String(end - start + 1));
    await streamToResponse({ start, end });
    return;
  }
  res.setHeader('Content-Length', String(size));
  await streamToResponse();
}
