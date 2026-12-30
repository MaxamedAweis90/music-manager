import { expect, test, type Page, type Route } from '@playwright/test';

const EMAIL = 'owner@example.com';
const CREATED_AT = '2026-12-29T12:00:00.000Z';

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

interface PlaylistRecord {
  id: string;
  name: string;
  description: string;
  trackIds: string[];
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
    sha256: 'b'.repeat(64),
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

function playlistDTO(playlist: PlaylistRecord) {
  return {
    ...playlist,
    trackCount: playlist.trackIds.length,
  };
}

async function json(route: Route, body: unknown, status = 200): Promise<void> {
  await route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
}

async function mockApi(page: Page) {
  const tracks = [
    fixtureTrack('t1', 'Alpha Signal', 'The Waves'),
    fixtureTrack('t2', 'Beta Signal', 'Night Band'),
    fixtureTrack('t3', 'Gamma Signal', 'Dawn Chorus'),
  ];
  const playlists: PlaylistRecord[] = [];
  const reorderBodies: Array<{ playlistId: string; trackIds: string[] }> = [];
  let nextPlaylistNumber = 1;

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

    if (path === '/api/v1/tracks' && method === 'GET') {
      const q = url.searchParams.get('q')?.trim().toLowerCase();
      const items = q
        ? tracks.filter((track) =>
            `${track.title} ${track.artist} ${track.album}`.toLowerCase().includes(q),
          )
        : tracks;
      await json(route, { items, nextCursor: null });
      return;
    }

    if (path === '/api/v1/playlists' && method === 'GET') {
      await json(route, { items: playlists.map(playlistDTO) });
      return;
    }

    if (path === '/api/v1/playlists' && method === 'POST') {
      const body = request.postDataJSON() as { name: string; description?: string };
      const playlist: PlaylistRecord = {
        id: `p${nextPlaylistNumber++}`,
        name: body.name,
        description: body.description ?? '',
        trackIds: [],
        createdAt: CREATED_AT,
        updatedAt: CREATED_AT,
      };
      playlists.push(playlist);
      await json(route, { playlist: playlistDTO(playlist) }, 200);
      return;
    }

    const tracksReorderMatch = path.match(/^\/api\/v1\/playlists\/([^/]+)\/tracks$/);
    if (tracksReorderMatch && method === 'PUT') {
      const playlistId = decodeURIComponent(tracksReorderMatch[1] as string);
      const playlist = playlists.find((item) => item.id === playlistId);
      if (!playlist) {
        await json(route, { error: { code: 'PLAYLIST_NOT_FOUND', message: 'Playlist not found' } }, 404);
        return;
      }
      const body = request.postDataJSON() as { trackIds: string[] };
      playlist.trackIds = [...body.trackIds];
      playlist.updatedAt = new Date().toISOString();
      reorderBodies.push({ playlistId, trackIds: [...body.trackIds] });
      await json(route, { playlist: playlistDTO(playlist) });
      return;
    }

    const addTrackMatch = path.match(/^\/api\/v1\/playlists\/([^/]+)\/tracks\/([^/]+)$/);
    if (addTrackMatch && method === 'POST') {
      const playlistId = decodeURIComponent(addTrackMatch[1] as string);
      const trackId = decodeURIComponent(addTrackMatch[2] as string);
      const playlist = playlists.find((item) => item.id === playlistId);
      if (!playlist) {
        await json(route, { error: { code: 'PLAYLIST_NOT_FOUND', message: 'Playlist not found' } }, 404);
        return;
      }
      if (!playlist.trackIds.includes(trackId)) playlist.trackIds.push(trackId);
      playlist.updatedAt = new Date().toISOString();
      await json(route, { playlist: playlistDTO(playlist) });
      return;
    }

    if (addTrackMatch && method === 'DELETE') {
      const playlistId = decodeURIComponent(addTrackMatch[1] as string);
      const trackId = decodeURIComponent(addTrackMatch[2] as string);
      const playlist = playlists.find((item) => item.id === playlistId);
      if (!playlist) {
        await json(route, { error: { code: 'PLAYLIST_NOT_FOUND', message: 'Playlist not found' } }, 404);
        return;
      }
      playlist.trackIds = playlist.trackIds.filter((id) => id !== trackId);
      playlist.updatedAt = new Date().toISOString();
      await json(route, { playlist: playlistDTO(playlist) });
      return;
    }

    const playlistMatch = path.match(/^\/api\/v1\/playlists\/([^/]+)$/);
    if (playlistMatch) {
      const playlistId = decodeURIComponent(playlistMatch[1] as string);
      const playlist = playlists.find((item) => item.id === playlistId);
      if (!playlist) {
        await json(route, { error: { code: 'PLAYLIST_NOT_FOUND', message: 'Playlist not found' } }, 404);
        return;
      }
      if (method === 'GET') {
        await json(route, {
          playlist: playlistDTO(playlist),
          tracks: playlist.trackIds
            .map((id) => tracks.find((track) => track.id === id))
            .filter((track): track is FixtureTrack => track !== undefined),
        });
        return;
      }
      if (method === 'PATCH') {
        const body = request.postDataJSON() as { name?: string; description?: string };
        if (body.name !== undefined) playlist.name = body.name;
        if (body.description !== undefined) playlist.description = body.description;
        playlist.updatedAt = new Date().toISOString();
        await json(route, { playlist: playlistDTO(playlist) });
        return;
      }
      if (method === 'DELETE') {
        const index = playlists.findIndex((item) => item.id === playlistId);
        if (index >= 0) playlists.splice(index, 1);
        await json(route, { success: true });
        return;
      }
    }

    await json(
      route,
      { error: { code: 'NOT_FOUND', message: `Unmocked route: ${method} ${path}` } },
      404,
    );
  });

  return {
    getPlaylist: (id: string) => playlists.find((item) => item.id === id),
    reorderBodies,
  };
}

test('creates a playlist, adds tracks, drags to reorder, and reloads with the order persisted', async ({
  page,
}) => {
  const api = await mockApi(page);

  await page.goto('/playlists');
  await expect(page.getByRole('heading', { name: 'Playlists', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No playlists yet' })).toBeVisible();

  await page.getByRole('button', { name: 'New playlist' }).click();
  const createDialog = page.getByRole('dialog', { name: 'New playlist' });
  await createDialog.getByLabel('Name').fill('Road Trip');
  await createDialog.getByLabel('Description (optional)').fill('Windows down');
  await createDialog.getByRole('button', { name: 'Create playlist' }).click();
  await expect(createDialog).not.toBeVisible();
  await expect(page.getByRole('heading', { name: 'Road Trip' })).toBeVisible();
  await expect(page.getByText('Windows down').first()).toBeVisible();

  await page.getByRole('button', { name: 'Add tracks' }).click();
  const addDialog = page.getByRole('dialog', { name: 'Add tracks to Road Trip' });
  await expect(addDialog).toBeVisible();
  await addDialog.getByRole('button', { name: 'Add Alpha Signal to playlist' }).click();
  await addDialog.getByRole('button', { name: 'Add Beta Signal to playlist' }).click();
  await addDialog.getByRole('button', { name: 'Done' }).click();
  await expect(addDialog).not.toBeVisible();

  const rows = page.locator('ul[aria-label="Tracks in Road Trip"] > li');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Alpha Signal');
  await expect(rows.nth(1)).toContainText('Beta Signal');

  const alphaHandle = page.getByRole('button', { name: 'Drag Alpha Signal to reorder' });
  const betaRow = rows.nth(1);
  const handleBox = await alphaHandle.boundingBox();
  const targetBox = await betaRow.boundingBox();
  if (!handleBox || !targetBox) throw new Error('Missing drag geometry');
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    targetBox.x + targetBox.width / 2,
    targetBox.y + targetBox.height / 2,
    { steps: 12 },
  );
  await page.mouse.up();

  await expect(rows.nth(0)).toContainText('Beta Signal', { timeout: 10_000 });
  await expect(rows.nth(1)).toContainText('Alpha Signal');
  await expect
    .poll(() => api.getPlaylist('p1')?.trackIds)
    .toEqual(['t2', 't1']);
  expect(api.reorderBodies).toEqual([{ playlistId: 'p1', trackIds: ['t2', 't1'] }]);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Road Trip' })).toBeVisible();
  const reloadedRows = page.locator('ul[aria-label="Tracks in Road Trip"] > li');
  await expect(reloadedRows).toHaveCount(2);
  await expect(reloadedRows.nth(0)).toContainText('Beta Signal');
  await expect(reloadedRows.nth(1)).toContainText('Alpha Signal');
});
