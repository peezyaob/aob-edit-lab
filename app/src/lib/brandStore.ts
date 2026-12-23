import { mergeBrand, readBrands, savedIds, withBrandBack, withoutBrand, type Brand, type Patch, type Taken } from "./brands";
import { loadDoc, updateOrSet } from "./studioDocs";

// Reads and saves profile/brands. Every save reads the document again first, changes one brand and keeps
// the rest, through the same helper House style uses (it also clears the shared cache). No other document
// is touched.
const doc = () => loadDoc("profile", "brands");
/** Ids that have a row in the Lab. The two built-in brands show their starting words before that, and the AI team can't read those. */
export const brandRows = async (): Promise<string[]> => savedIds(await doc());
export const loadBrands = async (): Promise<Brand[]> => readBrands(await doc());
async function put(list: unknown[]) { await updateOrSet("profile", "brands", { list, updatedAt: new Date().toISOString() }); return readBrands({ list }); }
// One at a time: a second save that read the list before the first one landed would undo it.
let line: Promise<unknown> = Promise.resolve();
const inTurn = <T,>(f: () => Promise<T>): Promise<T> => { const p = line.then(f); line = p.catch(() => {}); return p; };
export const saveBrand = (now: Brand, patch: Patch) => inTurn(async () => put(mergeBrand(await doc(), now, patch, new Date().toISOString())));
export const removeBrand = (id: string) => inTurn(async () => { const { list, taken } = withoutBrand(await doc(), id); return { list: await put(list), taken }; });
export const restoreBrand = (t: Taken) => inTurn(async () => put(withBrandBack(await doc(), t)));

// The brand in use and the logos belong to this device.
const ACTIVE = "studio.brand.active", LOGOS = "studio.brand.logos";
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
export const activeBrand = () => get(ACTIVE) || "aob";
export const setActiveBrand = (id: string) => { try { localStorage.setItem(ACTIVE, id); return true; } catch { return false; } };
export const logos = (): Record<string, string> => { try { const x = JSON.parse(get(LOGOS) || "{}"); return x && typeof x === "object" ? x : {}; } catch { return {}; } };
export function setLogo(brand: string, asset: string | null) {
  const all = logos(); if (asset) all[brand] = asset; else delete all[brand];
  try { localStorage.setItem(LOGOS, JSON.stringify(all)); } catch { throw new Error("This browser has no room to remember the logo."); }
}
