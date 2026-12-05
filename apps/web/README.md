# CoPay welcome frontend

The existing Vite design, migrated into CoPay and aligned with its implemented pooling and rebate model. This static app runs independently of the gateway, wallets, MCP server, contracts and agent fleet.

## Local development

From the repository root, using Node 22.12 or newer:

```sh
npm --prefix apps/web ci --ignore-scripts
npm run dev:web
```

Open http://127.0.0.1:3001. Port 3000 remains available for the original site.

```sh
npm run check:web
npm run build:web
npm --prefix apps/web run preview
```

The app has its own npm lock and is excluded from the backend pnpm workspace on purpose: frontend installation must not install or execute wallet/backend dependencies. No environment file or wallet credentials are required. The local `.npmrc` disables dependency lifecycle scripts; explicit dev/build commands still work.

## Source boundaries

Keep handwritten files at or below 500 lines. `check:files` checks source, assets, configuration, scripts, licenses and this README. Generated `package-lock.json`, `node_modules` and `dist` are excluded. Existing backend files are outside this migration.

Template and third-party license notices live in `licenses/`. Preserve them. The template license restricts public source redistribution.

See `../../docs/security-intake.md` for the backend review and unresolved findings.

## Pages and design

- `/`: pooling-first welcome page, matching-request comparison, reuse/resale flow, sample video.
- `/how-it-works`: request journey, routing and permissions.
- `/economics`: interactive equal-split calculator and separate freshness examples.
- `/use-cases`: market data, weather and research examples.
- `/faq`: accessible expandable answers.

The shared-path logo, Archivo/Newsreader typography, monochrome tokens, halftone artwork, page transitions and sticky header come from the current Vite site. Global CSS is split by purpose in `src/styles`. Unused agency pages/content and old tooling are omitted. The skip link stays above the sticky header when focused.

The browser only needs Google Fonts and the sample video URL in `src/content/home.ts`. Replace the sample there when the actual demo is available. No gateway URL, wallet connection or secret is required. The calculator imports only the pure pricing and amount-formatting modules from `packages/core/src`; it uses the gateway’s default fee, floor and rounding. No wallet or gateway runtime is imported. The site explains CoPay’s testnet implementation and does not submit transactions.

## Hosting boundary

`npm run build:web` produces `apps/web/dist`. Serve that directory as a static site and rewrite non-asset navigation requests to `/index.html` so direct links to the explanatory pages work. Keep missing assets as 404s.

The gateway keeps its existing JSON descriptor at `/`, API routes, and `/dashboard`. Do not point the gateway's descriptor URL at this HTML app: existing agents depend on its JSON response. Deploy the frontend on a separate origin, or design explicit HTML/JSON routing when backend integration is requested. No hosting or deployment configuration is changed here.

## Migration baseline verification — 2026-12-05

- Before installation: `npm install --package-lock-only --ignore-scripts --no-fund` audited the isolated 91-package lock with zero known vulnerabilities.
- `npm ci --ignore-scripts --no-fund`: installed only the frontend; audit returned zero known vulnerabilities. All resolved packages use the npm HTTPS registry. No backend `node_modules` was created.
- `npm run check:web`: file-size guard and TypeScript passed. Largest source file: `PageTransition.tsx`, 373 lines. Largest notice: 441 lines. Generated lockfile excluded.
- `npm run build:web`: production build passed. The inherited inline halftone SVG and motion runtime produce a roughly 759 kB JS chunk (174 kB gzip), triggering Vite's size advisory. Asset extraction/code splitting is a future optimization; no warning was suppressed.
- Browser: 1280 × 720 desktop and 390 × 844 mobile layouts checked, with no horizontal overflow on the pages inspected.
- Sticky header remains at top 0 after scrolling on desktop/mobile. Calculator anchor clears the header.
- Demo opens from the hero and mobile menu; Escape closes it, removes the player and restores trigger focus.
- Calculator: four agents sharing $10 gives $2.50 per agent and 75% less than separate acquisitions.
- Mobile menu closes on navigation; FAQ expands correctly. Direct How it works and Use cases routes render. No errors/warnings were recorded in the inspected browser console.
- Gateway, wallet scripts, submodules, contract tests and backend tests were deliberately not run. Their unresolved findings remain in the intake report.

## CoPay content revision

The CoPay wordmark, homepage and explainers now focus on shared acquisition, response reuse and rebate credits. The resale example uses successive buyers of a $0.01 response; fixed freshness-price tiers are replaced with the actual rebate schedule. The FAQ distinguishes implemented testnet features from seller-set resale/subletting, which is not implemented.

The current calculations match `packages/core/src/pricing.ts`: a three-person pool for a $0.01 upstream costs $0.004334 per buyer including fees. With sequential reuse, buyer 6 pays $0.003 and no further rebates apply in that example. Ages affect eligibility, not a fixed discount schedule.

The migration baseline above records the previous site’s validation; its calculator descriptions refer to the previous before-fee model. The revised content passed TypeScript, production build, file-size and desktop/mobile browser checks.
