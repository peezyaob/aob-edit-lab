import { share, type Step } from "./ads.ts";
/** Each step of the funnel is drawn narrower than the one above. The shape shows the order, the words carry the numbers. */
export const funnelWidth = (i: number, of: number) => `${Math.round(100 - i * (46 / Math.max(1, of - 1)))}%`;
export const callOut = (s: Step, before: Step) => `${share(s.of)} of the ones who ${{ "Saw it": "saw it", Tapped: "tapped", "Became a lead": "became a lead" }[before.name] || "got here"}`;
