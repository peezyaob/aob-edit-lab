import { useState, type FormEvent } from "react";
import { sb } from "../lib/supabase";
import { Mark } from "./Brand";

export function SignIn({ ended = false }: { ended?: boolean }) {
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [say, setSay] = useState(ended ? "You were signed out. Sign in again to open your Lab." : "Sign in to open your Lab.");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!pw) return setSay("Type your password, or use the sign-in link.");
    setSay("Signing in…");
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password: pw });
    if (error) setSay("That did not work: " + error.message);
  }
  async function link() {
    if (!email.trim()) return setSay("Type your email first.");
    const { error } = await sb.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: false, emailRedirectTo: location.href } });
    setSay(error ? "That did not send: " + error.message : "Check your email and open the link on this device.");
  }
  return (
    <main className="shell gate">
      <Mark size={56} /><h1>AOB Edit Lab</h1>
      <p className="meta" role="status">{say}</p>
      <form onSubmit={submit} className="stack">
        <label>Email<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label>Password<input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        <button className="btn" type="submit">Sign in</button>
        <button className="btn ghost" type="button" onClick={link}>Email me a sign-in link</button>
      </form>
    </main>
  );
}
