import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { devlog } from "./scripts/devlog-plugin.mjs";

export default defineConfig({
  plugins: [react(), devlog()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**", "**/target/**", "**/logs/**"] },
  },
  build: { target: "es2022", chunkSizeWarningLimit: 4000 },
});
