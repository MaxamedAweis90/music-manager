import { expect, test, type Page, type Route } from '@playwright/test';
import { CREATED_AT, EMAIL, emptyPlayerSessionRoute, json, sse } from './helpers';

const SCAN_JOB_ID = 'job-scan-1';
const APPLY_JOB_ID = 'job-apply-1';

function buildReport() {
  return {
    scannedAt: '2026-12-30T09:00:00.000Z',
    trackCount: 2,
    scanned: {
      localAudioFiles: 3,
      localCoverFiles: 2,
      gridfsAudioFiles: 2,
      gridfsCoverFiles: 2,
    },
    orphans: {
      local: [{ kind: 'audio', file: 'orphan.opus', sizeBytes: 1024 }],
      gridfs: [{ kind: 'cover', id: 'gfs-1', filename: 'old-cover.jpg', sizeBytes: 2048 }],
    },
    missing: {
      local: [],
      gridfs: [],
    },
    summary: {
      orphanLocal: 1,
      orphanGridfs: 1,
      missingLocal: 0,
      missingGridfs: 0,
    },
  };
}

async function mockApi(page: Page) {
  let ytDlpVersion = '2026.12.01';
  const reconcileBodies: Array<{ apply: boolean }> = [];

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

    if (path === '/api/v1/settings/status' && method === 'GET') {
      await json(route, {
        ytDlp: {
          available: true,
          version: ytDlpVersion,
          error: null,
          checkedAt: CREATED_AT,
        },
        storage: {
          local: {
            audioBytes: 2_000_000,
            coverBytes: 100_000,
            totalBytes: 2_100_000,
            audioFiles: 2,
            coverFiles: 1,
          },
          gridfs: {
            audioBytes: 3_000_000,
            coverBytes: 200_000,
            totalBytes: 3_200_000,
            audioFiles: 1,
            coverFiles: 1,
          },
          tracks: {
            total: 3,
            byState: { local_only: 1, synced: 1, db_only: 1 },
          },
        },
      });
      return;
    }

    if (path === '/api/v1/settings/yt-dlp/update' && method === 'POST') {
      const previousVersion = ytDlpVersion;
      ytDlpVersion = '2026.12.02';
      await json(route, {
        success: true,
        exitCode: 0,
        output: `Updating yt-dlp from ${previousVersion} to 2026.12.02\nSuccessfully updated`,
        version: ytDlpVersion,
        available: true,
        checkedAt: new Date().toISOString(),
      });
      return;
    }

    if (path === '/api/v1/storage/reconcile' && method === 'POST') {
      const body = request.postDataJSON() as { apply?: boolean };
      const apply = Boolean(body.apply);
      reconcileBodies.push({ apply });
      await json(route, { jobId: apply ? APPLY_JOB_ID : SCAN_JOB_ID }, 202);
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
      if (jobId !== SCAN_JOB_ID && jobId !== APPLY_JOB_ID) {
        await json(route, { error: { code: 'JOB_NOT_FOUND', message: 'Job not found' } }, 404);
        return;
      }
      const apply = jobId === APPLY_JOB_ID;
      const report = buildReport();
      const result = apply
        ? {
            apply: true,
            report,
            actions: {
              quarantinedLocal: [
                {
                  kind: 'audio',
                  file: 'orphan.opus',
                  sizeBytes: 1024,
                  quarantineFile: 'quarantine/orphan.opus',
                },
              ],
              deletedGridfs: [{ kind: 'cover', id: 'gfs-1' }],
              errors: [],
            },
          }
        : {
            apply: false,
            report,
            actions: { quarantinedLocal: [], deletedGridfs: [], errors: [] },
          };
      await json(route, {
        job: {
          id: jobId,
          type: 'reconcile',
          status: 'completed',
          stage: 'completed',
          progress: 100,
          message: null,
          trackId: null,
          result,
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

  return { reconcileBodies };
}

test('scans storage, confirms before cleanup, and updates yt-dlp from Settings', async ({
  page,
}) => {
  const api = await mockApi(page);

  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await page.getByRole('tab', { name: 'Storage' }).click();

  await expect(page.getByRole('heading', { name: 'Storage usage' })).toBeVisible();
  await expect(page.getByText('2.0 MB')).toBeVisible();
  await expect(page.getByText('3.1 MB')).toBeVisible();
  await expect(page.getByText('Audio 1.9 MB · covers 98 KB')).toBeVisible();

  await page.getByRole('button', { name: 'Run reconciliation scan' }).click();
  await expect(page.getByRole('heading', { name: 'Reconciliation report' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Orphan local files' })).toContainText(
    'orphan.opus',
  );
  await expect(page.getByRole('list', { name: 'Orphan GridFS files' })).toContainText(
    'old-cover.jpg',
  );

  const applyButton = page.getByRole('button', { name: 'Apply cleanup', exact: true });
  await expect(applyButton).toBeEnabled();
  await applyButton.click();

  const confirmDialog = page.getByRole('dialog', {
    name: 'Apply reconciliation cleanup?',
  });
  await expect(confirmDialog).toBeVisible();
  await expect(confirmDialog).toContainText('1 orphan local file');
  await confirmDialog.getByRole('button', { name: 'Apply cleanup' }).click();

  await expect(page.getByRole('heading', { name: 'Cleanup applied' })).toBeVisible();
  await expect(page.getByText('Report before cleanup')).toBeVisible();
  await expect(
    page.getByText('1 local file quarantined · 1 GridFS file deleted'),
  ).toBeVisible();
  await expect(page.getByRole('list', { name: 'Quarantined files' })).toContainText(
    'orphan.opus → quarantine/orphan.opus',
  );
  await expect(page.getByRole('list', { name: 'Deleted GridFS files' })).toContainText(
    'cover gfs-1',
  );
  expect(api.reconcileBodies).toEqual([{ apply: false }, { apply: true }]);

  await expect(page.getByText('yt-dlp 2026.12.01')).toBeVisible();
  await page.getByRole('button', { name: 'Update yt-dlp' }).click();
  await expect(page.getByText('yt-dlp updated to 2026.12.02.')).toBeVisible();
  await expect(page.getByLabel('yt-dlp update output')).toContainText(
    'Successfully updated',
  );
  await expect(page.getByText('yt-dlp 2026.12.02')).toBeVisible();
});
