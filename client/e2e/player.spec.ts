import { expect, test, type Route } from '@playwright/test';

const EMAIL = 'owner@example.com';
const TRACK_A = {
  id: 'track-alpha',
  title: 'Alpha Wave',
  artist: 'Test Wave',
  album: 'Mock Sessions',
  durationSec: 30,
  format: 'wav',
  bitrateKbps: null,
  sizeBytes: 244_000,
  sha256: 'a'.repeat(64),
  sourceUrl: 'https://www.youtube.com/watch?v=alpha',
  sourceId: 'alpha',
  preset: 'copy',
  storageState: 'local_only',
  categoryIds: [],
  hasCover: false,
  createdAt: '2026-12-29T12:00:00.000Z',
  updatedAt: '2026-12-29T12:00:00.000Z',
};

const TRACK_B = {
  ...TRACK_A,
  id: 'track-beta',
  title: 'Beta Wave',
  sourceId: 'beta',
  sourceUrl: 'https://www.youtube.com/watch?v=beta',
};

function wavBuffer(seconds: number): Buffer {
  const sampleRate = 8000;
  const sampleCount = sampleRate * seconds;
  const buffer = Buffer.alloc(44 + sampleCount);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + sampleCount, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate, 28);
  buffer.writeUInt16LE(1, 32);
  buffer.writeUInt16LE(8, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(sampleCount, 40);
  return buffer;
}

async function json(route: Route, body: unknown, status = 200): Promise<void> {
  await route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
}

async function mockApi(page: import('@playwright/test').Page): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;

    if (path === '/api/v1/auth/me') {
      await json(route, { email: EMAIL });
      return;
    }

    if (path === '/api/v1/player/session') {
      if (request.method() === 'GET') {
        await json(route, { session: null });
        return;
      }
      if (request.method() === 'PUT') {
        const body = request.postDataJSON() as Record<string, unknown>;
        await json(route, {
          session: { ...body, updatedAt: new Date().toISOString() },
        });
        return;
      }
      await json(route, { success: true });
      return;
    }

    if (path === '/api/v1/categories') {
      await json(route, { items: [] });
      return;
    }

    if (path === '/api/v1/tracks') {
      await json(route, { items: [TRACK_A, TRACK_B], nextCursor: null });
      return;
    }

    const match = /^\/api\/v1\/tracks\/([^/]+)\/stream$/.exec(path);
    if (match) {
      const body = wavBuffer(30);
      const range = request.headers()['range'];
      if (range) {
        const rangeMatch = /bytes=(\d+)-(\d+)/.exec(range);
        if (rangeMatch) {
          const start = Number(rangeMatch[1]);
          const end = Math.min(Number(rangeMatch[2]), body.length - 1);
          await route.fulfill({
            status: 206,
            headers: {
              'content-type': 'audio/wav',
              'accept-ranges': 'bytes',
              'content-range': `bytes ${start}-${end}/${body.length}`,
            },
            body: body.subarray(start, end + 1),
          });
          return;
        }
      }
      await route.fulfill({
        status: 200,
        headers: {
          'content-type': 'audio/wav',
          'accept-ranges': 'bytes',
          'content-length': String(body.length),
        },
        body,
      });
      return;
    }

    throw new Error(`Unmocked API route: ${request.method()} ${path}`);
  });
}

test('plays, seeks, pauses, advances with N, and switches tracks without leaking audio', async ({ page }) => {
  await mockApi(page);

  await page.goto('/library');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.getByRole('button', { name: 'Play Alpha' }).click();

  await expect(page.getByRole('contentinfo', { name: 'Player' })).toBeVisible();
  await page.waitForFunction(() => {
    const audio = document.querySelector('audio') as HTMLAudioElement | null;
    return audio !== null && audio.currentTime > 0.1;
  });

  const seek = page.locator('input[aria-label="Seek"]');
  await seek.evaluate((element, value) => {
    const input = element as HTMLInputElement;
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, 5);
  await page.waitForFunction(() => {
    const audio = document.querySelector('audio') as HTMLAudioElement | null;
    return audio !== null && Math.abs(audio.currentTime - 5) < 0.5;
  });

  await page.getByRole('button', { name: 'Pause' }).click();
  await page.waitForFunction(() => {
    const audio = document.querySelector('audio') as HTMLAudioElement | null;
    return audio !== null && audio.paused;
  });

  await page.keyboard.press(' ');
  await page.waitForFunction(() => {
    const audio = document.querySelector('audio') as HTMLAudioElement | null;
    return audio !== null && !audio.paused;
  });

  await page.keyboard.press('m');
  await page.waitForFunction(() => {
    const audio = document.querySelector('audio') as HTMLAudioElement | null;
    return audio !== null && audio.muted;
  });
  await page.keyboard.press('m');
  await page.waitForFunction(() => {
    const audio = document.querySelector('audio') as HTMLAudioElement | null;
    return audio !== null && !audio.muted;
  });

  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => {
    const audio = document.querySelector('audio') as HTMLAudioElement | null;
    return audio !== null && audio.currentTime > 9.5;
  });

  await page.keyboard.press('n');
  await page.waitForFunction(() => {
    const audio = document.querySelector('audio') as HTMLAudioElement | null;
    return audio !== null && audio.dataset.trackId === 'track-beta';
  });
  await expect(page.getByRole('heading', { name: 'Beta Wave' })).toBeVisible();

  const leakCheck = await page.evaluate(() => {
    const audio = document.querySelector('audio') as HTMLAudioElement | null;
    return {
      count: document.querySelectorAll('audio').length,
      trackId: audio?.dataset.trackId ?? null,
    };
  });
  expect(leakCheck.count).toBe(1);
  expect(leakCheck.trackId).toBe('track-beta');

  await page.getByRole('button', { name: 'Stop playback' }).click();
  await page.waitForFunction(() => {
    const audio = document.querySelector('audio') as HTMLAudioElement | null;
    return audio !== null && audio.paused && !audio.src;
  });
});
