import { mergeBrand, readBrands, withoutBrand, type Brand, type Patch } from "./brands";
import { loadDoc, updateOrSet } from "./studioDocs";

// Reads and saves profile/brands. Every save reads the document again first, changes one brand and keeps
// the rest, through the same helper House style uses (it also clears the shared cache). No other document
// is touched.
const doc = () => loadDoc("profile", "brands");
export const loadBrands = async (): Promise<Brand[]> => readBrands(await doc());
async function put(list: unknown[]) { await updateOrSet("profile", "brands", { list, updatedAt: new Date().toISOString() }); return readBrands({ list }); }
export const saveBrand = async (now: Brand, patch: Patch) => put(mergeBrand(await doc(), now, patch, new Date().toISOString()));
export const removeBrand = async (id: string) => put(withoutBrand(await doc(), id));

// The brand in use and the logos belong to this phone.
const ACTIVE = "studio.brand.active", LOGOS = "studio.brand.logos";
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
export const activeBrand = () => get(ACTIVE) || "aob";
export const setActiveBrand = (id: string) => { try { localStorage.setItem(ACTIVE, id); return true; } catch { return false; } };
export const logos = (): Record<string, string> => { try { const x = JSON.parse(get(LOGOS) || "{}"); return x && typeof x === "object" ? x : {}; } catch { return {}; } };
export function setLogo(brand: string, asset: string | null) {
  const all = logos(); if (asset) all[brand] = asset; else delete all[brand];
  try { localStorage.setItem(LOGOS, JSON.stringify(all)); } catch { throw new Error("This browser has no room to remember the logo."); }
}
