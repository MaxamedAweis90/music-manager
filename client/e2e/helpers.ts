import type { Route } from '@playwright/test';

export const EMAIL = 'owner@example.com';
export const CREATED_AT = '2026-12-29T12:00:00.000Z';

export const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

export async function json(route: Route, body: unknown, status = 200): Promise<void> {
  await route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
}

export async function sse(
  route: Route,
  events: Array<{ event: string; data: Record<string, unknown> }>,
): Promise<void> {
  await route.fulfill({
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
    },
    body: events
      .map(({ event, data }) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
      .join(''),
  });
}

export async function png(route: Route): Promise<void> {
  await route.fulfill({
    status: 200,
    contentType: 'image/png',
    body: Buffer.from(PNG_1X1, 'base64'),
  });
}

export function emptyPlayerSessionRoute(route: Route, method: string): Promise<void> | void {
  if (method === 'GET') return json(route, { session: null });
  if (method === 'PUT') {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    return json(route, {
      session: { ...body, updatedAt: new Date().toISOString() },
    });
  }
  return json(route, { success: true });
}
