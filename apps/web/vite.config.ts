import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  // Only Vite's default VITE_ variables are exposed; never load backend keys.
  server: { host: "127.0.0.1", port: 3001, strictPort: true, proxy: gatewayProxy() },
  preview: { host: "127.0.0.1", port: 3001, strictPort: true, proxy: gatewayProxy() },
});

function gatewayProxy() {
  return {
    ...Object.fromEntries((["mainnet", "testnet"] as const).map(environment => [
      `^/api/gateway/${environment}/v1/(?:catalog|stats|ens|quote/[A-Za-z0-9_-]+|upstreams)(?:\\?.*)?$`,
      {
        target: `https://copay-${environment}.akuti.xyz`, changeOrigin: true,
        rewrite: (path: string) => path.replace(`/api/gateway/${environment}`, ""),
      },
    ])),
    "^/api/gateway/v1/(?:catalog|stats|ens|quote/[A-Za-z0-9_-]+|upstreams)(?:\\?.*)?$": {
      target: "https://copay-testnet.akuti.xyz", changeOrigin: true,
      rewrite: (path: string) => path.replace(/^\/api\/gateway/, ""),
    },
  };
}
