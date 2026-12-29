import crypto from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import type { Stats } from 'node:fs';
import path from 'node:path';
import { throwIfAborted } from '../media/process.js';

export function resolveInsideDirectory(baseDir: string, fileName: string): string | null {
  if (!fileName || fileName.includes('\0') || path.isAbsolute(fileName)) return null;
  const base = path.resolve(baseDir);
  const resolved = path.resolve(base, fileName);
  if (resolved === base || !resolved.startsWith(`${base}${path.sep}`)) return null;
  return resolved;
}

export async function statRegularFile(filePath: string): Promise<Stats | null> {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile() ? stat : null;
  } catch {
    return null;
  }
}

export interface FileHashResult {
  sha256: string;
  sizeBytes: number;
}

export async function hashLocalFile(
  filePath: string,
  signal?: AbortSignal,
): Promise<FileHashResult> {
  throwIfAborted(signal);
  const stat = await fs.stat(filePath);
  const hash = crypto.createHash('sha256');
  const stream = createReadStream(filePath);
  try {
    for await (const chunk of stream) {
      throwIfAborted(signal);
      hash.update(chunk as Buffer);
    }
  } catch (error) {
    stream.destroy();
    throw error;
  }
  return { sha256: hash.digest('hex'), sizeBytes: stat.size };
}
