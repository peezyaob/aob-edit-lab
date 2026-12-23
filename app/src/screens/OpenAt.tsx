import { useLayoutEffect, useRef, type ComponentProps } from "react";
import { KINDS, type Kind } from "../lib/design";
import { savedDesigns } from "../lib/designStore";
import { Design } from "./Design";

// Opens Design Studio on one saved design or one kind. Design takes no starting place yet, so this presses the same
// button Peezy would, before anything is painted.
export type DesignStart = { open: string } | { kind: Kind };
export function DesignAt({ start, ...more }: ComponentProps<typeof Design> & { start?: DesignStart }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!start || !box.current) return;
    const [where, n] = "open" in start ? [".ds-list .ds-thumb", savedDesigns().list.findIndex(d => d.id === start.open)] : [".ds-kinds button", KINDS.findIndex(k => k.id === start.kind)];
    if (n >= 0) box.current.querySelectorAll<HTMLButtonElement>(where)[n]?.click();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={box}><Design {...more} /></div>;
}
