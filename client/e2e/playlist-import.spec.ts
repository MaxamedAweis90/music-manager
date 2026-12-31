import { expect, test, type Page, type Route } from '@playwright/test';
import { CREATED_AT, EMAIL, emptyPlayerSessionRoute, json, png, sse } from './helpers';

const PLAYLIST_URL = 'https://www.youtube.com/playlist?list=PL1234567890abcdef';
const IMPORT_JOB_ID = 'job-playlist-1';
const CUSTOM_NAME = 'Road Mix Custom';

const PREVIEW_ENTRIES = [
  {
    index: 0,
    url: 'https://www.youtube.com/watch?v=video001',
    sourceId: 'video001',
    title: 'First Track',
  },
  {
    index: 1,
    url: 'https://www.youtube.com/watch?v=video002',
    sourceId: 'video002',
    title: 'Second Track',
  },
  {
    index: 2,
    url: 'https://www.youtube.com/watch?v=video003',
    sourceId: 'video003',
    title: 'Third Track',
  },
];

const IMPORTED_TRACK = {
  id: 'track-1',
  title: 'First Track',
  artist: 'Chart Wave',
  album: 'Road Mix Custom',
  durationSec: 180,
  format: 'opus',
  bitrateKbps: 64,
  sizeBytes: 1_500_000,
  sha256: 'c'.repeat(64),
  sourceUrl: 'https://www.youtube.com/watch?v=video001',
  sourceId: 'video001',
  preset: 'opus_64',
  storageState: 'local_only',
  categoryIds: [],
  hasCover: false,
  createdAt: CREATED_AT,
  updatedAt: CREATED_AT,
};

interface MockOptions {
  previewError?: { status: number; code: string; message: string };
}

async function mockApi(page: Page, options: MockOptions = {}) {
  const previewBodies: Array<Record<string, unknown>> = [];
  const importBodies: Array<Record<string, unknown>> = [];
  let imported = false;

  // Playlist previews render YouTube thumbnails; keep them local and offline.
  await page.route('**/i.ytimg.com/**', (route) => png(route));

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
      await json(route, {
        items: imported ? [IMPORTED_TRACK] : [],
        nextCursor: null,
      });
      return;
    }

    if (path === '/api/v1/playlists' && method === 'GET') {
      await json(route, {
        items: imported
          ? [
              {
                id: 'p1',
                name: CUSTOM_NAME,
                description: '',
                trackIds: ['track-1'],
                trackCount: 1,
                createdAt: CREATED_AT,
                updatedAt: CREATED_AT,
              },
            ]
          : [],
      });
      return;
    }

    if (path === '/api/v1/playlists/import/preview' && method === 'POST') {
      previewBodies.push(request.postDataJSON() as Record<string, unknown>);
      if (options.previewError) {
        await json(
          route,
          {
            error: {
              code: options.previewError.code,
              message: options.previewError.message,
            },
          },
          options.previewError.status,
        );
        return;
      }
      await json(route, { title: 'Road Mix', entries: PREVIEW_ENTRIES });
      return;
    }

    if (path === '/api/v1/playlists/import' && method === 'POST') {
      importBodies.push(request.postDataJSON() as Record<string, unknown>);
      imported = true;
      await json(route, { jobId: IMPORT_JOB_ID }, 202);
      return;
    }

    if (path === `/api/v1/jobs/${IMPORT_JOB_ID}/events` && method === 'GET') {
      await sse(route, [
        { event: 'queued', data: { jobId: IMPORT_JOB_ID, stage: 'queued', progress: 0 } },
        {
          event: 'importing',
          data: {
            jobId: IMPORT_JOB_ID,
            stage: 'importing',
            progress: 50,
            message: 'Importing 1 of 2',
          },
        },
        {
          event: 'completed',
          data: {
            jobId: IMPORT_JOB_ID,
            stage: 'completed',
            progress: 100,
          },
        },
      ]);
      return;
    }

    if (path === `/api/v1/jobs/${IMPORT_JOB_ID}` && method === 'GET') {
      await json(route, {
        job: {
          id: IMPORT_JOB_ID,
          type: 'playlist_import',
          status: 'completed',
          stage: 'completed',
          progress: 100,
          message: null,
          trackId: null,
          result: {
            playlistId: 'p1',
            playlistTitle: CUSTOM_NAME,
            sourceUrl: PLAYLIST_URL,
            total: 2,
            imported: 1,
            failed: 1,
            skipped: 0,
            entries: [
              {
                index: 0,
                url: PREVIEW_ENTRIES[0]!.url,
                sourceId: 'video001',
                title: 'First Track',
                status: 'imported',
                trackId: 'track-1',
                jobId: 'job-import-1',
              },
              {
                index: 2,
                url: PREVIEW_ENTRIES[2]!.url,
                sourceId: 'video003',
                title: 'Third Track',
                status: 'failed',
                error: 'Download unavailable',
              },
            ],
          },
          error: null,
          createdAt: CREATED_AT,
          startedAt: CREATED_AT,
          finishedAt: CREATED_AT,
        },
      });
      return;
    }

    if (path === '/api/v1/playlists/p1' && method === 'GET') {
      imported = true;
      await json(route, {
        playlist: {
          id: 'p1',
          name: CUSTOM_NAME,
          description: '',
          trackIds: ['track-1'],
          trackCount: 1,
          createdAt: CREATED_AT,
          updatedAt: CREATED_AT,
        },
        tracks: [IMPORTED_TRACK],
      });
      return;
    }

    await json(
      route,
      { error: { code: 'NOT_FOUND', message: `Unmocked route: ${method} ${path}` } },
      404,
    );
  });

  return { previewBodies, importBodies };
}

test('previews playlist entries, imports a selected subset, and shows the per-entry report', async ({
  page,
}) => {
  const api = await mockApi(page);

  await page.goto('/playlists');
  await expect(page.getByRole('heading', { name: 'Playlists', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Import playlist' }).click();

  const dialog = page.getByRole('dialog', { name: 'Import playlist' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Playlist URL').fill(PLAYLIST_URL);
  await dialog.getByRole('button', { name: 'Preview entries' }).click();

  const entries = dialog.getByRole('list', { name: 'Playlist entries' });
  await expect(dialog.getByText('Road Mix', { exact: true })).toBeVisible();
  await expect(entries.locator('li')).toHaveCount(3);
  await expect(dialog.getByText('3 of 3 selected')).toBeVisible();

  await entries.locator('li').nth(1).getByRole('checkbox').uncheck();
  await expect(dialog.getByText('2 of 3 selected')).toBeVisible();

  await dialog.getByLabel('Playlist name (optional)').fill(CUSTOM_NAME);
  await dialog.getByLabel('Quality preset').selectOption('opus_64');
  await dialog.getByRole('button', { name: 'Import selected (2)' }).click();

  await expect(dialog.getByText('1 imported · 1 failed · 0 skipped · 2 total')).toBeVisible();
  const resultEntries = dialog.getByRole('list', { name: 'Playlist import entries' });
  await expect(resultEntries.locator('li[data-entry-status="imported"]')).toContainText(
    'First Track',
  );
  const failedEntry = resultEntries.locator('li[data-entry-status="failed"]');
  await expect(failedEntry).toContainText('Third Track');
  await expect(failedEntry).toContainText('Download unavailable');

  expect(api.previewBodies).toEqual([{ url: PLAYLIST_URL }]);
  expect(api.importBodies).toEqual([
    {
      url: PLAYLIST_URL,
      preset: 'opus_64',
      name: CUSTOM_NAME,
      entryIndices: [0, 2],
    },
  ]);

  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('heading', { name: CUSTOM_NAME })).toBeVisible();
  await expect(page.locator('ul[aria-label="Tracks in Road Mix Custom"]')).toContainText(
    'First Track',
  );
});

test('surfaces playlist preview timeout errors without leaving the dialog', async ({
  page,
}) => {
  await mockApi(page, {
    previewError: {
      status: 504,
      code: 'YT_DLP_TIMEOUT',
      message: 'Playlist preview timed out.',
    },
  });

  await page.goto('/playlists');
  await page.getByRole('button', { name: 'Import playlist' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import playlist' });
  await dialog.getByLabel('Playlist URL').fill(PLAYLIST_URL);
  await dialog.getByRole('button', { name: 'Preview entries' }).click();

  await expect(dialog.getByRole('alert')).toContainText('Playlist preview timed out.');
  await expect(dialog.getByRole('list', { name: 'Playlist entries' })).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).not.toBeVisible();
});
