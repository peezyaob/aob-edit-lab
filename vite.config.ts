import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { labCatalogPlugin } from "./scripts/lab-catalog.mjs";

const classicPage = "./index.html"; // relative to the repo root, where npm run build runs

// The Studio reached parity and serves "/" (owner, 2026-12-21). The classic page moved to /classic/.
export default defineConfig({
  root: "app",
  base: "/",
  plugins: [labCatalogPlugin(classicPage), react()],
  build: { outDir: "../dist", emptyOutDir: true },
});
