import { z } from 'zod';

export const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);

/**
 * Parses a user-supplied URL and enforces the YouTube host allowlist without
 * ever invoking a shell or external tool. HTTP(S) inputs on allowlisted hosts
 * are normalized to HTTPS.
 */
export function normalizeYouTubeUrl(input: string): string {
  const raw = input.trim();
  if (!raw) throw new Error('URL is required');

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Invalid URL');
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Only http(s) URLs are supported');
  }
  if (url.username || url.password) {
    throw new Error('URL must not include credentials');
  }
  if (url.port && !((url.protocol === 'https:' && url.port === '443') || (url.protocol === 'http:' && url.port === '80'))) {
    throw new Error('URL must not use a custom port');
  }

  const hostname = url.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(hostname)) {
    throw new Error('Only YouTube URLs are supported');
  }

  url.protocol = 'https:';
  url.port = '';
  return url.toString();
}

const YOUTUBE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function isValidSourceId(value: string | null | undefined): value is string {
  return typeof value === 'string' && YOUTUBE_ID_PATTERN.test(value);
}

/**
 * Best-effort extraction of a YouTube video id from an allowlisted URL.
 * Used to reject duplicate library downloads before spawning yt-dlp. Returns
 * null when the URL shape is not recognized; the import job still validates
 * the authoritative id from metadata.
 */
export function youtubeSourceIdFromUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  const hostname = url.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(hostname)) return null;

  let candidate: string | null = null;
  if (hostname === 'youtu.be') {
    candidate = url.pathname.split('/').filter(Boolean)[0] ?? null;
  } else if (url.pathname === '/watch' || url.pathname === '/watch/') {
    candidate = url.searchParams.get('v');
  } else {
    const segments = url.pathname.split('/').filter(Boolean);
    if (
      segments.length >= 2 &&
      (segments[0] === 'shorts' ||
        segments[0] === 'embed' ||
        segments[0] === 'live' ||
        segments[0] === 'v')
    ) {
      candidate = segments[1] ?? null;
    }
  }
  return isValidSourceId(candidate) ? candidate : null;
}

export function isValidYouTubeUrl(input: string): boolean {
  try {
    normalizeYouTubeUrl(input);
    return true;
  } catch {
    return false;
  }
}

export const youtubeUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(isValidYouTubeUrl, { message: 'Only YouTube URLs are supported' })
  .transform((value) => normalizeYouTubeUrl(value));
