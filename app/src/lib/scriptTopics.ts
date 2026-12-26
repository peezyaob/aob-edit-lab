// The topics on the Scripts list. `topic` is the field the script agent and the classic page already fill in.
type Has = { topic?: unknown };
export const NO_TOPIC = "No topic yet";
export const topicOf = (s: Has) => (typeof s.topic === "string" ? s.topic.replace(/\s+/g, " ").trim() : "") || NO_TOPIC;

/** Every topic with how many scripts it holds: the biggest first, scripts without one last. */
export function topicsOf(list: Has[]): { name: string; n: number }[] {
  const g = new Map<string, number>(); for (const s of list) { const t = topicOf(s); g.set(t, (g.get(t) || 0) + 1); }
  return [...g].map(([name, n]) => ({ name, n })).sort((a, b) => Number(a.name === NO_TOPIC) - Number(b.name === NO_TOPIC) || b.n - a.n || a.name.localeCompare(b.name));
}
