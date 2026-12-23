import { useState } from "react";

// Words typed but not sent yet stay on this device, so leaving a screen doesn't lose them. Cleared when they are sent.
const at = (key: string) => "studio.words." + key;
export const keptWords = (key: string) => { try { return localStorage.getItem(at(key)) || ""; } catch { return ""; } };
export const keepWords = (key: string, words: string) => { try { if (words) localStorage.setItem(at(key), words); else localStorage.removeItem(at(key)); } catch { /* private mode or full */ } };
/** `first`: what the box holds when nothing was typed before. */
export function useWords(key: string, first = ""): [string, (words: string) => void] {
  const [words, set] = useState(() => keptWords(key) || first);
  return [words, w => { set(w); keepWords(key, w); }];
}
