# SafeBlog Console

Analytics, User Directory, Direct Dual-PIN Vault, and Multi-Server Health Console for **SafeBlog**, built with **Astro.js** (`@astrojs/cloudflare`) and deployed on **Cloudflare Workers + Durable Objects**.

## Features

- **Overview Dashboard (`/`)**: Total users, live online presence (90s heartbeat), DAU/WAU/MAU & stickiness, interactive 14-day activity pulse chart, mood & auth donut charts, and live Cloudflare Worker pool latency chart.
- **Daily Active & Analytics (`/analytics`)**: `7d` / `14d` / `30d` / `60d` interactive hover-reactive charts (DAU, messages, blogs, signups, cumulative user growth, 24-hour UTC activity distribution, mood/visibility/message-type donuts), daily breakdown table, leaderboard, and CSV/JSON export.
- **Servers Health (`/servers`)**: Parallel health, latency, MongoDB connectivity, and Google OAuth config probes across all Cloudflare Worker nodes + custom MongoDB-registered nodes, with auto-refresh (`10s` / `30s` / `60s`).
- **Users & Credentials (`/users`)**: Search/filter/sort users, view usernames, emails, and direct 4-digit Blog/Safe PINs (AES-256-GCM encrypted vault), verify PINs, reset Dual PINs, create/edit/disable/delete users.
- **Blogs & Chats (`/content`)**: Browse every owner's public, private and draft decoy blogs with an owner filter and full-content reader, plus private chat metadata monitoring.
- **Audit & System (`/audit`)**: Console audit trail, MongoDB collection counts, and environment readiness checks.

## Local Development

1. Copy `.env.example` to `.dev.vars` (or `.env`) and fill in your values:
   ```bash
   cp .env.example .dev.vars
   ```
2. Install dependencies and start Astro dev server:
   ```bash
   npm install
   npm run dev
   ```

## Deploy to Cloudflare Workers

```powershell
npx wrangler login
.\deploy-console.ps1
```
