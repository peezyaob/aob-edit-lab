import { useEffect, useRef, useState } from "react";
import { Icon } from "./parts";

// Talking instead of typing. The phone or browser turns the voice into words for free; no sound is saved or uploaded by the Lab.
type Heard = { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> };
type Ear = { lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void; abort(): void; onresult: ((e: Heard) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null };
const Ears = () => { const w = window as unknown as Record<string, new () => Ear>; return w.SpeechRecognition || w.webkitSpeechRecognition; };
const KEYBOARD = "This browser can't listen. Tap the box and use the microphone on your keyboard.";
const WHY: Record<string, string> = { "not-allowed": "The microphone is off for this site. Turn it on in your browser settings, or use the one on your keyboard.", "service-not-allowed": KEYBOARD, "audio-capture": "No microphone was found on this device.", network: "Listening needs a connection. Your words so far are still here." };

/** `set` gets everything said so far, after what was already in the box. */
export function useEar(value: string, set: (s: string) => void, tell: (s: string) => void) {
  const [on, setOn] = useState(false), ear = useRef<Ear | null>(null), want = useRef(false), put = useRef(set); put.current = set;
  useEffect(() => () => { want.current = false; if (ear.current) { ear.current.onresult = null; ear.current.abort(); } }, []);
  function listen(before: string) {
    const Make = Ears(); if (!Make) { setOn(false); return tell(KEYBOARD); }
    const e = new Make(), started = Date.now(); let all = before; ear.current = e; e.lang = "en-US"; e.continuous = true; e.interimResults = true;
    e.onresult = r => { let said = ""; for (let i = 0; i < r.results.length; i++) said = [said, r.results[i][0].transcript.trim()].filter(Boolean).join(" "); all = [before.trim(), said].filter(Boolean).join(" "); put.current(all); };
    e.onerror = x => { if (x.error === "no-speech" || x.error === "aborted") return; want.current = false; tell(WHY[x.error] || "The microphone stopped. Your words so far are still here."); };
    // Phones stop listening after a pause, so it picks up again until he taps stop. One that ends at once is not working.
    e.onend = () => { if (ear.current !== e) return; if (want.current && Date.now() - started > 700) return listen(all); if (want.current) tell(KEYBOARD); want.current = false; ear.current = null; setOn(false); };
    try { e.start(); } catch { want.current = false; ear.current = null; setOn(false); tell(KEYBOARD); }
  }
  return { on, start() { want.current = true; setOn(true); listen(value); }, stop() { want.current = false; ear.current?.stop(); } };
}
/** A microphone beside a box: tap, talk, tap again. */
export function Mic({ value, set, tell, name = "Say it" }: { value: string; set: (s: string) => void; tell: (s: string) => void; name?: string }) {
  const ear = useEar(value, set, tell);
  return <button type="button" className="mic" aria-pressed={ear.on} aria-label={ear.on ? "Stop listening" : name} onClick={() => ear.on ? ear.stop() : ear.start()}><Icon name={ear.on ? "stop" : "mic"} /></button>;
}
