# UgaasWave

Self-hosted, single-user web music manager: ingest audio from YouTube with `yt-dlp` +
`FFmpeg`, compress it, store it on local Linux disk and/or MongoDB GridFS, and stream it in
a persistent web player.

> Status: **Phase 10 complete** (Categories, playlists & smart filters). Playlist import,
> bulk sync, and settings arrive in later phases — see the plan.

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
├── storage/         # runtime data (tracks/, covers/, tmp/) — contents gitignored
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
content scrolls), glowing pill navigation, mobile bottom dock, and a separate floating
mini-player that appears for the active or last-played track (`localStorage`) with a stop
button. The mini-player expands into a full player with a circular cover disc, lyrics when
available, a playlist queue switchable between list/grid views, and a disc-only mode.
Decorative motion respects `prefers-reduced-motion`.

**Import & Library (Phase 8):** the Import page accepts a YouTube URL, offers the five
quality presets with short descriptions, submits `POST /tracks/import`, and follows the
job over the authenticated SSE stream (`queued → downloading → transcoding →
completed/failed`) with a link to the new track. The Library page uses TanStack Query
infinite pagination with debounced search (`q`), storage-state filters, list/grid views,
cover thumbnails, empty/loading/error states, and cursor **Load more**. Each track row has
playback preview controls (backed by the Phase 9 audio engine), legal storage actions (Push/Offload for `local_only`, Offload for `synced`, Pull for
`db_only`) with live job progress, and a confirmation-dialog delete. Job completion and
failure surface as toasts, and a 401 on either JSON or SSE requests drops cached auth and
returns to sign-in.

**Persistent player & queue (Phase 9):** the player uses a Zustand store (queue,
current index, isPlaying, volume, repeat/shuffle) with a hidden `<audio>` controller for
`/api/v1/tracks/:id/stream`. It supports play/pause/seek/volume, track end → next,
error handling for 404/401, and no audio leak when switching or stopping tracks. The
bottom player bar shows the cover, title/artist, a seek bar with buffered + current
position, transport controls, volume, and a queue button; the queue drawer supports
reorder, remove, and clear. Keyboard shortcuts: Space (play/pause, ignored while typing),
arrows (seek ±5s), `M` (mute), and `N`/`P` (next/previous). Media Session metadata and
action handlers are registered when available.

**Categories, playlists & smart filters (Phase 10):** the Library page adds category
filter chips and a category manager (create with color, rename, delete — deleting a
category removes it from every track), a track-level category picker, and server-side
sorting by newest/oldest, title, or artist. The Playlists page supports create/edit/delete,
adding tracks from the library, removing tracks, and drag-and-drop ordering persisted
through `PUT /playlists/:id/tracks`, plus keyboard-accessible move up/down controls.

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
- `GET /playlists/:id` → `{ playlist, tracks }` (`tracks` returned in saved playlist order)
- `PATCH /playlists/:id` `{ name?, description? }` → `{ playlist }`
- `DELETE /playlists/:id` → `{ success: true }` (tracks stay in the library)
- `PUT /playlists/:id/tracks` `{ trackIds }` → `{ playlist }` (full ordered list; rejects
  duplicate ids and unknown track ids with `400`)
- `POST /playlists/:id/tracks/:trackId` → `{ playlist }` (idempotent add; unknown track
  ids rejected with `400 UNKNOWN_TRACK_IDS`)
- `DELETE /playlists/:id/tracks/:trackId` → `{ playlist }` (idempotent remove)

Jobs API (`/api/v1/jobs`, session required):
- `GET /jobs?status=&limit=` → `{ items }` (newest first, limit 1–100 default 20)
- `GET /jobs/:id` → `{ job }` (explicit DTO; stored payload omitted)
- `GET /jobs/:id/events` → SSE stream (`text/event-stream`). Emits `queued`,
  `downloading`, `transcoding`, `completed`, `failed` events with `jobId`, `stage`,
  `progress` (plus `message`, `trackId`, or `error` when present), sends an initial
  snapshot, periodic `: heartbeat` comments, and closes after a terminal event.

Media env vars (optional): `YT_DLP_BIN` (`yt-dlp`), `FFMPEG_BIN` (`ffmpeg`),
`FFPROBE_BIN` (`ffprobe`), `IMPORT_TIMEOUT_MS` (`600000`). On startup the queue marks stale
`running` jobs as failed (`JOB_INTERRUPTED`), clears leftover `storage/tmp/*` entries, and
requeues persisted `queued` jobs.

Requirements (installed on the Linux host): Node.js + npm, MongoDB, `ffmpeg`, `ffprobe`,
`yt-dlp`, and a Gmail account with 2-Step Verification + App Password.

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
