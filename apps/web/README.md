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
- `/how-it-works`: a visual request-routing map, cross-network payment flow, and the implemented Hedera/Tachi integrations.
- `/economics`: interactive equal-split calculator and separate freshness examples.
- `/use-cases`: BTC spot-price reuse, a pooled risk-report fixture, and the Hedera x402 demo.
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

The current calculations match `packages/core/src/pricing.ts`: a three-person pool for a $0.01 upstream costs $0.004334 per buyer including fees, before settlement gas. The default cost-share floor is the greater of 10% of upstream cost and $0.0005, capped at the upstream cost. With sequential reuse of the $0.01 example, buyer 11 pays $0.002 and no further rebates apply. Ages affect eligibility, not a fixed discount schedule.

The migration baseline above records the previous site’s validation; its calculator descriptions refer to the previous before-fee model. The revised content passed TypeScript, production build, file-size and desktop/mobile browser checks.

## Use-case evidence

The revised examples are static walkthroughs, not live executions or provider offers. Their pricing uses the pure core functions.

| Example | Repository basis | Boundary |
| --- | --- | --- |
| BTC spot-price reuse | `apps/gateway/src/feeds.ts` (`spot-price`) and `agents/src/fleet.ts` (trader/portfolio personas) | A worked sequence using the configured $0.01 notional demo cost and 15-second default accepted age. Retention is capped at 24 hours; it does not override a buyer’s age limit. Public feeds are opt-in. |
| Two-agent risk-report pool | `apps/gateway/test/harness.ts` and `apps/gateway/test/sdk.test.ts` | Synthetic `btc-risk` fixture, `asset=DOGE`, $0.05 upstream cost, 30-second wait, $0.03 caps; asserted JOIN price $0.02875 each. The tests were read, not executed for this content edit. |
| Hedera paid-feed reuse | `agents/src/hedera-e2e.ts` | Default resource `usevouch-price`, catalog-supplied parameters, 120-second age, sequential Alice/Bob/Carol/Alice requests. Expected decisions require an initially new purchase and eligible follow-ups. Current prices and availability are not asserted. |

The Use Cases page is an interactive, simulated agent theatre: choose a scenario, play/pause, step through chapters, or inspect the request log. The default seven-frame story combines the SDK pool fixture with the core pool-to-HIT and OWNED behaviors (`packages/core/test/engine.test.ts`). It shows the near-deadline wait, one acquisition, settlement, a third buyer’s $0.019167 HIT, $0.008333 credit to each earlier buyer, and a free eligible reread. All amounts derive from core pricing. Timing is compressed; no API or payment runs. Scenario changes reset playback; hidden tabs pause it, and reduced-motion preferences disable moving packets and transitions. Previous illustrations remain on scenario selectors and homepage cards. Components and styles are split into files under 500 lines.

A shared copay-mcp feature on Home and Use Cases links to the npm package and shows the launch command, Node requirement and six tools. These details were checked against the official npm registry README (version 0.1.1) on 2026-12-05; the package was not installed or executed.

The header’s Try Examples menu links directly to each scenario. Playback supports 0.5×, 1×, 1.5× and 2× speeds, numbered chapters, and an expanded browser-viewport view. Expanding preserves the active frame and playback; collapsing or Escape restores focus and the page position. The expanded header replaces the walkthrough label with a left-aligned three-example switcher using the same illustrations as the scenario cards. Changing examples keeps the viewport expanded and preserves speed, while resetting the story to its first frame, paused. The frontend labels the research agent Chud; source fixtures may call that persona Carol.

## Technical welcome-page evidence

The How it works page opens with a decision map for request routing. Four connected checks explain OWNED, HIT, JOIN, and BUY_NOW, with REJECT when the direct quote exceeds the cap. Selecting a branch reveals its conditions; it does not simulate a quote or make a request. The request key, payment rail, and three agent limits are explained alongside the map. Copy follows `packages/core/src/engine.ts`, `pool.ts`, and `apps/gateway/src/app.ts`. JOIN may wait for an affordable group even when the current group is not yet affordable. The pooling overview remains on Home and the animated agent walkthrough remains on Use Cases.

Hedera and Tachi descriptions follow their gateway/rail integrations, `CoPaySettlement.sol`, and the committed deployment records. The HCS topic link is a gateway-published accounting record, not proof of independent revenue, audited profitability, or prize eligibility.

The payment-rail comparison shares row sizing across both columns on desktop and stacks on mobile. Brand marks are local assets sourced from [Hedera’s brand site](https://brand.hedera.com/_assets/v11/d6c22df467026cc92c5a48eccf8ee56ca009dbcb.svg) and [Tachi’s official site](https://www.tachibtc.com/favicon.svg), with their original artwork and colors preserved.

Base access follows `apps/gateway/src/upstreamPay.ts`, `index.ts`, and `catalogs/base-mainnet.json`. It is an optional upstream payment network: agents can pay CoPay on Hedera while CoPay pays a provider from its own Base USDC account. It does not bridge the agent’s tokens or make Base a new buyer rail. How it works contains the payment-route diagram; the FAQ explains separately funded payments and same-rail credits. Network-specific deployment and explorer links preserve their original targets. Catalog listings are configuration evidence, not a claim that every endpoint was exercised.
