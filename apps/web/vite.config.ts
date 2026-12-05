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
  server: { host: "127.0.0.1", port: 3001, strictPort: true },
  preview: { host: "127.0.0.1", port: 3001, strictPort: true },
});
