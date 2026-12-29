# UgaasWave

Self-hosted, single-user web music manager: ingest audio from YouTube with `yt-dlp` +
`FFmpeg`, compress it, store it on local Linux disk and/or MongoDB GridFS, and stream it in
a persistent web player.

> Status: **Phase 0 (repository bootstrap)**. `server/` and `client/` are scaffolded in
> later phases — see the plan before expecting runnable scripts.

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

**MANUAL:** In `server/.env`, set `SMTP_PASS` to the Gmail App Password for
`maxamedaweys90@gmail.com` (Google Account → Security → 2-Step Verification → App
passwords), then generate `AUTH_PEPPER` (e.g. `openssl rand -hex 32`), and set
`STARTER_PASSWORD` for the one-time starter account provisioning (`npm run auth:init` in a
later phase). Keep `MAIL_TRANSPORT=json` for local dev or `smtp` to send real OTP mail.

Requirements (installed on the Linux host): Node.js + npm, MongoDB, `ffmpeg`, `ffprobe`,
`yt-dlp`, and a Gmail account with 2-Step Verification + App Password.

## Auth & Device Rules (MVP)

- One provisioned starter account. **No signup, no account creation, no Google/social
  login.**
- Login: starter email + password; new/unrecognized devices require a 6-digit email OTP.
- **Save this device** after OTP skips OTP on future logins from that browser until revoked.
- Maximum **5 active devices/sessions**. At the cap, no new device can be added until one is
  revoked from Settings → Devices & sessions on an existing device.
- Settings → Devices & sessions: list, rename, revoke one, revoke all others, forget a
  saved device, change password. Recovery: `npm run auth:reset-devices`.

## Development Rules

- Work phase by phase; each phase has a hard gate in the plan.
- **Git is manual:** agents never commit, push, or stage files. The owner reviews, commits,
  and pushes manually. (See `AGENTS.md`.)
- Tests never hit YouTube live or a real mailbox.
