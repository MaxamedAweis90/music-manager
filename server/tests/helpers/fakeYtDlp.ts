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

export interface FakeMediaEnv {
  dir: string;
  audioFixturePath: string;
  coverUrl: string;
  controlPath: string;
  scriptPath: string;
  logPath: string;
  setVideos: (videos: Record<string, FakeVideoConfig>) => Promise<void>;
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

  const url = [...args].reverse().find((arg) => arg.startsWith('http://') || arg.startsWith('https://')) ?? '';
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

  const writeControl = async (videos: Record<string, FakeVideoConfig>): Promise<void> => {
    await fs.writeFile(
      controlPath,
      JSON.stringify({
        logPath,
        audioFixture: audioFixturePath,
        coverUrl,
        videos,
      }),
    );
  };
  await writeControl({});

  return {
    dir,
    audioFixturePath,
    coverUrl,
    controlPath,
    scriptPath,
    logPath,
    setVideos: writeControl,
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
