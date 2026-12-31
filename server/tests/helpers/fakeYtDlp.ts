import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export interface FakeVideoConfig {
  mode?: 'normal' | 'hang' | 'fail-download' | 'fail-metadata';
  title?: string;
  artist?: string;
  album?: string;
  uploader?: string;
  duration?: number;
  thumbnail?: string | null;
  ext?: string;
  audioFixture?: string;
  progressSteps?: number[];
  progressDelayMs?: number;
}

export interface FakePlaylistEntryConfig {
  id?: string;
  url?: string;
  webpage_url?: string;
  title?: string;
}

export interface FakeSearchEntryConfig {
  id: string;
  title?: string;
  channel?: string;
  channelId?: string;
  duration?: number;
  thumbnail?: string | null;
}

export type FakeSearchMode = 'normal' | 'hang' | 'fail';

export interface FakePlaylistConfig {
  mode?: 'normal' | 'fail' | 'invalid' | 'empty' | 'hang';
  title?: string;
  entries?: Array<string | FakePlaylistEntryConfig>;
}

export interface FakeYtDlpConfig {
  version?: string;
  update?: {
    mode?: 'normal' | 'fail' | 'hang';
    output?: string;
    versionAfter?: string;
  };
}

export interface FakeMediaEnv {
  dir: string;
  audioFixturePath: string;
  coverUrl: string;
  controlPath: string;
  scriptPath: string;
  logPath: string;
  setVideos: (videos: Record<string, FakeVideoConfig>) => Promise<void>;
  setPlaylists: (playlists: Record<string, FakePlaylistConfig>) => Promise<void>;
  setSearchResults: (entries: FakeSearchEntryConfig[]) => Promise<void>;
  setSearchMode: (mode: FakeSearchMode) => Promise<void>;
  setYtDlp: (config: FakeYtDlpConfig) => Promise<void>;
  resetLog: () => Promise<void>;
  readLog: () => Promise<string[][]>;
  close: () => Promise<void>;
}

function runFfmpeg(args: string[]): void {
  const result = spawnSync('ffmpeg', args, { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`ffmpeg fixture generation failed: ${result.stderr}`);
  }
}

const FAKE_YTDLP_SCRIPT = String.raw`#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const CONTROL_PATH = __CONTROL_PATH__;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseVideoKey(url) {
  try {
    const parsed = new URL(url);
    return parsed.searchParams.get('v') || parsed.pathname.replace(/^\/+/, '') || 'default';
  } catch {
    return 'default';
  }
}

async function main() {
  const args = process.argv.slice(2);
  const control = JSON.parse(fs.readFileSync(CONTROL_PATH, 'utf8'));
  if (control.logPath) {
    fs.mkdirSync(path.dirname(control.logPath), { recursive: true });
    fs.appendFileSync(control.logPath, JSON.stringify(args) + '\n');
  }

  if (args.includes('--version')) {
    const version =
      control.ytDlp && control.ytDlp.version !== undefined
        ? control.ytDlp.version
        : '2026.01.01';
    if (version) process.stdout.write(version + '\n');
    return;
  }

  if (args.includes('-U')) {
    const update = (control.ytDlp && control.ytDlp.update) || {};
    const updateMode = update.mode || 'normal';
    if (updateMode === 'hang') {
      setInterval(() => {}, 60_000);
      await new Promise(() => {});
      return;
    }
    if (updateMode === 'fail') {
      process.stdout.write(update.output || 'ERROR: fake update failure\n');
      process.exitCode = 1;
      return;
    }
    if (update.versionAfter) {
      const next = { ...control, ytDlp: { ...(control.ytDlp || {}), version: update.versionAfter } };
      fs.writeFileSync(CONTROL_PATH, JSON.stringify(next));
    }
    process.stdout.write(update.output || 'Updating yt-dlp to latest version...\n');
    return;
  }

  const url = [...args].reverse().find((arg) => arg.startsWith('http://') || arg.startsWith('https://')) ?? '';

  if (args.some((arg) => arg.startsWith('ytsearch')) && args.includes('--dump-single-json')) {
    const searchControl = control.search || {};
    const searchMode = searchControl.mode || 'normal';
    if (searchMode === 'hang') {
      setInterval(() => {}, 60_000);
      await new Promise(() => {});
      return;
    }
    if (searchMode === 'fail') {
      process.stderr.write('ERROR: fake search failure\n');
      process.exitCode = 1;
      return;
    }
    const configured = searchControl.entries || [];
    const entries = configured.map((entry) => ({
      id: entry.id,
      title: entry.title || 'Fake Search Result',
      channel: entry.channel || 'Fake Channel',
      channel_id: entry.channelId || 'UCfake',
      duration: entry.duration === undefined ? 180 : entry.duration,
      thumbnails: entry.thumbnail
        ? [{ url: entry.thumbnail, width: 320, height: 180 }]
        : [],
      webpage_url: 'https://www.youtube.com/watch?v=' + entry.id,
      url: 'https://www.youtube.com/watch?v=' + entry.id,
    }));
    process.stdout.write(JSON.stringify({ entries }) + '\n');
    return;
  }

  if (args.includes('--flat-playlist') && args.includes('--dump-single-json')) {
    let playlistKey = 'default';
    try {
      const parsed = new URL(url);
      playlistKey = parsed.searchParams.get('list') || parsed.pathname.replace(/^\/+/, '') || 'default';
    } catch {
      // Fall back to default playlist key.
    }
    const playlistCfg =
      (control.playlists && (control.playlists[playlistKey] || control.playlists.default)) || {};
    const playlistMode = playlistCfg.mode || 'normal';
    if (playlistMode === 'fail') {
      process.stderr.write('ERROR: fake playlist listing failed\n');
      process.exitCode = 1;
      return;
    }
    if (playlistMode === 'hang') {
      setInterval(() => {}, 60_000);
      await new Promise(() => {});
      return;
    }
    if (playlistMode === 'invalid') {
      process.stdout.write('not valid json\n');
      return;
    }
    if (playlistMode !== 'empty' && !Array.isArray(playlistCfg.entries)) {
      process.stderr.write('ERROR: playlist is not configured\n');
      process.exitCode = 1;
      return;
    }
    const entries = (playlistCfg.entries || []).map((entry) => {
      if (typeof entry === 'string') {
        return {
          id: entry,
          url: 'https://www.youtube.com/watch?v=' + entry,
          webpage_url: 'https://www.youtube.com/watch?v=' + entry,
          title: 'Fake Entry ' + entry,
        };
      }
      const id =
        entry.id ||
        (entry.url || entry.webpage_url
          ? parseVideoKey(entry.url || entry.webpage_url || '')
          : '');
      return {
        id,
        url: entry.url || entry.webpage_url || (id ? 'https://www.youtube.com/watch?v=' + id : ''),
        webpage_url: entry.webpage_url || entry.url || (id ? 'https://www.youtube.com/watch?v=' + id : ''),
        ...(entry.title ? { title: entry.title } : {}),
      };
    });
    const playlist = {
      id: playlistKey,
      title: playlistCfg.title || 'Fake Playlist Title',
      entries,
    };
    process.stdout.write(JSON.stringify(playlist) + '\n');
    return;
  }

  const key = parseVideoKey(url);
  const cfg = (control.videos && control.videos[key]) || control.default || {};
  const mode = cfg.mode || 'normal';

  if (args.includes('--dump-single-json')) {
    if (mode === 'fail-metadata') {
      process.stderr.write('ERROR: fake metadata failure\n');
      process.exitCode = 1;
      return;
    }
    const info = {
      id: key,
      title: cfg.title ?? 'Fake Video Title',
      artist: cfg.artist ?? 'Fake Artist',
      album: cfg.album ?? 'Fake Album',
      uploader: cfg.uploader ?? 'Fake Uploader',
      duration: cfg.duration ?? 1.2,
      thumbnail: cfg.thumbnail === undefined ? control.coverUrl ?? null : cfg.thumbnail,
    };
    process.stdout.write(JSON.stringify(info) + '\n');
    return;
  }

  const outIndex = args.indexOf('-o');
  const template = outIndex >= 0 ? args[outIndex + 1] : null;
  if (!template) {
    process.stderr.write('ERROR: missing output template\n');
    process.exitCode = 2;
    return;
  }
  const ext = cfg.ext || 'mp3';
  const outPath = template.replace('%(ext)s', ext);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  if (mode === 'fail-download') {
    fs.writeFileSync(outPath, 'partial');
    process.stdout.write('[download]  50.0% of 1.00MiB at 1.00MiB/s\n');
    process.stderr.write('ERROR: fake download failed\n');
    process.exitCode = 1;
    return;
  }

  if (mode === 'hang') {
    fs.writeFileSync(outPath, 'partial');
    process.stdout.write('[download]  10.0% of 1.00MiB at 1.00MiB/s\n');
    setInterval(() => {}, 60_000);
    await new Promise(() => {});
    return;
  }

  fs.copyFileSync(cfg.audioFixture || control.audioFixture, outPath);
  const steps = Array.isArray(cfg.progressSteps) ? cfg.progressSteps : [25, 60, 100];
  for (const step of steps) {
    if (cfg.progressDelayMs) await sleep(cfg.progressDelayMs);
    process.stdout.write(
      '[download]  ' + Number(step).toFixed(1) + '% of 1.00MiB at 1.00MiB/s\n',
    );
  }
}

main().catch((error) => {
  process.stderr.write(String(error && error.stack ? error.stack : error) + '\n');
  process.exitCode = 1;
});
`;

export async function createFakeMediaEnv(): Promise<FakeMediaEnv> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ugaaswave-fake-media-'));
  const audioFixturePath = path.join(dir, 'audio.mp3');
  const coverFixturePath = path.join(dir, 'cover.png');
  const controlPath = path.join(dir, 'control.json');
  const logPath = path.join(dir, 'invocations.log');
  const scriptPath = path.join(dir, 'fake-yt-dlp.mjs');

  runFfmpeg([
    '-y',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=1.2',
    '-c:a',
    'libmp3lame',
    '-b:a',
    '128k',
    audioFixturePath,
  ]);
  runFfmpeg([
    '-y',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=0x9c0f2d:s=800x800',
    '-frames:v',
    '1',
    coverFixturePath,
  ]);

  const coverBytes = await fs.readFile(coverFixturePath);
  const server = http.createServer((req, res) => {
    if (req.url?.startsWith('/missing')) {
      res.statusCode = 404;
      res.end('missing cover');
      return;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Length', String(coverBytes.length));
    res.end(coverBytes);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    await fs.rm(dir, { recursive: true, force: true });
    throw new Error('Could not determine fake cover server port');
  }
  const coverUrl = `http://127.0.0.1:${address.port}/cover.png`;

  await fs.writeFile(
    scriptPath,
    FAKE_YTDLP_SCRIPT.replace('__CONTROL_PATH__', JSON.stringify(controlPath)),
    { mode: 0o755 },
  );

  const control = {
    logPath,
    audioFixture: audioFixturePath,
    coverUrl,
    videos: {} as Record<string, FakeVideoConfig>,
    playlists: {} as Record<string, FakePlaylistConfig>,
    search: {
      entries: [] as FakeSearchEntryConfig[],
      mode: 'normal' as FakeSearchMode,
    },
    ytDlp: {} as FakeYtDlpConfig,
  };
  const writeControl = async (): Promise<void> => {
    await fs.writeFile(controlPath, JSON.stringify(control));
  };
  await writeControl();

  return {
    dir,
    audioFixturePath,
    coverUrl,
    controlPath,
    scriptPath,
    logPath,
    setVideos: async (videos) => {
      control.videos = videos;
      await writeControl();
    },
    setPlaylists: async (playlists) => {
      control.playlists = playlists;
      await writeControl();
    },
    setSearchResults: async (entries) => {
      control.search = { ...control.search, entries };
      await writeControl();
    },
    setSearchMode: async (mode) => {
      control.search = { ...control.search, mode };
      await writeControl();
    },
    setYtDlp: async (config) => {
      control.ytDlp = config;
      await writeControl();
    },
    resetLog: async () => {
      await fs.rm(logPath, { force: true });
    },
    readLog: async () => {
      try {
        const raw = await fs.readFile(logPath, 'utf8');
        return raw
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line) as string[]);
      } catch {
        return [];
      }
    },
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await fs.rm(dir, { recursive: true, force: true });
    },
  };
}
