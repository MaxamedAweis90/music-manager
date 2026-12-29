import fs from 'node:fs';
import type { Readable } from 'node:stream';
import type { NextFunction, Request, Response } from 'express';
import type { Types } from 'mongoose';
import {
  openGridFSDownloadStream,
  type GridFSKind,
} from '../storage/gridfs.js';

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

export interface SendGridFSResponseOptions {
  kind: GridFSKind;
  fileId: Types.ObjectId;
  size: number;
  contentType: string;
  status?: number;
  start?: number;
  end?: number;
  headOnly?: boolean;
  acceptRanges?: boolean;
  headers?: Record<string, string>;
}

interface SendReadableOptions {
  contentType: string;
  size: number;
  status?: number;
  start?: number;
  end?: number;
  headOnly?: boolean;
  acceptRanges?: boolean;
  headers?: Record<string, string>;
  createStream: (range: { start: number; endExclusive: number }) => Readable;
}

function sendReadable(
  req: Request,
  res: Response,
  next: NextFunction,
  options: SendReadableOptions,
): void {
  const { contentType, size, headOnly = req.method === 'HEAD' } = options;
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

  const stream = options.createStream({ start, endExclusive: end + 1 });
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
  sendReadable(req, res, next, {
    ...options,
    createStream: ({ start, endExclusive }) =>
      fs.createReadStream(options.filePath, { start, end: endExclusive - 1 }),
  });
}

/**
 * Streams a byte range from a GridFS bucket. Uses the same explicit header and
 * disconnect behavior as local file responses.
 */
export function sendGridFSResponse(
  req: Request,
  res: Response,
  next: NextFunction,
  options: SendGridFSResponseOptions,
): void {
  sendReadable(req, res, next, {
    ...options,
    createStream: ({ start, endExclusive }) =>
      openGridFSDownloadStream(options.kind, options.fileId, {
        start,
        endExclusive,
      }),
  });
}
