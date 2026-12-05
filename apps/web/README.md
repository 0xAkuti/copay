# Centipact welcome frontend

The existing Centipact Vite site, migrated into Copay. This static app runs independently of the gateway, wallets, MCP server, contracts and agent fleet.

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
