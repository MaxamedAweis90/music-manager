import fs from 'node:fs/promises';
import path from 'node:path';

export const STORAGE_SUBDIRS = ['tracks', 'covers', 'tmp'] as const;

export async function ensureStorageDirs(storageDir: string): Promise<void> {
  await Promise.all(
    STORAGE_SUBDIRS.map((subdir) =>
      fs.mkdir(path.join(storageDir, subdir), { recursive: true }),
    ),
  );
}
