import fs from 'node:fs';
import type { NextFunction, Request, Response } from 'express';

export interface SendFileResponseOptions {
  filePath: string;
  size: number;
  contentType: string;
  status?: number;
  start?: number;
  end?: number;
  headOnly?: boolean;
  acceptRanges?: boolean;
  headers?: Record<string, string>;
}

/**
 * Streams a byte range from local disk with explicit headers. Handles client
 * disconnects without leaking file descriptors and clears response headers if
 * the file cannot be opened before anything was sent.
 */
export function sendFileResponse(
  req: Request,
  res: Response,
  next: NextFunction,
  options: SendFileResponseOptions,
): void {
  const { filePath, size, contentType, headOnly = req.method === 'HEAD' } = options;
  const start = options.start ?? 0;
  const end = options.end ?? Math.max(0, size - 1);
  const contentLength = size === 0 ? 0 : end - start + 1;
  const status = options.status ?? 200;
  const extraHeaders = options.headers ?? {};

  res.status(status);
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Length', String(contentLength));
  if (options.acceptRanges) res.setHeader('Accept-Ranges', 'bytes');
  for (const [name, value] of Object.entries(extraHeaders)) {
    res.setHeader(name, value);
  }

  if (headOnly || contentLength === 0) {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath, { start, end });
  let settled = false;

  const cleanup = (): void => {
    if (settled) return;
    settled = true;
    res.off('close', onClose);
    stream.off('error', onError);
  };

  const onClose = (): void => {
    cleanup();
    if (!stream.destroyed) stream.destroy();
  };

  const onError = (error: Error): void => {
    cleanup();
    if (!res.headersSent) {
      res.removeHeader('Content-Type');
      res.removeHeader('Content-Length');
      res.removeHeader('Accept-Ranges');
      for (const name of Object.keys(extraHeaders)) res.removeHeader(name);
      next(error);
      return;
    }
    res.destroy(error);
  };

  stream.once('error', onError);
  res.once('close', onClose);
  stream.once('end', cleanup);
  stream.pipe(res);
}
