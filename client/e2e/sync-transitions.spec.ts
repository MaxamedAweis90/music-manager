import { expect, test, type Page, type Route } from '@playwright/test';
import { CREATED_AT, EMAIL, emptyPlayerSessionRoute, json, sse } from './helpers';

type StorageState = 'local_only' | 'synced' | 'db_only';
type StorageAction = 'push' | 'pull' | 'offload';

interface FixtureTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationSec: number;
  format: string;
  bitrateKbps: number | null;
  sizeBytes: number;
  sha256: string;
  sourceUrl: string;
  sourceId: string;
  preset: string;
  storageState: StorageState;
  categoryIds: string[];
  hasCover: boolean;
  createdAt: string;
  updatedAt: string;
}

function fixtureTrack(id: string, title: string, artist: string): FixtureTrack {
  return {
    id,
    title,
    artist,
    album: 'Mock Sessions',
    durationSec: 180,
    format: 'opus',
    bitrateKbps: 96,
    sizeBytes: 2_000_000,
    sha256: 'a'.repeat(64),
    sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    sourceId: 'dQw4w9WgXcQ',
    preset: 'opus_96',
    storageState: 'local_only',
    categoryIds: [],
    hasCover: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  };
}

function nextState(action: StorageAction): StorageState {
  switch (action) {
    case 'push':
    case 'pull':
      return 'synced';
    case 'offload':
      return 'db_only';
  }
}

async function mockApi(page: Page) {
  const tracks: FixtureTrack[] = [
    fixtureTrack('t1', 'Alpha Signal', 'The Waves'),
    fixtureTrack('t2', 'Beta Signal', 'Night Band'),
  ];
  const jobs = new Map<string, Record<string, unknown> | null>();
  const bulkBodies: Array<{ action: StorageAction; trackIds: string[] }> = [];
  let jobCounter = 0;

  await page.route('**/api/v1/**', async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();

    if (path === '/api/v1/auth/me' && method === 'GET') {
      await json(route, { email: EMAIL });
      return;
    }

    if (path === '/api/v1/player/session') {
      await emptyPlayerSessionRoute(route, method);
      return;
    }

    if (path === '/api/v1/categories' && method === 'GET') {
      await json(route, { items: [] });
      return;
    }

    if (path === '/api/v1/tracks' && method === 'GET') {
      const state = url.searchParams.get('storageState');
      const items = state
        ? tracks.filter((track) => track.storageState === state)
        : tracks;
      await json(route, { items, nextCursor: null });
      return;
    }

    if (path === '/api/v1/tracks/t1' && method === 'GET') {
      await json(route, { track: tracks[0] });
      return;
    }

    if (path === '/api/v1/tracks/t2' && method === 'GET') {
      await json(route, { track: tracks[1] });
      return;
    }

    const storageActionMatch = path.match(/^\/api\/v1\/tracks\/([^/]+)\/storage\/(push|pull|offload)$/);
    if (storageActionMatch && method === 'POST') {
      const trackId = decodeURIComponent(storageActionMatch[1]!);
      const action = storageActionMatch[2] as StorageAction;
      const track = tracks.find((item) => item.id === trackId);
      if (!track) {
        await json(route, { error: { code: 'TRACK_NOT_FOUND', message: 'Track not found' } }, 404);
        return;
      }
      track.storageState = nextState(action);
      track.updatedAt = new Date().toISOString();
      const jobId = `job-single-${++jobCounter}`;
      jobs.set(jobId, null);
      await json(route, { jobId }, 202);
      return;
    }

    if (path === '/api/v1/storage/bulk' && method === 'POST') {
      const body = request.postDataJSON() as { action: StorageAction; trackIds?: string[] };
      const trackIds = body.trackIds ?? [];
      bulkBodies.push({ action: body.action, trackIds: [...trackIds] });
      const entries = trackIds.map((trackId) => {
        const track = tracks.find((item) => item.id === trackId);
        if (trackId === 't2') {
          return {
            trackId,
            status: 'failed',
            error: { code: 'GRIDFS_UPLOAD_FAILED', message: 'GridFS upload failed' },
          };
        }
        if (track) {
          track.storageState = nextState(body.action);
          track.updatedAt = new Date().toISOString();
        }
        return {
          trackId,
          status: 'succeeded',
          storageState: track?.storageState ?? nextState(body.action),
        };
      });
      const jobId = `job-bulk-${++jobCounter}`;
      jobs.set(jobId, {
        action: body.action,
        total: trackIds.length,
        succeeded: entries.filter((entry) => entry.status === 'succeeded').length,
        failed: entries.filter((entry) => entry.status === 'failed').length,
        skipped: 0,
        entries,
      });
      await json(route, { jobId }, 202);
      return;
    }

    const eventsMatch = path.match(/^\/api\/v1\/jobs\/([^/]+)\/events$/);
    if (eventsMatch && method === 'GET') {
      const jobId = decodeURIComponent(eventsMatch[1]!);
      await sse(route, [
        { event: 'queued', data: { jobId, stage: 'queued', progress: 0 } },
        {
          event: 'completed',
          data: { jobId, stage: 'completed', progress: 100 },
        },
      ]);
      return;
    }

    const jobMatch = path.match(/^\/api\/v1\/jobs\/([^/]+)$/);
    if (jobMatch && method === 'GET') {
      const jobId = decodeURIComponent(jobMatch[1]!);
      if (!jobs.has(jobId)) {
        await json(route, { error: { code: 'JOB_NOT_FOUND', message: 'Job not found' } }, 404);
        return;
      }
      await json(route, {
        job: {
          id: jobId,
          type: 'storage',
          status: 'completed',
          stage: 'completed',
          progress: 100,
          message: null,
          trackId: null,
          result: jobs.get(jobId) ?? null,
          error: null,
          createdAt: CREATED_AT,
          startedAt: CREATED_AT,
          finishedAt: CREATED_AT,
        },
      });
      return;
    }

    await json(
      route,
      { error: { code: 'NOT_FOUND', message: `Unmocked route: ${method} ${path}` } },
      404,
    );
  });

  return { bulkBodies };
}

test('moves a track through local, synced, and database-only states from the track menu', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/library');

  const row = page.locator('li[data-track-id="t1"]');
  const badge = row.locator('[data-storage-state]');
  await expect(badge).toHaveAttribute('data-storage-state', 'local_only');

  async function runAction(action: string, expectedState: StorageState): Promise<void> {
    await page.getByRole('button', { name: 'Options for Alpha Signal' }).click();
    await page
      .getByRole('menuitem', { name: new RegExp(`${action} .*Alpha Signal`) })
      .click();
    await expect(badge).toHaveAttribute('data-storage-state', expectedState);
  }

  await runAction('Push', 'synced');
  await runAction('Offload', 'db_only');
  await runAction('Pull', 'synced');

  await expect(page.getByText('“Alpha Signal” is now available on local disk.')).toBeVisible();
});

test('runs a bulk storage action, updates successes, and reports per-track failures', async ({
  page,
}) => {
  const api = await mockApi(page);
  await page.goto('/library');

  await expect(page.locator('li[data-track-id]')).toHaveCount(2);
  await page.getByRole('checkbox', { name: 'Select Alpha Signal' }).check();
  await page.getByRole('checkbox', { name: 'Select Beta Signal' }).check();
  await expect(page.getByText('2 selected')).toBeVisible();

  await page.getByRole('button', { name: 'Push selected' }).click();

  await expect(page.getByText('Pushed to database')).toBeVisible();
  await expect(page.getByText('1 of 2 tracks processed · 1 failed')).toBeVisible();
  const failures = page.getByRole('list', { name: 'Bulk storage failures' });
  await expect(failures).toContainText('Beta Signal');
  await expect(failures).toContainText('GridFS upload failed');

  await expect(
    page.locator('li[data-track-id="t1"] [data-storage-state]'),
  ).toHaveAttribute('data-storage-state', 'synced');
  await expect(
    page.locator('li[data-track-id="t2"] [data-storage-state]'),
  ).toHaveAttribute('data-storage-state', 'local_only');
  expect(api.bulkBodies).toEqual([
    { action: 'push', trackIds: ['t1', 't2'] },
  ]);
});
