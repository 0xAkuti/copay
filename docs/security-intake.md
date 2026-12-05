# Copay intake review — 2026-12-05

Reviewed upstream commit `cd4514746f62ebdfe2929c65b852a3f7593be87c` before installing dependencies or running repository code.

## Result and limits

No obvious malicious startup, credential-exfiltration, obfuscated execution, destructive shell payload, checkout filter, or npm lifecycle hook was found in the tracked configuration and entry points inspected. This is a static intake review, **not a guarantee that the repository is exploit-free** or an audit of the settlement contracts.

The backend has known dependency advisories and conditional network risks. It has not been installed or executed for this migration. The frontend is an independent static app with its own dependency lock and no backend imports or wallet environment configuration.

## Intake precautions

- Cloned without checkout, hooks, recursive submodules, or local/ext Git transports; inspected tracked configuration before checkout.
- Local `core.hooksPath=/dev/null` and `submodule.recurse=false` remain set.
- Checked package scripts, lockfile package sources, executable/symlink entries, Git configuration files, process execution sites, gateway startup, upstream fetching, MCP startup, and transaction/deployment scripts.
- Did not read wallet keys, initialize submodules, start the gateway/MCP/fleet, execute contract tests, run Docker, or submit transactions.
- Dependency advisory requests sent package names and locked versions only to npm's HTTPS bulk advisory endpoint. No dependency code was executed for that check.

## Findings

| Finding | Evidence | Impact / follow-up |
| --- | --- | --- |
| Known dependency advisories | `pnpm-lock.yaml`: Axios 1.12.0, Valibot 1.1.0, ws 8.17.1 | Upgrade the owning backend dependency chains and run appropriate isolated tests before backend use. Newer Valibot 1.6.0 and ws 8.23.1 also coexist in the lock; their presence does not remove the older vulnerable copies. See advisories below. |
| Incomplete upstream destination filtering | `apps/gateway/src/upstream.ts`, `Catalog.ingestBazaar` and `Upstream.fetch` | Filtering requires HTTPS and rejects only strings containing localhost/127.0.0.1. Private/link-local addresses, alternate loopbacks, DNS resolution and redirect targets are not comprehensively checked. A malicious accepted catalog URL could cause server-side requests into private networks. Prefer an explicit trusted destination policy plus resolved-IP/redirect validation and restricted egress. Not exploit-tested. |
| Unbounded upstream response buffering | `apps/gateway/src/upstream.ts`, `res.arrayBuffer()` | A large response can exhaust gateway memory. Add an enforced streaming byte limit, including unknown/misleading Content-Length. Timeout alone is insufficient. |
| Shell execution enabled for contract tests | `contracts/foundry.toml`: `ffi = true` | Foundry tests may invoke external programs. Three third-party submodules were not fetched or reviewed; do not treat contract tests as sandboxed. |
| Wallet-enabled entry points | `apps/gateway/src/index.ts`, `agents/src/fleet.ts`, `packages/rails/scripts/`, `packages/ens/scripts/register.ts` | These intentionally use supplied keys and can send transactions. Gateway startup contacts external services and opens a listener. Keep credentials out of frontend development; these commands are outside this migration's execution boundary. |
| Backend dependency build permission | `pnpm-workspace.yaml`: esbuild allowed, protobufjs denied | A full workspace install may execute allowed native dependency build scripts. The frontend install uses `--ignore-scripts` and does not install the backend workspace. |

The dashboard uses text DOM nodes and HTML escaping for the reviewed dynamic output; no direct unescaped HTML sink was identified there. Static review did not establish exploitability of every advisory in Copay's call paths.

## Locked backend dependency advisories

Source: npm registry bulk advisory API, queried 2026-12-05. These are advisory records, not a count of independently exploitable application vulnerabilities.

| Package | Severity | Advisory |
| --- | --- | --- |
| axios | high | [Axios has prototype pollution read-side gadgets in HTTP adapter that allow credential injection and request hijacking](https://github.com/advisories/GHSA-q8qp-cvcw-x6jj) |
| axios | moderate | [Axios has Unrestricted Cloud Metadata Exfiltration via Header Injection Chain](https://github.com/advisories/GHSA-fvcv-3m26-pcqx) |
| axios | moderate | [Axios: unbounded recursion in toFormData causes DoS via deeply nested request data](https://github.com/advisories/GHSA-62hf-57xw-28j9) |
| axios | high | [Axios: Regular Expression Denial of Service (ReDoS) via Cookie Name Injection](https://github.com/advisories/GHSA-hfxv-24rg-xrqf) |
| axios | high | [Allocation of Resources Without Limits or Throttling in Axios](https://github.com/advisories/GHSA-777c-7fjr-54vf) |
| axios | high | [Axios: Proxy-Authorization Credential Leak to Origin Server Across HTTP-to-HTTPS Redirect in Axios Node.js HTTP Adapter](https://github.com/advisories/GHSA-p92q-9vqr-4j8v) |
| axios | high | [Axios: Proxy-Authorization header leaks to redirect target when proxy is re-evaluated to direct connection](https://github.com/advisories/GHSA-j5f8-grm9-p9fc) |
| axios | high | [axios Vulnerable to Credential Theft and Response Hijacking via Prototype Pollution Gadget in Config Merge](https://github.com/advisories/GHSA-3g43-6gmg-66jw) |
| axios | high | [axios Vulnerable to Full Man-in-the-Middle via Prototype Pollution Gadget in `config.proxy`](https://github.com/advisories/GHSA-35jp-ww65-95wh) |
| axios | moderate | [axios has DoS & Header Injection via Prototype Pollution Read-Side Gadgets in axios merge functions](https://github.com/advisories/GHSA-898c-q2cr-xwhg) |
| axios | moderate | [Axios has a NO_PROXY Hostname Normalization Bypass that Leads to SSRF](https://github.com/advisories/GHSA-3p68-rc4w-qgx5) |
| axios | moderate | [Axios: Authentication Bypass via Prototype Pollution Gadget in `validateStatus` Merge Strategy](https://github.com/advisories/GHSA-w9j2-pvgh-6h63) |
| axios | high | [Axios: Incomplete Fix for CVE-2025-62718 — NO_PROXY Protection Bypassed via RFC 1122 Loopback Subnet (127.0.0.0/8) in Axios 1.15.0](https://github.com/advisories/GHSA-pmwg-cvhr-8vh7) |
| axios | moderate | [Axios: Invisible JSON Response Tampering via Prototype Pollution Gadget in `parseReviver`](https://github.com/advisories/GHSA-3w6x-2g7m-8v23) |
| axios | low | [Axios: Null Byte Injection via Reverse-Encoding in AxiosURLSearchParams](https://github.com/advisories/GHSA-xhjh-pmcv-23jw) |
| axios | moderate | [Axios: CRLF Injection in multipart/form-data body via unsanitized blob.type in formDataToStream](https://github.com/advisories/GHSA-445q-vr5w-6q77) |
| axios | moderate | [Axios: no_proxy bypass via IP alias allows SSRF](https://github.com/advisories/GHSA-m7pr-hjqh-92cm) |
| axios | moderate | [Axios' HTTP adapter-streamed uploads bypass maxBodyLength when maxRedirects: 0](https://github.com/advisories/GHSA-5c9x-8gcm-mpgx) |
| axios | moderate | [Axios: HTTP adapter streamed responses bypass maxContentLength](https://github.com/advisories/GHSA-vf2m-468p-8v99) |
| axios | high | [Axios: Prototype Pollution Gadgets - Response Tampering, Data Exfiltration, and Request Hijacking](https://github.com/advisories/GHSA-pf86-5x62-jrwf) |
| axios | high | [Axios: Header Injection via Prototype Pollution](https://github.com/advisories/GHSA-6chq-wfr3-2hj9) |
| axios | moderate | [Axios: XSRF Token Cross-Origin Leakage via Prototype Pollution Gadget in `withXSRFToken` Boolean Coercion](https://github.com/advisories/GHSA-xx6v-rp6x-q39c) |
| axios | high | [Axios is Vulnerable to Denial of Service via __proto__ Key in mergeConfig](https://github.com/advisories/GHSA-43fc-jf86-j433) |
| axios | moderate | [Axios: Prototype pollution gadgets can alter axios request construction](https://github.com/advisories/GHSA-mmx7-hfxf-jppx) |
| axios | moderate | [Axios: Deep formToJSON Key Recursion Can Cause Denial of Service](https://github.com/advisories/GHSA-pmv8-rq9r-6j72) |
| axios | moderate | [Axios: Nested axios option objects can consume polluted prototype values](https://github.com/advisories/GHSA-7q8q-rj6j-mhjq) |
| axios | moderate | [Axios: Fetch adapter `ReadableStream` uploads bypass `maxBodyLength`](https://github.com/advisories/GHSA-jqh4-m9w3-8hp9) |
| axios | moderate | [Axios: Excessive recursion in formDataToJSON can cause denial of service](https://github.com/advisories/GHSA-42h9-826w-cgv3) |
| axios | moderate | [Axios: Prototype pollution gadget in fetch adapter can alter outbound requests](https://github.com/advisories/GHSA-vh66-26gq-q6x8) |
| axios | moderate | [Axios: Prototype-Pollution Gadget in the Default Instance Allows Inherited Object.prototype.method to Override HTTP Method](https://github.com/advisories/GHSA-9fr6-4gfg-395g) |
| axios | moderate | [Axios: Header Injection via Inherited headers After Minimal Interceptor](https://github.com/advisories/GHSA-j8rh-479h-cp32) |
| axios | moderate | [Axios: Fetch Adapter Header Injection via Inherited FormData getHeaders](https://github.com/advisories/GHSA-4hqw-qxg8-jxx2) |
| valibot | high | [Valibot has a ReDoS vulnerability in `EMOJI_REGEX`](https://github.com/advisories/GHSA-vqpr-j7v3-hqw9) |
| valibot | moderate | [Valibot: record() issue paths can make flatten() throw for inherited Object property names](https://github.com/advisories/GHSA-5qjj-4xww-7phc) |
| ws | moderate | [ws: Uninitialized memory disclosure](https://github.com/advisories/GHSA-58qx-3vcg-4xpx) |
| ws | high | [ws: Memory exhaustion DoS from tiny fragments and data chunks](https://github.com/advisories/GHSA-96hv-2xvq-fx4p) |
| ws | high | [ws: Memory exhaustion DoS via unbounded automatic pong responses](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) |

## Frontend migration boundary

The old frontend lock also contained advisories in development-tool dependencies (`minimatch` and `cross-spawn`). Its stale lock and unused agency tooling are not copied. The destination resolves only the required Vite/React/style/motion toolchain, checks its own lock, and installs with lifecycle scripts disabled. Final results are recorded in the frontend README.

The new frontend does not connect a wallet, pay for data, or invoke the gateway. Prices and product flows remain illustrative. Google Fonts and the explicitly labelled sample video are the inherited browser-side external resources.

## File sizes and licensing

All new handwritten frontend source/configuration/documentation files must stay at or below 500 lines. A checked-in script enforces this for the frontend. Generated dependency lockfiles are exempt; upstream already contains a 3,237-line lockfile, a 781-line gateway module, and a 1,175-line generated contract artifact module. They are not refactored by this migration.

The destination was verified private. Preserve the original Northfold template license and third-party notices with the frontend. The template license restricts redistribution, including public source repositories; do not remove those notices or make the migrated source public without appropriate rights.
