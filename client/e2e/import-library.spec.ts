import { expect, test, type Page, type Route } from '@playwright/test';

const EMAIL = 'owner@example.com';
const IMPORT_URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const TRACK_ID = 'track-1';
const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

type StorageState = 'local_only' | 'db_only';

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

function fixtureTrack(storageState: StorageState): FixtureTrack {
  return {
    id: TRACK_ID,
    title: 'Fixture Signal',
    artist: 'Test Wave',
    album: 'Mock Sessions',
    durationSec: 184,
    format: 'opus',
    bitrateKbps: 96,
    sizeBytes: 2_211_840,
    sha256: 'b'.repeat(64),
    sourceUrl: IMPORT_URL,
    sourceId: 'dQw4w9WgXcQ',
    preset: 'opus_96',
    storageState,
    categoryIds: [],
    hasCover: true,
    createdAt: '2026-12-29T12:00:00.000Z',
    updatedAt: '2026-12-29T12:00:00.000Z',
  };
}

function sseBody(events: Array<{ event: string; data: Record<string, unknown> }>): string {
  return events
    .map(({ event, data }) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    .join('');
}

async function json(route: Route, body: unknown, status = 200): Promise<void> {
  await route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
}

async function sse(
  route: Route,
  events: Array<{ event: string; data: Record<string, unknown> }>,
): Promise<void> {
  await route.fulfill({
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
    },
    body: sseBody(events),
  });
}

async function mockApi(page: Page): Promise<{ getStorageState: () => StorageState }> {
  let imported = false;
  let storageState: StorageState = 'local_only';

  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();

    if (path === '/api/v1/auth/me' && method === 'GET') {
      await json(route, { email: EMAIL });
      return;
    }

    if (path === '/api/v1/categories' && method === 'GET') {
      await json(route, { items: [] });
      return;
    }

    if (path === '/api/v1/player/session') {
      if (method === 'GET') {
        await json(route, { session: null });
      } else if (method === 'PUT') {
        const body = request.postDataJSON() as Record<string, unknown>;
        await json(route, {
          session: { ...body, updatedAt: new Date().toISOString() },
        });
      } else {
        await json(route, { success: true });
      }
      return;
    }

    if (path === '/api/v1/tracks/search' && method === 'GET') {
      const q = url.searchParams.get('q')?.trim().toLowerCase() ?? '';
      const entries =
        q.length >= 2 && 'fixture signal'.includes(q)
          ? [
              {
                id: 'dQw4w9WgXcQ',
                title: 'Fixture Signal',
                channel: 'Test Wave',
                channelId: 'UCtestwave',
                duration: 184,
                thumbnail: '',
                url: IMPORT_URL,
                downloadState: imported ? 'downloaded' : 'not_downloaded',
                trackId: imported ? TRACK_ID : null,
              },
            ]
          : [];
      await json(route, { entries });
      return;
    }

    if (path === '/api/v1/tracks/import' && method === 'POST') {
      const body = request.postDataJSON() as { url?: string; preset?: string };
      expect(body).toEqual({ url: IMPORT_URL, preset: 'opus_96' });
      imported = true;
      await json(route, { jobId: 'job-import-1' }, 202);
      return;
    }

    if (path === '/api/v1/jobs/job-import-1/events' && method === 'GET') {
      await sse(route, [
        { event: 'queued', data: { jobId: 'job-import-1', stage: 'queued', progress: 0 } },
        {
          event: 'downloading',
          data: {
            jobId: 'job-import-1',
            stage: 'downloading',
            progress: 45,
            message: 'Fetching video metadata',
          },
        },
        {
          event: 'transcoding',
          data: {
            jobId: 'job-import-1',
            stage: 'transcoding',
            progress: 80,
            message: 'Transcoding audio',
          },
        },
        {
          event: 'completed',
          data: {
            jobId: 'job-import-1',
            stage: 'completed',
            progress: 100,
            trackId: TRACK_ID,
          },
        },
      ]);
      return;
    }

    if (path === '/api/v1/jobs/job-sync-1/events' && method === 'GET') {
      await sse(route, [
        { event: 'queued', data: { jobId: 'job-sync-1', stage: 'queued', progress: 0 } },
        {
          event: 'completed',
          data: {
            jobId: 'job-sync-1',
            stage: 'completed',
            progress: 100,
            trackId: TRACK_ID,
          },
        },
      ]);
      return;
    }

    if (path === '/api/v1/tracks' && method === 'GET') {
      if (!imported) {
        await json(route, { items: [], nextCursor: null });
        return;
      }
      const q = url.searchParams.get('q');
      const state = url.searchParams.get('storageState');
      const matchesSearch = !q || 'fixture signal'.includes(q.toLowerCase());
      const matchesState = !state || state === storageState;
      await json(route, {
        items: matchesSearch && matchesState ? [fixtureTrack(storageState)] : [],
        nextCursor: null,
      });
      return;
    }

    if (path === `/api/v1/tracks/${TRACK_ID}` && method === 'GET') {
      if (!imported) {
        await json(route, { error: { code: 'TRACK_NOT_FOUND', message: 'Track not found' } }, 404);
        return;
      }
      await json(route, { track: fixtureTrack(storageState) });
      return;
    }

    if (path === `/api/v1/tracks/${TRACK_ID}/cover` && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: Buffer.from(PNG_1X1, 'base64'),
      });
      return;
    }

    if (path === `/api/v1/tracks/${TRACK_ID}/storage/offload` && method === 'POST') {
      storageState = 'db_only';
      await json(route, { jobId: 'job-sync-1' }, 202);
      return;
    }

    await json(
      route,
      { error: { code: 'NOT_FOUND', message: `Unmocked route: ${method} ${path}` } },
      404,
    );
  });

  return { getStorageState: () => storageState };
}

test('imports a fixture track, opens it in the library, and offloads it to GridFS', async ({
  page,
}) => {
  const api = await mockApi(page);

  await page.goto('/library');
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your library is waiting' })).toBeVisible();

  await page.getByRole('link', { name: 'Open Import' }).click();
  await expect(page.getByRole('heading', { name: 'Import', level: 1 })).toBeVisible();

  await page.getByLabel('Search YouTube').fill('fixture');
  const result = page.locator('[data-search-result-id="dQw4w9WgXcQ"]');
  await expect(result).toBeVisible();
  await result
    .getByRole('button', { name: 'Download options for Fixture Signal' })
    .click();
  await page.getByRole('button', { name: /Opus 96 kbps/ }).click();

  const newTrackLink = page.getByRole('link', { name: 'Open new track in library' });
  await expect(newTrackLink).toBeVisible();
  await expect(page.getByText('Import complete')).toBeVisible();
  await expect(
    page.getByRole('progressbar', { name: 'Import progress for Fixture Signal' }),
  ).toHaveAttribute('aria-valuenow', '100');

  await newTrackLink.click();
  await expect(page).toHaveURL(new RegExp(`/library\\?track=${TRACK_ID}$`));

  const spotlight = page.getByRole('region', { name: 'New in your library' });
  await expect(spotlight).toBeVisible();
  await expect(spotlight.getByText('Fixture Signal')).toBeVisible();
  await expect(spotlight.getByAltText('Fixture Signal cover art')).toBeVisible();

  const row = page.locator(`li[data-track-id="${TRACK_ID}"]`);
  await expect(row).toBeVisible();
  await expect(row.getByText('Fixture Signal')).toBeVisible();
  await expect(row.getByText('Local only')).toBeVisible();
  await row.getByRole('button', { name: `Options for Fixture Signal` }).click();
  await expect(row.getByRole('menuitem', { name: /Push/ })).toBeVisible();

  await row.getByRole('menuitem', { name: /Offload/ }).click();
  await expect(row.getByText('DB only')).toBeVisible();
  await row.getByRole('button', { name: `Options for Fixture Signal` }).click();
  await expect(row.getByRole('menuitem', { name: /Pull/ })).toBeVisible();
  await expect(page.getByText('Offloaded local files')).toBeVisible();
  expect(api.getStorageState()).toBe('db_only');

  await page.getByLabel('Search tracks').fill('fixture');
  await expect(row).toBeVisible();
  await page.getByLabel('Search tracks').fill('missing');
  await expect(page.getByRole('heading', { name: 'No tracks match' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear search and filters' }).click();
  await expect(row).toBeVisible();
});
