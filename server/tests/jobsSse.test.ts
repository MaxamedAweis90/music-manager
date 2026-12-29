import http from 'node:http';
import express from 'express';
import request from 'supertest';
import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JobModel } from '../src/models/Job.js';
import { createJobsRouter } from '../src/routes/jobs.js';
import { createJobEventHub, type JobEventHub } from '../src/services/jobs/sseHub.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

let ctx: TestContext;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

beforeAll(async () => {
  ctx = await createTestContext();
});

afterAll(async () => {
  await ctx.close();
});

describe('job SSE stream', () => {
  it('sends the initial snapshot and periodic heartbeat comments', async () => {
    const hub = createJobEventHub();
    const router = createJobsRouter({ hub, heartbeatMs: 20 });
    const app = express();
    app.use('/jobs', router);
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('missing port');

    const job = await JobModel.create({
      type: 'import_url',
      status: 'queued',
      stage: 'queued',
      progress: 0,
      payload: { url: 'https://www.youtube.com/watch?v=heartbeat', preset: 'mp3_128' },
    });
    const jobId = job._id.toString();

    try {
      const result = await new Promise<{
        statusCode: number | undefined;
        headers: http.IncomingHttpHeaders;
        body: string;
      }>((resolve, reject) => {
        const req = http.get(
          {
            host: '127.0.0.1',
            port: address.port,
            path: `/jobs/${jobId}/events`,
          },
          (res) => {
            res.setEncoding('utf8');
            let body = '';
            const timer = setTimeout(() => {
              req.destroy();
              reject(new Error('Timed out waiting for heartbeat'));
            }, 3000);
            res.on('data', (chunk: string) => {
              body += chunk;
              if (body.includes('event: queued') && body.includes(': heartbeat')) {
                clearTimeout(timer);
                req.destroy();
                resolve({ statusCode: res.statusCode, headers: res.headers, body });
              }
            });
            res.on('error', (error) => {
              clearTimeout(timer);
              reject(error);
            });
          },
        );
        req.on('error', (error) => {
          if (error.message !== 'socket hang up') reject(error);
        });
      });

      expect(result.statusCode).toBe(200);
      expect(result.headers['content-type']).toMatch(/^text\/event-stream/);
      expect(result.headers['cache-control']).toContain('no-cache');
      expect(result.body).toContain('event: queued');
      expect(result.body).toContain('"jobId":"' + jobId + '"');
      expect(result.body).toContain('"stage":"queued"');
      expect(result.body).toContain('"progress":0');
      expect(result.body).toContain(': heartbeat');

      const deadline = Date.now() + 2000;
      while (hub.listenerCount(jobId) > 0 && Date.now() < deadline) {
        await delay(10);
      }
      expect(hub.listenerCount(jobId)).toBe(0);
    } finally {
      hub.clear();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('sends a terminal completed snapshot and ends the stream', async () => {
    const hub: JobEventHub = createJobEventHub();
    const router = createJobsRouter({ hub, heartbeatMs: 1000 });
    const app = express();
    app.use('/jobs', router);

    const trackId = new Types.ObjectId();
    const job = await JobModel.create({
      type: 'import_url',
      status: 'completed',
      stage: 'completed',
      progress: 100,
      trackId,
      result: { trackId: trackId.toString() },
      payload: { url: 'https://www.youtube.com/watch?v=done', preset: 'mp3_128' },
      finishedAt: new Date(),
    });

    const res = await request(app).get(`/jobs/${job._id.toString()}/events`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/event-stream/);
    expect(res.text).toContain('event: completed');
    expect(res.text).toContain(`"jobId":"${job._id.toString()}"`);
    expect(res.text).toContain(`"trackId":"${trackId.toString()}"`);
    expect(res.text).toContain('"progress":100');
  });
});
