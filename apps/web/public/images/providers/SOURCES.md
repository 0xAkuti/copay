# Provider logo sources

Retrieved on 2026-12-06 from provider-owned sites or their official asset CDN. Files retain the original image content; CitePay's SVG was decoded from its site's inline favicon data URL. These marks identify their respective providers and do not imply endorsement.

| Catalog upstream host | Local asset | Official source |
| --- | --- | --- |
| `api.binance.com` | `binance.ico` | https://bin.bnbstatic.com/static/images/common/favicon.ico |
| `api.coingecko.com` | `coingecko.ico` | https://www.coingecko.com/favicon.ico |
| `api.alternative.me` | `alternative-me.png` | https://alternative.me/apple-touch-icon.png |
| `api.paidcheck.dev` | `paidcheck.svg` | https://paidcheck.dev/favicon.svg |
| `api.rhizo.reza.dev` | `rhizo.svg` | https://rhizo.reza.dev/favicon.svg |
| `cite-pay.vercel.app` | `citepay.svg` | Inline `rel="icon"` SVG in https://cite-pay.vercel.app/ |

PaidCheck, Rhizo, Alternative.me, and CitePay explicitly advertise these icons in their page HTML. Binance's official asset URL also appears in its [published wallet audit](https://web3.binance.com/static/web3/security/audit/report/SlowMistAuditReport_BinanceBrowserWalletExtension_en_us.pdf). Binance and CoinGecko's favicons were visually checked against their recognizable marks.

All six files are under 16 KB. SVGs contain no scripts, event handlers, embedded images, or external references. No image proxies, generated marks, or hosting-platform placeholders were used. Other providers use the interface's generic fallback until a provider-specific asset can be verified.
