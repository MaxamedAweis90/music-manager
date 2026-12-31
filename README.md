# UgaasWave

Self-hosted, single-user web music manager: ingest audio from YouTube with `yt-dlp` +
`FFmpeg`, compress it, store it on local Linux disk and/or MongoDB GridFS, and stream it in
a persistent web player.

> Status: **Phase 12 complete** (Hardening, expanded E2E, CI-ready scripts, release docs).
> All MVP phases complete — see the plan for the full feature set and gate history.

## Documentation

- [Business & Technical Plan](docs/business_technical_plan.md)
- [Step-by-Step Implementation Phases](docs/step_by_step_implementation_phases.md) — current
  phase, design contracts, and progress tracker
- [Docs index](docs/README.md)

## Planned Stack

| Layer | Technology |
| --- | --- |
| Frontend | React + Vite + TypeScript + Tailwind CSS, Zustand, TanStack Query |
| Backend | Node.js + Express + TypeScript, Mongoose |
| Media | `yt-dlp`, `ffmpeg`, `ffprobe` |
| Database / Storage | MongoDB + GridFS (`audio`, `covers` buckets) + local `storage/` |
| Auth | Single starter account (email + password), Gmail SMTP OTP on new devices, up to 5 devices/sessions |

## Planned Layout

```
music-manager/
├── client/          # Vite + React + TypeScript + Tailwind SPA
├── server/          # Express + TypeScript API, media pipeline, storage sync engine
├── storage/         # runtime data (tracks/, covers/, tmp/, quarantine/) — contents gitignored
├── docs/            # business plan + phased implementation plan
└── AGENTS.md        # rules for coding agents working on this repo
```

## Environment

Copy the examples and fill in secrets locally (never commit `.env` files):

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

## Quick start (development)

From the repository root, install once and start both servers together:

```bash
npm install                # root orchestrator (concurrently)
npm --prefix server install
npm --prefix client install
npm run dev                # server on 127.0.0.1:4000 + client on http://localhost:5173
```

Open `http://localhost:5173` (the Vite dev server proxies `/api` to the server). Complete
the one-time **MANUAL** server setup below first.

### Root CI scripts

The root `package.json` provides cross-workspace commands:

```bash
npm run typecheck   # server + client tsc --noEmit
npm run lint        # server + client eslint
npm run test        # server vitest + client vitest (component)
npm run test:e2e    # client Playwright (builds + serves production bundle)
npm run build       # server tsc + client vite build
npm run check       # typecheck + lint + test + build (CI gate)
```

### Server (current)

```bash
cd server
npm install
npm run dev               # tsx watch src/index.ts (loads server/.env)
npm run typecheck         # tsc --noEmit on src + tests
npm run lint
npm test                  # Vitest + Supertest on an isolated temporary mongod
npm run build && npm start
npm run auth:init         # one-time starter account from STARTER_EMAIL + STARTER_PASSWORD
npm run auth:reset-devices  # CLI recovery: revoke all devices/sessions & pending challenges
```

### Client (current)

```bash
cd client
npm install
npm run dev               # Vite dev server on http://localhost:5173 (proxies /api → :4000)
npm run typecheck
npm run lint
npm test                  # Vitest + Testing Library component tests
npm run test:e2e          # Playwright happy-path (mocked API fixture; uses system Chrome when available)
npm run build             # tsc --noEmit && vite build
```

Client UI: dark-red **Ember Signal Deck** aesthetic — Sora + Manrope type, cosmic backdrop
with folded crimson ribbons and star specks, fixed floating glass deck (only the center
content scrolls), glowing pill navigation, and mobile bottom dock. The bottom player opens
a full player with a circular cover disc, lyrics when available, a playlist queue
switchable between list/grid views, and a disc-only mode. Decorative motion respects
`prefers-reduced-motion`.

**Import & Library (Phase 8):** the Import page searches YouTube and shows each result’s
download state: never-downloaded results use the download icon, tracks already in the
library show as **Downloaded** with quality options hidden, and tracks downloaded before
then deleted show an App Store-style cloud icon to download again. Choosing a quality
collapses the options panel and turns that result’s button into a live progress state;
multiple downloads can run at once (up to **3 concurrent** `import_url` jobs, extras wait
queued) and each follows the authenticated SSE stream (`queued → downloading →
transcoding → completed/failed`) with a link to the new track. Duplicate imports of the
same YouTube source are rejected while it is in the library or already downloading. The
Library page uses TanStack Query
infinite pagination with debounced search (`q`), storage-state filters, list/grid views,
cover thumbnails, empty/loading/error states, and cursor **Load more**. Each track row has
playback preview controls (backed by the Phase 9 audio engine), legal storage actions (Push/Offload for `local_only`, Offload for `synced`, Pull for
`db_only`) with live job progress, and a confirmation-dialog delete. Job completion and
failure surface as toasts, and a 401 on either JSON or SSE requests drops cached auth and
returns to sign-in.

**Persistent player & queue (Phase 9):** the player uses a Zustand store (queue,
queue source, current index, isPlaying, volume, repeat/shuffle) with a hidden `<audio>`
controller for `/api/v1/tracks/:id/stream`. It supports play/pause/seek/volume, track end →
next, error handling for 404/401, and no audio leak when switching or stopping tracks.
Repeat-one (“only play this track”) works for any track or playlist queue; loop-playlist
and random-play are available only for playlist queues. The bottom player bar shows the
cover, title/artist, a seek bar with buffered + current position, transport controls,
volume, and a queue button. Both the mini player and expanded player include a compact
cycling playback-mode control (repeat-one for any queue; loop-playlist and random-play for
playlist queues only) and a volume button whose slider expands upward on hover/focus. The
queue drawer supports reorder, remove, and clear. Keyboard shortcuts: Space (play/pause, ignored while typing), arrows (seek ±5s),
`M` (mute), `N`/`P` (next/previous), and `Shift+M` (mini player). Media Session metadata
and action handlers are registered when available.

**Resume playback session:** the active track, queue, playback modes, volume, and current
position are saved locally and to the server (`GET/PUT/DELETE /api/v1/player/session`).
Refreshing or opening the app in a new tab, browser, or device restores the player paused
on the same track with the seek line at the last saved position — never auto-playing or
producing a duplicate audio stream. Pressing Play resumes from that position. Explicitly
stopping playback clears the saved session so it does not come back.

**Mini player:** the mini-player button in the player bar and expanded player (or
`Shift+M`) toggles a compact playback panel with cover/title/artist, seek bar, transport,
playback mode, volume, and close controls. In the Tauri desktop app it opens the native
mini popup attached to the main window (transient for it) and hidden until requested. On
Linux it uses the `Picture-in-Picture` window title so Omarchy/Hyprland pins it as a
borderless always-on-top popup across workspaces instead of showing a titled floating
window; it stays usable while switching windows/apps and shares the main window's single
`<audio>` stream through IPC state snapshots and commands. In browsers that support
Document Picture-in-Picture it opens a floating PiP window; otherwise it falls back to a
draggable in-page mini card. Only the header grip is a drag region, so all controls remain
clickable, and the card position is persisted. Browser tabs cannot force an always-on-top
window outside Document PiP.

**Categories, playlists & smart filters (Phase 10):** the Library page adds category
filter chips and a category manager (create with color, rename, delete — deleting a
category removes it from every track), a track-level category picker, and server-side
sorting by newest/oldest, title, or artist. The Playlists page supports create/edit/delete,
adding tracks from the library, removing tracks, and drag-and-drop ordering persisted
through `PUT /playlists/:id/tracks`, plus keyboard-accessible move up/down controls.

**Playlist import, bulk sync, settings & reconciliation (Phase 11):** the Playlists page
adds **Import playlist** (YouTube playlist URL, optional name, quality preset) with
parent-job progress, a per-entry result list (imported, failed, skipped), and a link to
the created playlist. The Library page adds a **Bulk storage** panel: select tracks (or
all loaded tracks) and run Push, Pull, or Offload as one background job with live
progress, skipped/failed reporting, and a refreshed library afterward. Settings is split
into three top tabs: **Profile** (account email + change password), **Storage** (yt-dlp
installed-version display and **Update yt-dlp** with command output and timeout; storage
usage cards for local disk, GridFS, and track counts by state; and a **Reconciliation**
scan that reports orphan local files, orphan GridFS files, and missing copies, with an
explicit confirmation before cleanup quarantines local orphans to
`storage/quarantine/` and deletes orphan GridFS files — missing copies are reported
only), and **Sessions** (saved devices and active sessions).

`GET http://127.0.0.1:4000/api/v1/health` → `{ "status": "ok", "db": "connected" }`.
If your local MongoDB requires authentication, include credentials in `MONGODB_URI`
(e.g. `mongodb://user:pass@127.0.0.1:27017/ugaaswave?authSource=admin`).

**MANUAL:** In `server/.env`, set `SMTP_PASS` to the Gmail App Password for
`maxamedaweys90@gmail.com` (Google Account → Security → 2-Step Verification → App
passwords), generate `AUTH_PEPPER` (e.g. `openssl rand -hex 32`), set `STARTER_PASSWORD`
(12–128 chars), then run `npm run auth:init` once from `server/` to provision the account
and clear `STARTER_PASSWORD` afterwards. Keep `MAIL_TRANSPORT=json` for local dev or
`smtp` to send real OTP mail.

Auth API (`/api/v1/auth`): public `POST /login`, `POST /verify`, `POST /resend`,
`POST /forgot-password`, `POST /reset-password`; everything else requires a session cookie
(`GET /me`, `POST /logout`, `POST /change-password`, `GET /sessions`, `DELETE /sessions`,
`DELETE /sessions/:id`, `PATCH /devices/:id`, `DELETE /devices/:id`).

Tracks API (`/api/v1/tracks`, session required):
- `GET /tracks/search?q=` → `{ entries }` (YouTube search via `yt-dlp`, results enriched
  with `downloadState`/`trackId`; rate-limited: 30 requests / 60s per IP; timeout from
  `YT_DLP_TIMEOUT_MS` → `504 YT_DLP_TIMEOUT`; aborted if the client disconnects)
- `GET /tracks?cursor=&limit=&q=&storageState=&categoryId=&sort=` → `{ items, nextCursor }`
  (limit default 24 / max 100; `sort` = `createdAt:desc` default, `createdAt:asc`,
  `title:asc|desc`, or `artist:asc|desc`; cursors use keyset pagination on the sort field
  with `_id` as tiebreaker and must match the requested sort)
- `GET /tracks/:id` → `{ track }` (explicit DTO; internal storage paths/GridFS ids omitted)
- `PATCH /tracks/:id` `{ title?, artist?, album?, categoryIds? }` → `{ track }`
  (strict: metadata + categories only)
- `DELETE /tracks/:id` → `{ success: true }` (removes Mongo metadata, local audio/cover
  files safely, GridFS audio/cover files, and the track id from every playlist)
- `GET|HEAD /tracks/:id/stream` → audio stream from local disk or MongoDB GridFS (`audio`
  bucket), preferring the local copy when both exist. Supports single byte ranges
  (`Range: bytes=start-end`, `start-`, `-suffix`): `200` for full requests, `206` with
  `Content-Range`/`Accept-Ranges: bytes`/`Content-Length` for ranges, `416` with
  `Content-Range: bytes */<size>` for out-of-bounds/multi-range/invalid ranges. Missing
  metadata → `404 TRACK_NOT_FOUND`; missing audio → `404 TRACK_AUDIO_NOT_FOUND`.
- `GET|HEAD /tracks/:id/cover` → local WebP cover or GridFS cover fallback (`covers`
  bucket) with `Cache-Control: private, max-age=86400`, `ETag`, and `Last-Modified`;
  supports `If-None-Match` → `304`. Missing metadata → `404 TRACK_NOT_FOUND`; missing
  cover → `404 TRACK_COVER_NOT_FOUND`.
- `POST /tracks/:id/storage/:action` (`action` = `push|pull|offload`) → `202 { jobId }`.
  Idempotent when already in the target state; legal transitions are `local_only → synced`
  (push), `synced → db_only` (offload; from `local_only` the job combines push then
  offload), and `db_only → synced` (pull). Invalid transitions return `409
  INVALID_STORAGE_TRANSITION`. Jobs verify byte size + SHA-256 before deleting any source
  copy, download to `storage/tmp/<jobId>/` then atomically rename on pull, and repair the
  track record from verified copies on failure.
- `POST /tracks/import` `{ url, preset }` → `202 { jobId }` (rate-limited: 10 requests / 15
  min per IP). `url` must be an allowlisted YouTube host; `preset` is one of
  `mp3_192`, `mp3_128`, `opus_96`, `opus_64`, `copy`. Jobs run sequentially through the
  Mongo-backed in-memory queue, write to `storage/tmp/<jobId>/`, then atomically move
  verified audio + WebP cover into `storage/tracks/` and `storage/covers/`. Temp files are
  cleaned on success, failure, timeout, and cancellation.

Categories API (`/api/v1/categories`, session required):
- `GET /categories` → `{ items }` (sorted by name, case-insensitive)
- `POST /categories` `{ name, color? }` → `201 { category }` (unique name; `color` is
  `#rrggbb` or `null`)
- `PATCH /categories/:id` `{ name?, color? }` → `{ category }` (rename/recolor)
- `DELETE /categories/:id` → `{ success: true }` (also pulls the category id from every
  track)

Playlists API (`/api/v1/playlists`, session required):
- `GET /playlists` → `{ items }` (newest-updated first, with `trackIds` and `trackCount`)
- `POST /playlists` `{ name, description? }` → `201 { playlist }`
- `POST /playlists/import` `{ url, preset, name? }` → `202 { jobId }` (shares the
  track-import rate limiter: 10 requests / 15 min per IP across both routes). Runs `yt-dlp --flat-playlist
  --dump-single-json --skip-download --no-warnings` to list entries (max 200 imported;
  extra entries are reported as skipped), then imports each valid entry sequentially as a
  child `import_url` job on the same queue. Aggregate progress is reported on the parent
  `import_playlist` job; failed/skipped entries do not abort the rest. The parent result
  is `{ playlistId, playlistTitle, sourceUrl, total, imported, failed, skipped, entries }`
  with per-entry `{ index, url, sourceId, title, status, trackId?, jobId?, error? }`;
  `playlistId` is created only when at least one entry imports. Errors: `400`
  validation, `422 PLAYLIST_EMPTY`, `502 YT_DLP_FAILED`.
- `GET /playlists/:id` → `{ playlist, tracks }` (`tracks` returned in saved playlist order)
- `PATCH /playlists/:id` `{ name?, description? }` → `{ playlist }`
- `DELETE /playlists/:id` → `{ success: true }` (tracks stay in the library)
- `PUT /playlists/:id/tracks` `{ trackIds }` → `{ playlist }` (full ordered list; rejects
  duplicate ids and unknown track ids with `400`)
- `POST /playlists/:id/tracks/:trackId` → `{ playlist }` (idempotent add; unknown track
  ids rejected with `400 UNKNOWN_TRACK_IDS`)
- `DELETE /playlists/:id/tracks/:trackId` → `{ playlist }` (idempotent remove)

Storage API (`/api/v1/storage`, session required; both routes share a rate limit of 10
requests / 15 min per IP):
- `POST /storage/bulk` `{ action: 'push'|'pull'|'offload', trackIds? }` → `202 { jobId }`.
  Omit `trackIds` to target every track; explicit selections reject unknown ids with
  `400 UNKNOWN_TRACK_IDS` and more than 500 tracks (or a library over 500 when omitted)
  with `400 BULK_LIMIT_EXCEEDED`. Tracks already in the target/no-op state are skipped
  and counted; if none are eligible the route returns `409 NO_ELIGIBLE_TRACKS`. Each
  eligible track runs sequentially in one `bulk_sync` job; per-track failures do not stop
  the rest. Job result: `{ action, total, succeeded, failed, skipped, entries }` where
  entries are `{ trackId, status, storageState?, error? }`.
- `POST /storage/reconcile` `{ apply?: boolean }` → `202 { jobId }`. Without `apply: true`
  it scans `storage/tracks/`, `storage/covers/`, GridFS, and `tracks` docs and reports
  only. With `apply: true` (only after explicit confirmation) local orphans are moved to
  `storage/quarantine/<tracks|covers>/` and orphan GridFS files are deleted; missing
  copies are reported only and never auto-deleted. Job result: `{ apply, report, actions }`;
  `report` has `{ scannedAt, trackCount, scanned, orphans: { local, gridfs }, missing:
  { local, gridfs }, summary }`, and `actions` has `{ quarantinedLocal, deletedGridfs,
  errors }`. The UI always scans first and requires confirmation in a dialog before
  applying cleanup.

Player session API (`/api/v1/player`, session required):
- `GET /player/session` → `{ session }` (`null` when stopped or never played)
- `PUT /player/session` `{ track, queue, queueKind, currentTime, duration, volume, muted,
  repeat, shuffle }` → `{ session }` (one saved session per account; queue snapshots are
  deduplicated and playlist-only modes are cleared for non-playlist queues)
- `DELETE /player/session` → `{ success: true }` (called when playback is explicitly stopped)

Settings API (`/api/v1/settings`, session required):
- `GET /settings/status` → `{ ytDlp, storage }`. `ytDlp` is `{ available, version, error,
  checkedAt }` from `yt-dlp --version`; `storage` is `{ local: { audioBytes, coverBytes,
  totalBytes, audioFiles, coverFiles }, gridfs: { same fields }, tracks: { total, byState:
  { local_only, synced, db_only } } }` covering local `storage/tracks` + `storage/covers`,
  GridFS buckets, and track counts by storage state.
- `POST /settings/yt-dlp/update` → `200 { success, exitCode, output, version, available,
  checkedAt }` from `yt-dlp -U` (stdout + stderr shown in Settings, output capped at 512
  KiB, timeout from `YT_DLP_TIMEOUT_MS`). Timeout → `504 YT_DLP_UPDATE_TIMEOUT`; process
  startup failure → `502 YT_DLP_UPDATE_FAILED`.

Jobs API (`/api/v1/jobs`, session required):
- `GET /jobs?status=&limit=` → `{ items }` (newest first, limit 1–100 default 20)
- `GET /jobs/:id` → `{ job }` (explicit DTO; stored payload omitted)
- `GET /jobs/:id/events` → SSE stream (`text/event-stream`). Emits `queued`,
  `downloading`, `transcoding`, `completed`, `failed` events with `jobId`, `stage`,
  `progress` (plus `message`, `trackId`, or `error` when present), sends an initial
  snapshot, periodic `: heartbeat` comments, and closes after a terminal event. Job types
  include `import_url`, `import_playlist`, `push_to_db`, `pull_to_local`, `offload_local`,
  `bulk_sync`, and `reconcile`; non-transcoding stages (`listing`, `importing`,
  `processing`, `scanning`, `applying`) are surfaced through the `downloading` event
  type with their actual `stage` name.

Media env vars (optional): `YT_DLP_BIN` (`yt-dlp`), `FFMPEG_BIN` (`ffmpeg`),
`FFPROBE_BIN` (`ffprobe`), `IMPORT_TIMEOUT_MS` (`600000`), `YT_DLP_TIMEOUT_MS` (`60000`,
used for YouTube search, `yt-dlp --version`, and `-U`). On startup the queue marks stale `running` jobs as
failed (`JOB_INTERRUPTED`), clears leftover `storage/tmp/*` entries, and requeues persisted
`queued` jobs.

### Tauri desktop app (optional)

The `tauri/` directory contains a minimal wrapper that builds the client as a native Linux
application using WebView (WebKitGTK). It provides an always-on-top mini player window
(transient for the main window) and a proper taskbar entry.

```bash
cd tauri
npm install
npm run dev               # Vite dev + cargo run (requires Rust toolchain)
npm run build             # client build + cargo build --release (single binary in src-tauri/target/release/)
```

The Tauri config (`tauri/src-tauri/tauri.conf.json`) sets the dev URL to the Vite dev
server (`http://localhost:5173`) and the production `distDir` to the client's `dist/`
folder. The main window title is `UgaasWave`; the mini popup uses the `Picture-in-Picture`
window title so Omarchy/Hyprland pins it as a borderless always-on-top overlay. Linux
dependencies: `webkit2gtk-4.1`, `gtk3`, `libayatana-appindicator3-1`, plus a working
`cargo`/`rustc` toolchain.

Requirements (installed on the Linux host): Node.js + npm, MongoDB, `ffmpeg`, `ffprobe`,
`yt-dlp`, and a Gmail account with 2-Step Verification + App Password.

### Backup, restore & recovery

- **Database:** `mongodump --uri=$MONGODB_URI --out=/path/to/backup` → `mongorestore
  --uri=$MONGODB_URI /path/to/backup/ugaaswave` (or `mongorestore --drop` for full
  replacement). GridFS files are included in the dump.
- **Local storage:** the `storage/tracks/`, `storage/covers/`, and `storage/quarantine/`
  directories are plain files — back them up with any tool (`rsync`, `tar`, cloud sync).
- **Auth recovery:** if SMTP is down, all devices are lost, or the session cookie is
  corrupted, run `npm run auth:reset-devices` from `server/` (reads `STARTER_EMAIL` from
  `.env`). This revokes every session and device, clears all pending OTP challenges, and
  leaves the account and library intact. The next login will send a fresh OTP.
- **Password reset (self-service):** use the **Forgot password** link on the login page.
  A reset code is emailed to the starter account; submitting it with a new password revokes
  all sessions and devices and clears cookies.

## Auth & Device Rules (MVP)

- One provisioned starter account. **No signup, no account creation, no Google/social
  login.**
- Login: starter email + password; new/unrecognized devices require a 6-digit email OTP.
- **Save this device** after OTP skips OTP on future logins from that browser until revoked.
- Emails via Gmail SMTP: OTP codes, a one-time **Welcome to UgaasWave** message after the
  first successful login, a **new-device sign-in alert** for later unrecognized devices
  (skipped for the first device and for the device selected as **main**), and
  **forgot-password** reset codes. Resetting a password revokes all sessions and devices.
- Maximum **5 active devices/sessions**. At the cap, no new device can be added until one is
  revoked from Settings → Devices & sessions on an existing device.
- Settings → Devices & sessions: list, rename, choose **main device** (`PATCH /devices/:id`
  with `{ "isMain": true }`), revoke one, revoke all others, forget a saved device, change
  password. Recovery: `npm run auth:reset-devices`.

## Development Rules

- Work phase by phase; each phase has a hard gate in the plan.
- **Git is manual:** agents never commit, push, or stage files. The owner reviews, commits,
  and pushes manually. (See `AGENTS.md`.)
- Tests never hit YouTube live or a real mailbox.
