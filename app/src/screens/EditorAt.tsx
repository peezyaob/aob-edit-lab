import type { ComponentProps } from "react";
import type { EditorStart } from "../lib/editorStart";
import { Editor as Timeline } from "./Editor";

/** The timeline editor with a place to start. The one place that hands `at`, `range`, `clip` and `original` over. */
export function Editor({ start, ...p }: ComponentProps<typeof Timeline> & { start?: EditorStart }) {
  const all = { ...p, ...start };
  return <Timeline {...all} />;
}
