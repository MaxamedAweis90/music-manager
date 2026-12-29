export const MEDIA_PRESETS = ['mp3_192', 'mp3_128', 'opus_96', 'opus_64', 'copy'] as const;
export type MediaPreset = (typeof MEDIA_PRESETS)[number];

export interface MediaPresetSpec {
  id: MediaPreset;
  /** Output container extension for transcoded presets; `copy` keeps the source extension. */
  extension: string | null;
  /** Stored track.format value for transcoded presets; `copy` derives it from the source. */
  format: string | null;
  /** Audio args passed to FFmpeg (without `-vn`, which is always added by the pipeline). */
  ffmpegAudioArgs: string[];
}

export const MEDIA_PRESET_SPECS: Record<MediaPreset, MediaPresetSpec> = {
  mp3_192: {
    id: 'mp3_192',
    extension: 'mp3',
    format: 'mp3',
    ffmpegAudioArgs: ['-c:a', 'libmp3lame', '-b:a', '192k'],
  },
  mp3_128: {
    id: 'mp3_128',
    extension: 'mp3',
    format: 'mp3',
    ffmpegAudioArgs: ['-c:a', 'libmp3lame', '-b:a', '128k'],
  },
  opus_96: {
    id: 'opus_96',
    extension: 'opus',
    format: 'opus',
    ffmpegAudioArgs: ['-c:a', 'libopus', '-b:a', '96k'],
  },
  opus_64: {
    id: 'opus_64',
    extension: 'opus',
    format: 'opus',
    ffmpegAudioArgs: ['-c:a', 'libopus', '-b:a', '64k'],
  },
  copy: {
    id: 'copy',
    extension: null,
    format: null,
    ffmpegAudioArgs: ['-c:a', 'copy'],
  },
};

export const COPY_CONTAINER_CODECS: Record<string, string[]> = {
  mp3: ['mp3'],
  m4a: ['aac', 'alac'],
  mp4: ['aac', 'alac'],
  aac: ['aac'],
  webm: ['opus', 'vorbis'],
  ogg: ['opus', 'vorbis'],
  oga: ['opus', 'vorbis'],
  opus: ['opus'],
  flac: ['flac'],
  wav: ['pcm_s16le', 'pcm_s24le', 'pcm_s32le', 'pcm_f32le', 'pcm_u8'],
};

export function isCopyCompatible(extension: string, codec: string | null): boolean {
  if (!codec) return false;
  const allowed = COPY_CONTAINER_CODECS[extension.toLowerCase()];
  return Boolean(allowed && allowed.includes(codec.toLowerCase()));
}
