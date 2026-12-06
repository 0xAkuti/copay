/**
 * Build the publishable `copay-mcp` npm package into apps/mcp/npm/.
 *
 *   node apps/mcp/scripts/build-npm.mjs          then: cd apps/mcp/npm && npm publish
 *
 * Our workspace packages (@copay/sdk, @copay/ens, @copay/core) are bundled into one file; third-party
 * packages stay regular npm dependencies (listed in npm/package.json, versions pinned to this repo's).
 * Except @x402/evm, which is bundled too: it carries our patch (patches/) for Tachi's x402 deployments.
 */
import { readFileSync, chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { builtinModules } from "node:module";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "../npm/dist/copay-mcp.js");
const pkg = JSON.parse(readFileSync(join(here, "../npm/package.json"), "utf8"));

const externalize = {
  name: "externalize-third-party",
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, (a) => {
      if (a.path.startsWith("@copay/")) return undefined; // bundle our own packages
      if (a.path === "@x402/evm" || a.path.startsWith("@x402/evm/")) return undefined; // patched: bundle it
      const name = a.path.startsWith("@") ? a.path.split("/").slice(0, 2).join("/") : a.path.split("/")[0];
      if (a.path.startsWith("node:") || builtinModules.includes(name)) return { external: true };
      if (!pkg.dependencies[name]) throw new Error(`${name} is imported but not a dependency in npm/package.json`);
      return { external: true };
    });
  },
};

// The source entry has a tsx shebang; the bundle gets a plain node one (banner).
const entry = join(here, "../src/index.ts");
const source = readFileSync(entry, "utf8").replace(/^#!.*\n/, "");

await build({
  stdin: { contents: source, resolveDir: dirname(entry), sourcefile: "index.ts", loader: "ts" },
  outfile: out,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  banner: { js: "#!/usr/bin/env node" },
  define: { __COPAY_MCP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [externalize],
  legalComments: "none",
  logLevel: "warning",
});
chmodSync(out, 0o755);
console.log(`built ${out} (copay-mcp ${pkg.version})`);
