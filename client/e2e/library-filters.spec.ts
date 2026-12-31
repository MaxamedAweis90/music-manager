import { expect, test, type Page, type Route } from '@playwright/test';
import { CREATED_AT, EMAIL, emptyPlayerSessionRoute, json } from './helpers';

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
  storageState: 'local_only' | 'synced' | 'db_only';
  categoryIds: string[];
  hasCover: boolean;
  createdAt: string;
  updatedAt: string;
}

const CATEGORIES = [
  { id: 'c1', name: 'Focus', color: '#ff5c82', createdAt: CREATED_AT },
  { id: 'c2', name: 'Night', color: '#7db7ff', createdAt: CREATED_AT },
];

const TRACKS: FixtureTrack[] = [
  {
    id: 't1',
    title: 'Alpha Signal',
    artist: 'The Waves',
    album: 'Mock Sessions',
    durationSec: 180,
    format: 'opus',
    bitrateKbps: 96,
    sizeBytes: 2_000_000,
    sha256: 'a'.repeat(64),
    sourceUrl: 'https://www.youtube.com/watch?v=alpha',
    sourceId: 'alpha',
    preset: 'opus_96',
    storageState: 'local_only',
    categoryIds: ['c1'],
    hasCover: false,
    createdAt: '2026-12-29T10:00:00.000Z',
    updatedAt: CREATED_AT,
  },
  {
    id: 't2',
    title: 'Beta Signal',
    artist: 'Night Band',
    album: 'Mock Sessions',
    durationSec: 200,
    format: 'mp3',
    bitrateKbps: 192,
    sizeBytes: 4_000_000,
    sha256: 'b'.repeat(64),
    sourceUrl: 'https://www.youtube.com/watch?v=beta',
    sourceId: 'beta',
    preset: 'mp3_192',
    storageState: 'synced',
    categoryIds: ['c2'],
    hasCover: false,
    createdAt: '2026-12-29T11:00:00.000Z',
    updatedAt: CREATED_AT,
  },
  {
    id: 't3',
    title: 'Gamma Signal',
    artist: 'Dawn Chorus',
    album: 'Mock Sessions',
    durationSec: 220,
    format: 'opus',
    bitrateKbps: 64,
    sizeBytes: 1_500_000,
    sha256: 'c'.repeat(64),
    sourceUrl: 'https://www.youtube.com/watch?v=gamma',
    sourceId: 'gamma',
    preset: 'opus_64',
    storageState: 'db_only',
    categoryIds: [],
    hasCover: false,
    createdAt: '2026-12-29T12:00:00.000Z',
    updatedAt: CREATED_AT,
  },
];

function applyListQuery(url: URL): FixtureTrack[] {
  const q = url.searchParams.get('q')?.trim().toLowerCase();
  const storageState = url.searchParams.get('storageState');
  const categoryId = url.searchParams.get('categoryId');
  const sort = url.searchParams.get('sort') ?? 'createdAt:desc';

  let items = TRACKS.filter((track) => {
    if (
      q &&
      !`${track.title} ${track.artist} ${track.album}`.toLowerCase().includes(q)
    ) {
      return false;
    }
    if (storageState && track.storageState !== storageState) return false;
    if (categoryId && !track.categoryIds.includes(categoryId)) return false;
    return true;
  });

  const compare = (left: FixtureTrack, right: FixtureTrack): number => {
    switch (sort) {
      case 'createdAt:asc':
        return left.createdAt.localeCompare(right.createdAt);
      case 'title:asc':
        return left.title.localeCompare(right.title);
      case 'title:desc':
        return right.title.localeCompare(left.title);
      case 'artist:asc':
        return left.artist.localeCompare(right.artist);
      case 'artist:desc':
        return right.artist.localeCompare(left.artist);
      default:
        return right.createdAt.localeCompare(left.createdAt);
    }
  };
  items = [...items].sort(compare);
  return items;
}

async function mockApi(page: Page): Promise<void> {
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
      await json(route, { items: CATEGORIES });
      return;
    }

    if (path === '/api/v1/tracks' && method === 'GET') {
      await json(route, { items: applyListQuery(url), nextCursor: null });
      return;
    }

    await json(
      route,
      { error: { code: 'NOT_FOUND', message: `Unmocked route: ${method} ${path}` } },
      404,
    );
  });
}

test('searches, filters by storage and category, and sorts the library', async ({ page }) => {
  await mockApi(page);

  await page.goto('/library');
  const rows = page.locator('li[data-track-id]');
  await expect(rows).toHaveCount(3);

  await page.getByLabel('Search tracks').fill('beta');
  await expect(rows).toHaveCount(1);
  await expect(page.locator('li[data-track-id="t2"]')).toBeVisible();

  await page.getByLabel('Search tracks').fill('');
  await expect(rows).toHaveCount(3);

  await page.getByRole('button', { name: 'Synced', exact: true }).click();
  await expect(rows).toHaveCount(1);
  await expect(page.locator('li[data-track-id="t2"]')).toBeVisible();

  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(rows).toHaveCount(3);

  await page.getByRole('button', { name: 'Night', exact: true }).click();
  await expect(rows).toHaveCount(1);
  await expect(page.locator('li[data-track-id="t2"]')).toBeVisible();
  // The category chip shows "Night" in the track row
  await expect(page.locator('li[data-track-id="t2"]')).toContainText('Night');

  await page.getByRole('button', { name: 'All categories', exact: true }).click();
  await expect(rows).toHaveCount(3);

  await page.getByLabel('Sort').selectOption('title:desc');
  await expect(rows.first()).toContainText('Gamma Signal');
  await expect(rows.last()).toContainText('Alpha Signal');
});

test('clears search and filters from the empty state', async ({ page }) => {
  await mockApi(page);

  await page.goto('/library');
  await expect(page.locator('li[data-track-id]')).toHaveCount(3);

  await page.getByLabel('Search tracks').fill('not-in-library');
  await expect(page.getByRole('heading', { name: 'No tracks match' })).toBeVisible();

  await page.getByRole('button', { name: 'Clear search and filters' }).click();
  await expect(page.locator('li[data-track-id]')).toHaveCount(3);
  await expect(page.getByLabel('Search tracks')).toHaveValue('');
});
