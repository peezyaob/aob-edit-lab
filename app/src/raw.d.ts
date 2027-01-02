// Text files imported as strings (Vite ?raw), e.g. the content playbook.
declare module "*.html?raw" {
  const text: string;
  export default text;
}
declare module "*.svg" { const url: string; export default url; }
/** Vite: every matching file, as the address it gets in the build. */
interface ImportMeta { glob(path: string, o: { eager: true; query: string; import: "default" }): Record<string, unknown> }
