import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The Studio serves "/" (owner, 2026-12-21). The classic page was taken off the site on 2026-12-22.
export default defineConfig({
  root: "app",
  base: "/",
  plugins: [react()],
  build: { outDir: "../dist", emptyOutDir: true },
});
