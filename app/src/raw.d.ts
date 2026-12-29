// Text files imported as strings (Vite ?raw), e.g. the content playbook.
declare module "*.html?raw" {
  const text: string;
  export default text;
}
declare module "*.svg" { const url: string; export default url; }
