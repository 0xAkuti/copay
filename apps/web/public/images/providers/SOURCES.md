# Provider logo sources

Retrieved on 2026-12-06 from provider-owned sites, their linked repositories, or their official asset CDN. Files retain the original image content; CitePay, Holdfast, and Tare SVGs were decoded from their sites' inline favicon data URLs. These marks identify their respective providers and do not imply endorsement.

| Catalog upstream host | Local asset | Official source |
| --- | --- | --- |
| `api.binance.com` | `binance.ico` | https://bin.bnbstatic.com/static/images/common/favicon.ico |
| `api.coingecko.com` | `coingecko.ico` | https://www.coingecko.com/favicon.ico |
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

Providers without a verified logo use the interface's service icons in `ProviderServiceIcon.tsx`. These original outline symbols describe market data, news, audits, risk reports, payments, security checks, opportunities, swaps, inference, and creative APIs. They are not presented as provider logos, and they also replace logos that fail to load.

Public homepages, standard favicon paths, linked documentation, and agent metadata were checked for the remaining catalog providers. Generic Next.js and ngrok favicons were rejected. Several services expose only API responses, text branding, or unavailable endpoints; their hosting platform's logo is not used as the provider identity.
