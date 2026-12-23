import { useEffect, type ComponentProps } from "react";
import { Scripts } from "./Scripts";

// Scripts, able to open one on its Scenes. An opened script always starts on Words, so this presses its Scenes tab
// once the script is there. No wrapper element: the page hides Ideas by its place next to Scripts. `scenes` is the request number (Scripts' own `focus.n`) that wants it, or 0.
let done: unknown = null; // the request already answered, so coming back to Scripts later does not jump again
export function ScriptsAt({ scenes, ...more }: ComponentProps<typeof Scripts> & { scenes: number }) {
  const id = more.focus?.id, asked = more.focus;
  useEffect(() => {
    const el = document.querySelector(".screen"); if (!el || !scenes || asked === done || !id) return;
    const go = () => { const tab = [...document.getElementById("script-card-" + id)?.querySelectorAll<HTMLButtonElement>(".ss-tabs button") || []].find(b => b.textContent === "Scenes"); if (!tab) return false; done = asked; tab.click(); return true; };
    if (go()) return;
    const watch = new MutationObserver(() => { if (go()) watch.disconnect(); }); watch.observe(el, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [scenes, id]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Scripts {...more} />;
}
