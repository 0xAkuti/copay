import { access, cp, mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const output = fileURLToPath(new URL("../.vercel/output/", import.meta.url));
const agentGateway = "https://copay-mainnet.akuti.xyz";
const catalogGateway = "https://copay-testnet.akuti.xyz";
const discoveryLinks = [
  '</llms.txt>; rel="describedby"; type="text/plain"',
  `<${agentGateway}/SKILL.md>; rel="describedby"; type="text/markdown"`,
  `<${agentGateway}/>; rel="service"; type="application/json"; title="CoPay / Mainnet agent gateway"`,
  `<${agentGateway}/openapi.json>; rel="service-desc"; type="application/json"`,
  `<${agentGateway}/.well-known/agent-registration.json>; rel="service-meta"; type="application/json"`,
  `<${catalogGateway}/>; rel="service"; type="application/json"; title="CoPay / Testing gateway"`,
].join(", ");

// Package only the public frontend build; preserve Vercel's project link.
await access(`${dist}/index.html`);
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(dist, `${output}/static`, { recursive: true });
await writeFile(`${output}/config.json`, `${JSON.stringify({
  version: 3,
  routes: [
    { src: "^/(?:|welcome/?|how-it-works/?|economics/?|use-cases/?|faq/?|catalog(?:/(?:connect|activity|add))?/?|llms\\.txt)$", headers: { Link: discoveryLinks }, continue: true },
    { src: "^/llms\\.txt$", headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" }, continue: true },
    // Keep conventional discovery URLs on this origin tied to the gateway's current docs.
    { src: "^/SKILL\\.md$", status: 307, headers: { Location: `${agentGateway}/SKILL.md` } },
    { src: "^/openapi\\.json$", status: 307, headers: { Location: `${agentGateway}/openapi.json` } },
    { src: "^/\\.well-known/agent-registration\\.json$", status: 307, headers: { Location: `${agentGateway}/.well-known/agent-registration.json` } },
    // Both environments use explicit allowlisted origins; never proxy a caller-provided URL.
    ...["mainnet", "testnet"].flatMap(environment => [
      { src: `^/api/gateway/${environment}/(v1/(?:catalog|stats|ens|quote/[A-Za-z0-9_-]+))$`, methods: ["GET"], dest: `https://copay-${environment}.akuti.xyz/$1`, headers: { "Cache-Control": "no-store" } },
      { src: `^/api/gateway/${environment}/v1/upstreams$`, methods: ["POST"], dest: `https://copay-${environment}.akuti.xyz/v1/upstreams`, headers: { "Cache-Control": "no-store" } },
    ]),
    // Preserve the old testnet paths for already-open browser sessions.
    { src: "^/api/gateway/(v1/(?:catalog|stats|ens|quote/[A-Za-z0-9_-]+))$", methods: ["GET"], dest: `${catalogGateway}/$1`, headers: { "Cache-Control": "no-store" } },
    { src: "^/api/gateway/v1/upstreams$", methods: ["POST"], dest: `${catalogGateway}/v1/upstreams`, headers: { "Cache-Control": "no-store" } },
    { src: "^/api/.*$", status: 404 },
    { handle: "filesystem" },
    { src: "/(?:assets|images)(?:/.*)?", status: 404 },
    { src: "/.*\\.[^/]+$", status: 404 },
    { src: "/.*", dest: "/index.html" },
  ],
}, null, 2)}\n`);

console.log("Prepared .vercel/output with static assets and page navigation fallback.");
