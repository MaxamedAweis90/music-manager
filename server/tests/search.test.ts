import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { isAbortError } from '../src/services/media/process.js';
import { searchYouTube } from '../src/services/media/search.js';
import { authenticateTestAgent } from './helpers/authAgent.js';
import { createFakeMediaEnv, type FakeMediaEnv } from './helpers/fakeYtDlp.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const PASSWORD = 'correct-horse-battery-staple';
const SEARCH_TIMEOUT_MS = 500;

let ctx: TestContext;
let fake: FakeMediaEnv;
let agent: ReturnType<typeof request.agent>;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

beforeAll(async () => {
  fake = await createFakeMediaEnv();
  ctx = await createTestContext({
    STARTER_PASSWORD: PASSWORD,
    YT_DLP_BIN: fake.scriptPath,
    YT_DLP_TIMEOUT_MS: String(SEARCH_TIMEOUT_MS),
  });
  const auth = await authenticateTestAgent(ctx);
  agent = auth.agent;
});

afterAll(async () => {
  await ctx.close();
  await fake.close();
});

beforeEach(async () => {
  await fake.setSearchMode('normal');
  await fake.setSearchResults([]);
});

describe('search hardening', () => {
  it('returns 504 YT_DLP_TIMEOUT when yt-dlp hangs', async () => {
    await fake.setSearchMode('hang');
    const startedAt = Date.now();
    const res = await agent.get('/api/v1/tracks/search?q=hang');
    expect(res.status).toBe(504);
    expect(res.body).toEqual({
      error: {
        code: 'YT_DLP_TIMEOUT',
        message: `YouTube search timed out after ${SEARCH_TIMEOUT_MS}ms`,
      },
    });
    expect(Date.now() - startedAt).toBeLessThan(5_000);
  });

  it('aborts the yt-dlp process when the caller signal is aborted', async () => {
    await fake.setSearchMode('hang');
    const controller = new AbortController();
    const search = searchYouTube(
      { ytDlpBin: fake.scriptPath, timeoutMs: 60_000 },
      'hang',
      controller.signal,
    );
    await delay(100);
    controller.abort();
    let caught: unknown;
    try {
      await search;
    } catch (error) {
      caught = error;
    }
    expect(isAbortError(caught)).toBe(true);
  });

  it('returns enriched results for a normal search', async () => {
    await fake.setSearchResults([
      { id: 'searchHit01', title: 'Search Hit', channel: 'Search Channel' },
    ]);
    const res = await agent.get('/api/v1/tracks/search?q=hit');
    expect(res.status).toBe(200);
    expect(res.body.entries).toEqual([
      expect.objectContaining({
        id: 'searchHit01',
        title: 'Search Hit',
        channel: 'Search Channel',
        downloadState: 'not_downloaded',
        trackId: null,
      }),
    ]);
  });
});
