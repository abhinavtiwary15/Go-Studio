# Go Studio

A chat app where you describe what you want and an agent makes or edits images and videos. Built for the GoStudio Product Engineering assignment with TypeScript and the fal Agent SDK.

**Live link:** https://go-studio.onrender.com

## Version 1

- Landing page with one free image try, no login needed
- Prompt box with starter cards and simple controls for aspect ratio, style, camera and lighting
- Live progress, clarifying questions and approve or reject before costly steps
- Image upload, "Edit this result", version tree and side by side compare
- Accounts, history, asset library and a usage and budget page
- Cancel, retry, per-user budgets, rate limits and upload checks

## Version 2

1. Verify the real fal Agent end to end and fix whatever differs from my simulation
2. Saved characters, products and styles that stay consistent across images and video
3. One-click recipes such as product shot, headshot and animate a photo
4. Permanent media storage and a separate worker for production
5. Error tracking and alerts

## Run it locally

You need Node 22.22 or newer and pnpm.

```bash
pnpm install
cp .env.example .env
pnpm build
pnpm --filter @repo/web dev
```

Open http://localhost:3000. By default it uses a local database (PGlite) and the simulated agent, so you need no keys.

To try the real agent, set `AGENT_GATEWAY=fal` and add a `FAL_KEY` with the AGENT preset and some credit.

## Environment variables

| Name | What it is for |
| --- | --- |
| `DATABASE_URL` | Local PGlite or a Postgres connection string |
| `BETTER_AUTH_SECRET` | Session secret, at least 32 characters in production |
| `BETTER_AUTH_URL` | Public URL of the app |
| `AGENT_GATEWAY` | `fake` or `fal` |
| `DEMO_MODE` | Allows the simulated agent in production and shows a notice |
| `FAL_KEY` | Server-only fal key, needed for `fal` |
| `EMBED_WORKER` | Run the background worker inside the web app |
| `TRUST_PROXY` | Set to `true` behind a host proxy such as Render |
| `GUEST_TRIAL_ENABLED` | Turn the free guest try on or off |
| `GUEST_DAILY_CAP` | Most guest runs per day |
| `GUEST_IP_RATE_LIMIT_PER_HOUR` | Guest limit per IP address |
| `AGENT_KILL_SWITCH` | Stop all new runs |
| `DEFAULT_USER_BUDGET_NANO_USD` | Spend cap per user (1 USD = 1000000000) |
| `RUN_RESERVATION_NANO_USD` | Amount held for each run |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_BASE_URL` | Optional media storage |

## How it is put together

- `apps/web`: Next.js pages and API routes
- `apps/worker`: runs agent jobs and recovers stuck ones
- `packages/agent`: the only code that touches the fal SDK, with a real and a simulated version
- `packages/domain`, `packages/db`, `packages/ui`: shared types, database and components

The fal SDK is pinned to `1.11.0-alpha.4`. The later versions I tried do not include `client.agent`.

## Tests

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
```

Tests run against the simulated agent.