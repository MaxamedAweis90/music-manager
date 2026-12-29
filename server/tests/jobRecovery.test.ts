import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JobModel } from '../src/models/Job.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

let ctx: TestContext;
let staleJobId = '';

beforeAll(async () => {
  ctx = await createTestContext(
    {},
    {
      beforeAppStart: async (config) => {
        const stale = await JobModel.create({
          type: 'import_url',
          status: 'running',
          stage: 'downloading',
          progress: 37,
          message: 'Downloading metadata',
          payload: {
            url: 'https://www.youtube.com/watch?v=stale',
            preset: 'mp3_128',
          },
          startedAt: new Date('2026-01-02T03:04:05.000Z'),
        });
        staleJobId = stale._id.toString();
        const tmpDir = path.join(config.storageDir, 'tmp');
        const partialDir = path.join(tmpDir, staleJobId);
        await fs.mkdir(partialDir, { recursive: true });
        await fs.writeFile(path.join(partialDir, 'partial.webm'), 'partial bytes');
        await fs.mkdir(path.join(tmpDir, 'orphan-dir'), { recursive: true });
        await fs.writeFile(path.join(tmpDir, 'orphan-dir', 'leftover'), 'x');
        await fs.writeFile(path.join(tmpDir, '.gitkeep'), '');
      },
    },
  );
});

afterAll(async () => {
  await ctx.close();
});

describe('job startup recovery', () => {
  it('marks stale running jobs as failed interrupted and cleans temp files', async () => {
    const job = await JobModel.findById(staleJobId).exec();
    expect(job).not.toBeNull();
    expect(job!.status).toBe('failed');
    expect(job!.stage).toBe('failed');
    expect(job!.message).toBeNull();
    expect(job!.progress).toBe(37);
    expect(job!.error?.code).toBe('JOB_INTERRUPTED');
    expect(job!.error?.message).toBe('Job interrupted by server restart');
    expect(job!.startedAt?.toISOString()).toBe('2026-01-02T03:04:05.000Z');
    expect(job!.finishedAt).toBeInstanceOf(Date);

    const tmpEntries = await fs.readdir(path.join(ctx.config.storageDir, 'tmp'));
    expect(tmpEntries).toEqual(['.gitkeep']);
    await expect(
      fs.access(path.join(ctx.config.storageDir, 'tmp', staleJobId)),
    ).rejects.toThrow();
    await expect(
      fs.access(path.join(ctx.config.storageDir, 'tmp', 'orphan-dir')),
    ).rejects.toThrow();
  });
});
