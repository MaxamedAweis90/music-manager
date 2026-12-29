const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);

/**
 * Mirrors the server's YouTube host allowlist so obvious mistakes are caught
 * before a request is made. The server remains the source of truth.
 */
export function validateYouTubeUrl(input: string): string | null {
  const raw = input.trim();
  if (!raw) return 'Paste a YouTube link first.';

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return 'Enter a complete YouTube URL, including https://.';
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return 'Only http(s) YouTube links are supported.';
  }
  if (url.username || url.password) {
    return 'The link must not include a username or password.';
  }
  if (url.port && !((url.protocol === 'https:' && url.port === '443') || (url.protocol === 'http:' && url.port === '80'))) {
    return 'The link must not use a custom port.';
  }
  if (!YOUTUBE_HOSTS.has(url.hostname.toLowerCase())) {
    return 'Only YouTube links are supported.';
  }
  return null;
}
