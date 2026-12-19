import registry from "../../../docs/director-4/tool-registry.json";

// One place that says which editing tools really work. Anything not "working"
// or "approximate" must never be shown as ready (master prompt §04, §11).
export type ToolStatus = "working" | "approximate" | "catalog-only" | "unavailable";
export type Tool = { id: string; name: string; category: string; status: ToolStatus; notes?: string; description?: string };

export const tools = registry.tools as Tool[];
const byId = new Map(tools.map((t) => [t.id, t]));

export function tool(kind: "hookfx" | "visual" | "family" | "color", id?: string): Tool | undefined {
  return id ? byId.get(`${kind}.${id}`) : undefined;
}
export const isReady = (t?: Tool) => !!t && (t.status === "working" || t.status === "approximate");
export const counts = registry.counts as Record<ToolStatus, number>;
