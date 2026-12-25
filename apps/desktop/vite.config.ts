import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@brand": fileURLToPath(new URL("../../brand.config.json", import.meta.url)),
    },
  },
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    license: { fileName: ".vite/license.json" }, // read by scripts/third-party-licenses.mjs
    target: ["es2022", "safari16.4", "chrome111"],
    chunkSizeWarningLimit: 900,
    rollupOptions: { output: { manualChunks: (id: string) => (id.includes("recharts") || id.includes("d3-") ? "charts" : undefined) } },
  },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
