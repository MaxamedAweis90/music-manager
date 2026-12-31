import { describe, expect, it } from 'vitest';
import {
  isCopyCompatible,
  MEDIA_PRESET_SPECS,
  MEDIA_PRESETS,
} from '../src/services/media/presets.js';
import {
  isValidYouTubeUrl,
  normalizeYouTubeUrl,
  youtubeSourceIdFromUrl,
} from '../src/services/media/url.js';
import { serializeJobEvent } from '../src/services/jobs/sseHub.js';

describe('YouTube URL allowlist', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'],
    ['https://youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com/watch?v=dQw4w9WgXcQ'],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ', 'https://m.youtube.com/watch?v=dQw4w9WgXcQ'],
    ['https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ'],
    ['http://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'],
  ])('accepts %s', (input, expected) => {
    expect(isValidYouTubeUrl(input)).toBe(true);
    expect(normalizeYouTubeUrl(input)).toBe(expected);
  });

  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://music.youtube.com/watch?v=abc_123-XYZ', 'abc_123-XYZ'],
    ['https://youtu.be/dQw4w9WgXcQ?t=42', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/shorts/shortId123', 'shortId123'],
    ['https://www.youtube.com/embed/embedId123', 'embedId123'],
    ['https://www.youtube.com/watch?v=bad%20id', null],
    ['https://example.com/watch?v=dQw4w9WgXcQ', null],
    ['not a url', null],
  ])('extracts source id from %s', (input, expected) => {
    expect(youtubeSourceIdFromUrl(input)).toBe(expected);
  });

  it.each([
    'https://example.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com.evil.com/watch?v=dQw4w9WgXcQ',
    'https://evil.com/www.youtube.com',
    'https://www.youtube.com@evil.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ',
    'ftp://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'javascript:alert(1)',
    'not a url',
    '',
  ])('rejects %s', (input) => {
    expect(isValidYouTubeUrl(input)).toBe(false);
    expect(() => normalizeYouTubeUrl(input)).toThrow();
  });
});

describe('media presets', () => {
  it('defines all five presets with expected output containers and codecs', () => {
    expect(MEDIA_PRESETS).toEqual(['mp3_192', 'mp3_128', 'opus_96', 'opus_64', 'copy']);
    expect(MEDIA_PRESET_SPECS.mp3_192).toMatchObject({
      extension: 'mp3',
      format: 'mp3',
      ffmpegAudioArgs: ['-c:a', 'libmp3lame', '-b:a', '192k'],
    });
    expect(MEDIA_PRESET_SPECS.mp3_128).toMatchObject({
      extension: 'mp3',
      format: 'mp3',
      ffmpegAudioArgs: ['-c:a', 'libmp3lame', '-b:a', '128k'],
    });
    expect(MEDIA_PRESET_SPECS.opus_96).toMatchObject({
      extension: 'opus',
      format: 'opus',
      ffmpegAudioArgs: ['-c:a', 'libopus', '-b:a', '96k'],
    });
    expect(MEDIA_PRESET_SPECS.opus_64).toMatchObject({
      extension: 'opus',
      format: 'opus',
      ffmpegAudioArgs: ['-c:a', 'libopus', '-b:a', '64k'],
    });
    expect(MEDIA_PRESET_SPECS.copy).toMatchObject({
      extension: null,
      format: null,
      ffmpegAudioArgs: ['-c:a', 'copy'],
    });
  });
});

describe('copy container compatibility', () => {
  it('accepts matching container/codec pairs', () => {
    expect(isCopyCompatible('mp3', 'mp3')).toBe(true);
    expect(isCopyCompatible('webm', 'opus')).toBe(true);
    expect(isCopyCompatible('m4a', 'aac')).toBe(true);
    expect(isCopyCompatible('ogg', 'vorbis')).toBe(true);
    expect(isCopyCompatible('flac', 'flac')).toBe(true);
  });

  it('rejects mismatched or unknown pairs', () => {
    expect(isCopyCompatible('webm', 'mp3')).toBe(false);
    expect(isCopyCompatible('mp3', 'opus')).toBe(false);
    expect(isCopyCompatible('mp3', null)).toBe(false);
    expect(isCopyCompatible('unknown', 'mp3')).toBe(false);
  });
});

describe('SSE event serialization', () => {
  it('keeps the required fields and omits empty optional fields', () => {
    expect(
      serializeJobEvent({
        type: 'downloading',
        jobId: 'job1',
        stage: 'downloading',
        progress: 25,
      }),
    ).toEqual({ jobId: 'job1', stage: 'downloading', progress: 25 });
    expect(
      serializeJobEvent({
        type: 'failed',
        jobId: 'job1',
        stage: 'failed',
        progress: 10,
        error: { code: 'YT_DLP_FAILED', message: 'failed' },
      }),
    ).toEqual({
      jobId: 'job1',
      stage: 'failed',
      progress: 10,
      error: { code: 'YT_DLP_FAILED', message: 'failed' },
    });
  });
});
