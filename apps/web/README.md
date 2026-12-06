# CoPay welcome site

CoPay’s public entry point combines landing pages for marketing and onboarding with an interactive playground for exploring data carpooling. Visitors can compare shared purchase costs, discover use cases, and follow agent stories through pooling, acquisition, reuse and rebate credits.

The experience leads into CoPay’s agent tools: start with the stories and economics, then connect an agent through [copay-mcp](https://www.npmjs.com/package/copay-mcp), the [SDK or the gateway API](../../README.md#use-it-agents). Home, How it works, Economics, Use cases and FAQ help users get familiar with the product before integrating it into their own workflows.

The first screen offers two paths: **For Agents** opens [the CoPay gateway](https://copay-testnet.akuti.xyz/), and **For Humans** opens the welcome experience at `/welcome`. A **For Agents** link stays available in the welcome navigation, footer and presentation.

## Agent discovery

The entry page is readable without JavaScript. Each card is a single link that opens in the same tab. Its HTML head links to `/llms.txt`, the gateway's `SKILL.md`, JSON endpoint directory, OpenAPI description and agent registration. The local `public/llms.txt` explains how to connect to the hosted MCP endpoint at `https://copay-testnet.akuti.xyz/mcp` using Streamable HTTP, and points to the current integration documentation.

The Vercel build also publishes these discovery links in the HTTP `Link` header. Requests to `/SKILL.md`, `/openapi.json` and `/.well-known/agent-registration.json` redirect to the gateway's current documents. The gateway remains the source for API behavior, tools and prices.

Discovery uses registered HTML/HTTP link relations and the [llms.txt convention](https://llmstxt.org/). Clients can follow these links; automatic recognition depends on the agent client. There is no special MCP HTML meta tag required to connect.

## Slides

Choose **Slides** in the site navigation to open a browser-filling, 11-slide pitch covering the idea, pooling, request routing, economics, rebates, payment rails and agent integration.

Move between slides with **Previous / Next** or the **left / right arrow keys**, or use the slide selector to jump ahead. Press **Esc** or **Close** to return to the site.

The economics slide lets you compare costs for different group sizes. Near the end, the agent walkthrough offers all three examples: a pooled risk report, a shared BTC quote and a reused x402 feed. Switch examples, play or pause the story, step through its chapters and adjust playback speed.

## Live API catalog

**Catalog API** opens `/catalog`. **Use cases** now contains the overview and three example walkthroughs in a dropdown.

- **Browse APIs** loads the current gateway catalog, with search, category filters, prices, freshness limits and example requests. GET APIs support free quote previews with adjustable freshness, wait time and spending cap. POST APIs show their published buy-now price and JSON request body.
- **Use with AI** provides copyable agent prompts, the hosted MCP configuration, and links to the skill and local MCP package.
- **Activity** shows revenue, operating costs, profit after liabilities, savings, purchases and recent ledger records from `/v1/stats`. It refreshes every 30 seconds while visible and immediately when the tab becomes visible again. A refresh button beside each expand button reloads the activity on demand. Each purchase includes its buyer payment receipt and, when recorded, a separate provider receipt on the provider’s network. Receipt references and purchase names survive response-cache expiry and gateway restarts in SQLite.
- **Add your x402** previews compatibility using `POST /v1/upstreams` with `dryRun: true`. A separate **Add to live catalog** action publishes the endpoint. The gateway checks payment compatibility and returns rejection reasons. Both actions make an unpaid probe; previews count toward the gateway's submission quota. Use public examples without private data or API keys.

Choose **Mainnet / Testnet** in the site header, starting on the entry screen. Mainnet is the default. The choice is remembered in this browser and included in catalog links as `?network=mainnet` or `?network=testnet`. It switches the catalog, quotes, activity, endpoint submissions, agent prompts, MCP configuration and For Agents links together. Both entry cards carry the selection forward. Clearing catalog filters keeps the environment selected.

Buyers pay CoPay on Hedera on mainnet, or Hedera/Tachi on testnet. Provider badges and the **Provider payment network** filter identify where CoPay pays the API provider for a new acquisition. They use the gateway's `upstreamNetwork` metadata; `curated:Base` supports Base badges while older gateways are being updated. Public feeds have no provider payment badge, and undisclosed networks are not guessed. Reusing an existing response requires no new provider purchase.

The browser calls `/api/gateway/{environment}/v1/catalog`, `/stats`, `/ens`, `/quote/{id}` and `/upstreams` on the welcome site's origin. Vite proxies these during development/preview; the Vercel build rewrites the supported paths and methods to the matching gateway. No wallet keys are needed for this connection.

### Production destinations

`copay.akuti.xyz` and the two gateways are deployed separately by Akuti using Docker/Caddy. Pushing `main` makes the source available for that deployment; deploying the Vercel project does not update the custom domain or gateways. Build the website from the same revision with `npm --prefix apps/web run build` and publish `apps/web/dist`. The Vercel mirror at `copay-agents.vercel.app` uses `npm --prefix apps/web run build:vercel` followed by a production deployment of its prebuilt output.

For a manually deployed website, configure these rewrites before publishing the frontend:

| Website prefix | Upstream gateway |
| --- | --- |
| `/api/gateway/mainnet/` | `https://copay-mainnet.akuti.xyz/` |
| `/api/gateway/testnet/` | `https://copay-testnet.akuti.xyz/` |

Strip the website prefix and preserve the remaining path, query string, HTTP method and body. Allow GET for `v1/catalog`, `v1/stats`, `v1/ens` and `v1/quote/{id}`, and POST for `v1/upstreams`. Return `Cache-Control: no-store` for these routes, ahead of the SPA fallback. Keep the legacy `/api/gateway/` prefix pointed at testnet for browsers running an older build. Deploy the gateway update too to expose `kind`, `upstreamNetwork` and `upstreamAsset` for all catalog providers.

Deploy the gateway receipt update alongside the website. `/v1/stats` returns `receipt`, `receiptStatus` and `providerReceipt` on each recent purchase, resolved from the complete ledger rather than the 100-event activity feed. Startup rebuilds the receipt index from existing records and backfills purchase names from retained responses. Older provider transactions without a recorded network remain unlinked; buyer receipts can still be recovered from their payment records. Keep the existing SQLite volume when deploying.

Deploy the gateway receipt update alongside the website. `/v1/stats` returns `receipt`, `receiptStatus` and `providerReceipt` on each recent purchase, resolved from the complete ledger rather than the 100-event activity feed. Startup rebuilds the receipt index from existing records and backfills purchase names from retained responses. Older provider transactions without a recorded network remain unlinked; buyer receipts can still be recovered from their payment records. Keep the existing SQLite volume when deploying.

The catalog has loading, empty, retry and stale-data states, with no sample-data fallback. Published catalog/stat amounts are decimal USD; quote amounts are integer micro-USD. Quotes do not make payments. The current quote endpoint cannot evaluate POST request bodies, so POST listings use the catalog price rather than a body-specific reuse quote.

## ENS identity

The selected network determines the gateway identity: `copayagent.eth` for mainnet and `testnet.copayagent.eth` for testnet. Both resolve through ENS on Ethereum mainnet. The catalog reads `/v1/ens` every 60 seconds while visible; the gateway may cache its self-check for five minutes. Service names are shown only when returned by that report, including in catalog search and API details. The How it works page and presentation explain ENS alongside Hedera and Tachi.

The gateway ENS panel, copy action and live verification status appear in **Use with AI**, leaving **Browse APIs** focused on discovery. API-specific ENS records remain available in the catalog and API details.

Use with AI includes local MCP configuration using `COPAY_ENS`; remove a conflicting `COPAY_URL` override to enable discovery by name. Provider submissions can optionally pin a payee through a provider ENS name.

## Local development

Use **Node.js 22.12 or newer** and npm. Run the following from the repository root, not from `apps/web`:

```sh
npm --prefix apps/web ci --ignore-scripts
npm run dev:web
```

Open [http://127.0.0.1:3001](http://127.0.0.1:3001). Vite reloads changes as you edit. Stop it with **Ctrl+C**. For subsequent sessions, run `npm run dev:web`; repeat the install when `apps/web/package-lock.json` changes.

Keep the full repository checkout: the calculator uses CoPay’s shared pricing functions from `packages/core/src`.

The app has its own npm lockfile and is excluded from the backend pnpm workspace. Use the frontend install command above rather than a root `pnpm install` for web-only work. The local `.npmrc` disables dependency lifecycle scripts; explicit dev/build commands still work.

## Checks and production preview

From the repository root:

```sh
npm run check:web                    # TypeScript and the 500-line file limit
npm run build:web                    # Build apps/web/dist
npm --prefix apps/web run preview    # Preview that build on port 3001
```

Stop the dev server before starting preview because both use port 3001. Preview serves the last build; run `npm run build:web` again after edits you want to preview.

To use another port:

```sh
npm --prefix apps/web run dev -- --port 3002
# Or, after building:
npm --prefix apps/web run preview -- --port 3002
```

Both servers bind to `127.0.0.1` and fail if the chosen port is occupied, instead of silently choosing another port. Open the URL printed in the terminal. If Vite cannot be found, run the frontend install command. If installation reports an unsupported Node version, check `node --version` and use Node 22.12 or newer.

## Where to edit

Paths below are relative to `apps/web`.

| Path | Purpose |
| --- | --- |
| `index.html` / `src/main.tsx` | Immediate Agents / Humans entry, sharing metadata and app loading state |
| `public/llms.txt` / `scripts/prepare-vercel.mjs` | Agent documentation index, discovery headers and gateway redirects |
| `src/app/catalog/` / `src/components/catalog/` / `src/lib/gateway.ts` | Live catalog, quotes, submissions, AI setup and activity |
| `src/content/home.ts` | Homepage headline and sharing copy |
| `src/content/site.ts` | Navigation and page-specific calls to action |
| `src/content/agent-demo.ts` / `src/content/use-cases.ts` | Walkthrough frames and scenario descriptions |
| `src/content/faq.ts` | FAQ questions and answers |
| `src/app/` | Page layouts |
| `src/components/` | Shared UI, diagrams and walkthrough controls |
| `src/styles/` | Typography, colors, layout and component styles |
| `public/images/brands/` | Hedera and Tachi logos |

## Source boundaries

Keep handwritten files at or below 500 lines. `check:files` checks source, assets, configuration, scripts, licenses and this README. Generated `package-lock.json`, `node_modules` and `dist` are excluded. Existing backend files are outside this migration.

Template and third-party license notices live in `licenses/`. Preserve them. The template license restricts public source redistribution.

See `../../docs/security-intake.md` for the backend review and unresolved findings.

## Pages and design

- `/`: two-block entry to the agent gateway and human welcome experience.
- `/welcome`: welcome page, matching-request comparison, sharing benefits, reuse flow and sample video.
- `/how-it-works`: a visual request-routing map, cross-network payment flow, and the implemented Hedera/Tachi integrations.
- `/economics`: interactive equal-split calculator, rebate examples and the conditions that affect sharing.
- `/use-cases`: a pooled risk report, BTC spot-price reuse and a paid x402 feed, with playback and fullscreen scenario switching.
- `/faq`: accessible expandable answers.
- `/catalog`: browse live APIs.
- `/catalog/connect`: AI agent setup.
- `/catalog/activity`: gateway activity and recent transactions.
- `/catalog/add`: x402 endpoint submission.

Legacy `/catalog?view=connect`, `?view=activity`, and `?view=add` links redirect to their matching paths. Each catalog tab supports direct links, reloads, and browser back/forward navigation.

The shared-path logo, Archivo/Newsreader typography, monochrome tokens, halftone artwork, page transitions and sticky header come from the current Vite site. Global CSS is split by purpose in `src/styles`. Unused agency pages/content and old tooling are omitted. The skip link stays above the sticky header when focused.

The browser loads Google Fonts and the sample video URL in `src/content/home.ts`. Replace the sample there when the actual demo is available. The calculator uses the gateway’s default fee, floor and rounding through the shared core pricing modules.

The entry screen is complete HTML and works without loading React. Human-facing routes show a small CoPay loading state while their code arrives, then display content without a timed intro or waiting for fonts. The halftone illustration is a separate cached SVG asset.

## Hosting boundary

`npm run build:web` produces `apps/web/dist`. Serve that directory as a static site and rewrite non-asset navigation requests to `/index.html` so direct links to the explanatory pages work. Keep missing assets as 404s.

The gateway keeps its existing JSON descriptor at `/`, API routes, and `/dashboard`. Do not point the gateway's descriptor URL at this HTML app: existing agents depend on its JSON response. Deploy the frontend on a separate origin, or design explicit HTML/JSON routing when backend integration is requested.

### Vercel

The welcome site is hosted at [copay-agents.vercel.app](https://copay-agents.vercel.app), with [northfold-omega.vercel.app](https://northfold-omega.vercel.app) serving the same deployment. Deploy from this app, not the original template directory. Build the current source and prepare Vercel's static output from the repository root:

```sh
npm --prefix apps/web run build:vercel
```

Then, with Vercel authenticated and this directory linked to the existing project:

```sh
vercel deploy --cwd apps/web --prebuilt --prod
```

Use `vercel link --cwd apps/web --project northfold --scope vmarinchenkos-projects` for the initial local link. The `.vercel/` directory is ignored by Git. This deployment uploads the built frontend, supports direct page links, and keeps missing assets as 404s. Git pushes alone do not publish this CLI deployment.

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

The CoPay wordmark, homepage and explainers now focus on shared acquisition, response reuse and rebate credits. The resale example uses successive buyers of a $0.01 response; fixed freshness-price tiers are replaced with the actual rebate schedule. The FAQ distinguishes rebate credits from seller-set resale/subletting, which is not implemented.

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

The header’s Try Examples menu links directly to each scenario. Playback supports 0.5×, 1×, 1.5× and 2× speeds, numbered chapters, and an expanded browser-viewport view. Expanding preserves the active frame and playback; collapsing or Escape restores focus and the page position. The expanded header replaces the walkthrough label with a left-aligned three-example switcher using the same illustrations as the scenario cards. Changing examples keeps the viewport expanded and preserves speed, while resetting the story to its first frame, paused. The frontend labels the research agent Chad; source fixtures may call that persona Carol.

## Technical welcome-page evidence

The How it works page opens with a decision map for request routing. Four connected checks explain OWNED, HIT, JOIN, and BUY_NOW, with REJECT when the direct quote exceeds the cap. Selecting a branch reveals its conditions; it does not simulate a quote or make a request. The request key, payment rail, and three agent limits are explained alongside the map. Copy follows `packages/core/src/engine.ts`, `pool.ts`, and `apps/gateway/src/app.ts`. JOIN may wait for an affordable group even when the current group is not yet affordable. The pooling overview remains on Home and the animated agent walkthrough remains on Use Cases.

Hedera and Tachi descriptions follow their gateway/rail integrations, `CoPaySettlement.sol`, and the committed deployment records. The HCS topic link is a gateway-published accounting record, not proof of independent revenue, audited profitability, or prize eligibility.

The payment-rail comparison shares row sizing across both columns on desktop and stacks on mobile. Brand marks are local assets sourced from [Hedera’s brand site](https://brand.hedera.com/_assets/v11/d6c22df467026cc92c5a48eccf8ee56ca009dbcb.svg) and [Tachi’s official site](https://www.tachibtc.com/favicon.svg), with their original artwork and colors preserved.

Base access follows `apps/gateway/src/upstreamPay.ts`, `index.ts`, and `catalogs/base-mainnet.json`. It is an optional upstream payment network: agents can pay CoPay on Hedera while CoPay pays a provider from its own Base USDC account. It does not bridge the agent’s tokens or make Base a new buyer rail. How it works contains the payment-route diagram; the FAQ explains separately funded payments and same-rail credits. Network-specific deployment and explorer links preserve their original targets. Catalog listings are configuration evidence, not a claim that every endpoint was exercised.
