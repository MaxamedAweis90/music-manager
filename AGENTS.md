# Agent Rules — UgaasWave

Music manager project. Read `docs/step_by_step_implementation_phases.md` before starting
work. Implement **one phase at a time**, stop at the phase gate, and wait for the owner
before continuing to the next phase.

## Git is manual (owner only)

- **Never run `git commit`, `git push`, `git tag`, or history-rewriting commands.**
- **Never stage files (`git add`) unless the owner explicitly asks.**
- Leave all changes uncommitted/unstaged for the owner to review, commit, and push manually.
- Read-only git commands (`git status`, `git diff`, `git log`) are allowed.
- `git init` is allowed as repository bootstrap.
- Whenever the owner must do something by hand, show it clearly as **MANUAL:** with the
  exact command or action.

## Secrets

- Never write real secrets into tracked files, docs, logs, or tests.
- `.env` files are gitignored; `.env.example` files keep blanks/placeholders.
- Gmail SMTP settings: `smtp.gmail.com`, port `465` (`secure: true`), user/from
  `maxamedaweys90@gmail.com`. The Gmail App Password goes only in `server/.env` as
  `SMTP_PASS` (the owner fills it in).
- The single starter account email/password: `STARTER_EMAIL` / `STARTER_PASSWORD` in
  `server/.env` (`STARTER_PASSWORD` is only read by `npm run auth:init`).

## Workflow

1. Work only on the current phase from `docs/step_by_step_implementation_phases.md`.
2. Keep changes small and consistent with the surrounding code.
3. Run the relevant tests/typecheck before reporting done.
4. Update the phase doc progress tracker and affected docs.
5. Report back with what changed, test results, and any **MANUAL:** owner steps.
