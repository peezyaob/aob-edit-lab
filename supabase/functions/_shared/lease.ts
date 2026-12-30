// The one-job pass aob-director-render gives the render worker with each video. Read here only; that function issues it.
const from64 = (v: string) => { const s = v.replace(/-/g, "+").replace(/_/g, "/"); return Uint8Array.from(atob(s + "=".repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0)); };
export async function validLease(token: string, jobId: string, service: string): Promise<boolean> {
  try {
    const [body, sign] = token.split("."); if (!body || !sign) return false;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(service), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    if (!await crypto.subtle.verify("HMAC", key, from64(sign), new TextEncoder().encode(body))) return false;
    const p = JSON.parse(new TextDecoder().decode(from64(body)));
    return p.aud === "aob-director-render" && p.repo === "peezyaob/aob-edit-lab" && p.jobId === jobId && Number(p.exp) > Date.now() / 1000;
  } catch { return false; }
}
