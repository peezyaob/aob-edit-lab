import { useEffect, useState, type FormEvent } from "react";
import { addDoc, changeDoc, deleteDoc, loadCollection, restoreDoc, type Doc } from "../lib/studioDocs";
import { near } from "../room/dates";
import type { Lab } from "../room/Room";
import { cleanDeal, inOrder, money, STAGES, type Deal } from "./deals";
import { whole } from "./hookKinds";

const HOME = "room_deals", usd = (n: number) => "$" + n.toLocaleString("en-US");
/** Brand deals, from first talk to paid. Closed until he wants it. */
export function Deals({ lab }: { lab: Lab }) {
  const [all, setAll] = useState<Deal[] | null>(null), [bad, setBad] = useState(false), [brand, setBrand] = useState(""), [pay, setPay] = useState(""), [due, setDue] = useState(""), [busy, setBusy] = useState(false), [wrong, setWrong] = useState("");
  const load = () => { setBad(false); return loadCollection(HOME).then(l => setAll(inOrder(l.map(d => cleanDeal(d)).filter((x): x is Deal => !!x))), () => setBad(true)); }, fail = (what: string) => () => lab.tell(`That didn't ${what}. Try again.`);
  useEffect(() => { void load(); }, []);
  async function add(e: FormEvent) {
    e.preventDefault(); if (busy || !brand.trim()) return; const n = whole(pay.replace("$", "")); if (pay.trim() && n === null) return setWrong(`“${pay}” isn't an amount the Lab can read. Try 500.`); setWrong(""); setBusy(true);
    try { const at = new Date().toISOString(); await addDoc(HOME, { brand: brand.trim().slice(0, 80), stage: "talking", pay: n, due, note: "", createdAt: at, updatedAt: at }); setBrand(""); setPay(""); setDue(""); await load(); } catch { fail("save")(); } setBusy(false);
  }
  const change = (d: Deal, p: Partial<Deal>) => void changeDoc(HOME, d.id, now => { if (!now) throw new Error("gone"); return { ...p, updatedAt: new Date().toISOString() }; }).then(load, fail("save"));
  const drop = (d: Deal) => void deleteDoc(HOME, d as unknown as Doc).then(data => { void load(); lab.tell(`Deleted ${d.brand}.`, () => void restoreDoc(HOME, d.id, data).then(load, fail("come back"))); }, fail("delete"));
  const m = money(all || []);
  return <section className="vh-card dl"><h2>Brand deals</h2>
    {bad ? <div role="alert"><p>Your deals didn't load.</p><button className="btn ghost" onClick={() => void load()}>Try again</button></div> : !all ? <p role="status">Loading</p> : <>
      {all.length ? <p className="dl-sum"><b>{usd(m.owed)}</b> to come, <b>{usd(m.paid)}</b> paid</p> : <p>Keep track of a brand from the first message to the payment.</p>}
      <ul>{all.map(d => <li key={d.id}><div><b>{d.brand}</b><small>{[d.pay !== null ? usd(d.pay) : "No amount yet", d.due ? "due " + near(d.due, lab.today) : ""].filter(Boolean).join(", ")}</small></div>
        <select aria-label={"Where it stands: " + d.brand} value={d.stage} onChange={e => change(d, { stage: e.target.value as Deal["stage"] })}>{STAGES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        <details><summary>Notes</summary><textarea aria-label={"Notes: " + d.brand} rows={2} maxLength={600} defaultValue={d.note} placeholder="What you owe them, who you talk to" onBlur={e => { const note = e.target.value.trim(); if (note !== d.note) change(d, { note }); }} /><button className="btn ghost" onClick={() => drop(d)}>Delete</button></details></li>)}</ul>
      <form onSubmit={e => void add(e)}><input aria-label="Brand" placeholder="Brand" maxLength={80} value={brand} onChange={e => setBrand(e.target.value)} />{brand.trim() ? <><input aria-label="Pay in dollars" inputMode="decimal" placeholder="Pay, if you know it" value={pay} onChange={e => setPay(e.target.value)} /><label>Due<input type="date" value={due} onChange={e => setDue(e.target.value)} /></label></> : null}<button className="btn" disabled={busy || !brand.trim()}>Add</button>{wrong ? <p role="alert">{wrong}</p> : null}</form></>}</section>;
}
