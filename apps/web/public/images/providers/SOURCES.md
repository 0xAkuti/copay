# Provider logo sources

Retrieved on 2026-12-06 from provider-owned sites, their linked repositories, or their official asset CDN. Files retain the original image content; CitePay, Holdfast, and Tare SVGs were decoded from their sites' inline favicon data URLs. These marks identify their respective providers and do not imply endorsement.

| Catalog upstream host | Local asset | Official source |
| --- | --- | --- |
| `messari.io` and subdomains | `messari.png` | https://docs.messari.io/mintlify-assets/_mintlify/favicons/messari-f8af6bf9/xHhRKBO2Q9QikT-E/_generated/favicon/android-chrome-192x192.png, linked by https://docs.messari.io/ |
| `glassnode.com` and subdomains | `glassnode.png` | https://glassnode.com/favicon.png, linked by https://glassnode.com/ |
| `nansen.ai` and subdomains | `nansen.png` | https://framerusercontent.com/images/X6PAJXo4BDwSFLJcxI2JZNWsQ.png, linked by https://www.nansen.ai/ |
| `elfa.ai` and subdomains | `elfa.png` | https://elfa.ai/icon.png?icon.6c808fcd.png, linked by https://elfa.ai/ |
| `massive.com` and subdomains | `massive.png` | https://massive.com/brands/favicon-massive.png, linked by https://massive.com/ |
| `exa.ai` and subdomains | `exa.ico` | https://exa.ai/favicon.ico?v=2026-12-01, linked by https://exa.ai/ |
| `you.com` and subdomains | `you.png` | https://you.com/icon.png?icon.3dm_2p8qz9a3y.png, linked by https://you.com/ |
| `twitterapi.io` and subdomains | `twitterapi.svg` | https://twitterapi.io/icon.svg, linked by https://twitterapi.io/ (the API vendor's own mark, not the X logo) |
| `api.binance.com` | `binance.ico` | https://bin.bnbstatic.com/static/images/common/favicon.ico |
| `coingecko.com` and subdomains (including `pro-api.coingecko.com`) | `coingecko.ico` | https://www.coingecko.com/favicon.ico |
| `api.alternative.me` | `alternative-me.png` | https://alternative.me/apple-touch-icon.png |
| `api.paidcheck.dev` | `paidcheck.svg` | https://paidcheck.dev/favicon.svg |
| `api.rhizo.reza.dev` | `rhizo.svg` | https://rhizo.reza.dev/favicon.svg |
| `cite-pay.vercel.app` | `citepay.svg` | Inline `rel="icon"` SVG in https://cite-pay.vercel.app/ |
| `spread-agent.vercel.app` | `spread.svg` | https://spread-agent.vercel.app/favicon.svg, linked by https://spread-agent.vercel.app/docs |
| `crashtest.38-49-219-205.sslip.io` | `holdfast.svg` | Inline `rel="icon"` SVG in https://crashtest.38-49-219-205.sslip.io/ |
| `tare-djha.onrender.com` | `tare.svg` | Inline `rel="icon"` SVG in https://tare-djha.onrender.com/ |
| `alih-sooty.vercel.app` | `alih.svg` | https://raw.githubusercontent.com/PugarHuda/alih/main/docs/logo.svg, from the repository linked by the provider homepage and `/.well-known/agent.json` |

PaidCheck, Rhizo, Alternative.me, and CitePay explicitly advertise these icons in their page HTML. Binance's official asset URL also appears in its [published wallet audit](https://web3.binance.com/static/web3/security/audit/report/SlowMistAuditReport_BinanceBrowserWalletExtension_en_us.pdf). Binance and CoinGecko's favicons were visually checked against their recognizable marks.

Each logo file is under 16 KB. SVGs contain no scripts, event handlers, embedded images, or external references; Spread's gradients and clip paths reference only IDs within its own file. Assets are served locally, without third-party image proxies or runtime requests to provider websites.

Providers without a verified logo use the existing `/images/brands/hedera.svg` network mark when their title, description, or tags explicitly mention Hedera, HBAR, HCS, or SaucerSwap. This indicates network relevance, not Hedera ownership or endorsement. Provider logos take precedence, including for services that support multiple networks.

Known CoPay-routed resource IDs preserve their original provider logos: `spot-price` (Binance), `coin-markets` (CoinGecko), `fear-greed` (Alternative.me), `rhizo-chat-completions` (Rhizo), `paidcheck-check` / `paidcheck-probe` (PaidCheck), and `spread-agent-signal-divergence` (Spread). These IDs and direct upstream hosts were verified against the testnet gateway's `/v1/catalog` on 2026-12-06. Matching is restricted to `/v1/r/{id}` on `copay-testnet.akuti.xyz`, `copay-mainnet.akuti.xyz`, and legacy `copay.akuti.xyz` URLs still present in catalog records. The latter now serves the website.

Remaining endpoints use the interface's service icons in `ProviderServiceIcon.tsx`. These original outline symbols describe market data, news, audits, risk reports, payments, security checks, opportunities, swaps, inference, and creative APIs. They are not presented as provider logos. Failed images fall back to a relevant network mark, then a service icon.

Public homepages, standard favicon paths, linked documentation, and agent metadata were checked for the remaining catalog providers. Generic Next.js and ngrok favicons were rejected. Several services expose only API responses, text branding, or unavailable endpoints; their hosting platform's logo is not used as the provider identity.

Provider recognition uses an explicit domain allowlist and a dot boundary for subdomains, so `pro-api.coingecko.com` matches CoinGecko while `coingecko.com.example.org` does not. Shared hosting roots such as `vercel.app` are never matched. Mainnet resource IDs for CoinGecko, Glassnode, Nansen, Elfa, Massive, Exa, You.com, and TwitterAPI.io were verified against `https://copay-mainnet.akuti.xyz/v1/catalog` on 2026-12-06 and retain those logos when routed through CoPay. Descriptions mentioning another brand do not override the actual upstream provider.
