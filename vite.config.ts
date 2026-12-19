import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The new Lab is built into /next/ while the classic page keeps serving "/".
// When the new app reaches parity, base becomes "/" and the classic page moves to /classic/.
export default defineConfig({
  root: "app",
  base: "/next/",
  plugins: [react()],
  build: { outDir: "../dist/next", emptyOutDir: true },
});
