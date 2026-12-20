export function readCatalog(htmlPath: string): { effects: { id: string; name: string; what: string }[]; visuals: { id: string; name: string; what: string }[]; base: { id: string; name: string; what: string }[] };
export function labCatalogPlugin(htmlPath: string): import("vite").Plugin;
