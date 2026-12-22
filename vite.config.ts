import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The Studio reached parity and serves "/" (owner, 2026-12-21). The classic page moved to /classic/.
export default defineConfig({
  root: "app",
  base: "/",
  plugins: [react()],
  build: { outDir: "../dist", emptyOutDir: true },
});
