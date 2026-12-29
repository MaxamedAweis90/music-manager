import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JobModel } from '../src/models/Job.js';
import { TrackModel } from '../src/models/Track.js';
import { authenticateTestAgent } from './helpers/authAgent.js';
import { createFakeMediaEnv, type FakeMediaEnv } from './helpers/fakeYtDlp.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const PASSWORD = 'correct-horse-battery-staple';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let ctx: TestContext;
let fake: FakeMediaEnv;
let agent: ReturnType<typeof request.agent>;

beforeAll(async () => {
  fake = await createFakeMediaEnv();
  ctx = await createTestContext({
    STARTER_PASSWORD: PASSWORD,
    YT_DLP_BIN: fake.scriptPath,
    IMPORT_TIMEOUT_MS: '300',
  });
  const auth = await authenticateTestAgent(ctx);
  agent = auth.agent;
});

afterAll(async () => {
  await ctx.close();
  await fake.close();
});

describe('import job timeout', () => {
  it('fails the job on timeout and removes temp files', async () => {
    await fake.setVideos({
      hangvid: {
        mode: 'hang',
        title: 'Never Finishes',
        thumbnail: fake.coverUrl,
      },
    });

    const startedAt = Date.now();
    const startRes = await agent.post('/api/v1/tracks/import').send({
      url: 'https://www.youtube.com/watch?v=hangvid',
      preset: 'mp3_128',
    });
    expect(startRes.status).toBe(202);
    const jobId = startRes.body.jobId as string;

    let job = null;
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      job = await JobModel.findById(jobId).exec();
      if (job && job.status === 'failed') break;
      await delay(20);
    }

    expect(job).not.toBeNull();
    expect(job!.status).toBe('failed');
    expect(job!.stage).toBe('failed');
    expect(job!.error?.code).toBe('JOB_TIMEOUT');
    expect(job!.finishedAt).toBeInstanceOf(Date);
    expect(Date.now() - startedAt).toBeLessThan(5000);
    expect(await TrackModel.countDocuments()).toBe(0);

    expect(await fs.readdir(path.join(ctx.config.storageDir, 'tmp'))).toEqual([]);
    expect(await fs.readdir(path.join(ctx.config.storageDir, 'tracks'))).toEqual([]);
    expect(await fs.readdir(path.join(ctx.config.storageDir, 'covers'))).toEqual([]);
    await expect(
      fs.access(path.join(ctx.config.storageDir, 'tmp', jobId)),
    ).rejects.toThrow();
  });
});
