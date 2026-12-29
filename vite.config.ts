import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The Studio serves "/" (owner, 2026-12-21). The classic page was taken off the site on 2026-12-22.
const page = (path: string) => decodeURIComponent(new URL(path, import.meta.url).pathname);

export default defineConfig({
  root: "app",
  base: "/",
  plugins: [react()],
  // Two pages: the Lab at "/" and the new Lab being built beside it at "/new/" (owner, 2026-12-29).
  // React and the Supabase client change far less often than the app, so they get a file of their own that a phone
  // keeps after a publish instead of downloading it again.
  build: { outDir: "../dist", emptyOutDir: true, rollupOptions: { input: { main: page("./app/index.html"), new: page("./app/new/index.html") }, output: { manualChunks: { vendor: ["react", "react-dom", "@supabase/supabase-js"] } } } },
});
