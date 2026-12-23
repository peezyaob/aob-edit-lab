// Finds where a take's own sound sits in the song, by comparing the two recordings. It says how sure it is,
// and "not sure" is an answer: a quiet take, or a loop that sounds the same every bar, can't be placed.
export const RATE = 4000, TOO_BIG = 200e6;
function fft(re: Float64Array, im: Float64Array, back = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2); for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = (back ? 1 : -1) * Math.sin((2 * Math.PI * i) / n); }
  for (let len = 2; len <= n; len <<= 1) for (let i = 0, half = len >> 1, step = n / len; i < n; i += len) for (let j = 0, k = 0; j < half; j++, k += step) {
    const a = i + j, b = a + half, x = re[b] * cos[k] - im[b] * sin[k], y = re[b] * sin[k] + im[b] * cos[k];
    re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
  }
}
export type Found = { at: number; sure: boolean; score: number }; // at: seconds into the song where the take starts
/** Both at RATE, one channel. `score` is how far the best match stands above the next one: 1 means a tie. */
export function findInSong(song: Float32Array, take: Float32Array): Found {
  const none = { at: 0, sure: false, score: 0 }; if (song.length < RATE || take.length < RATE) return none;
  let n = 1; while (n < song.length + take.length) n <<= 1;
  const ar = new Float64Array(n), ai = new Float64Array(n), br = new Float64Array(n), bi = new Float64Array(n); ar.set(song); br.set(take); fft(ar, ai); fft(br, bi);
  const lo = Math.floor((80 * n) / RATE), hi = Math.floor((1700 * n) / RATE);
  for (let i = 0; i < n; i++) {
    const f = Math.min(i, n - i); if (f < lo || f > hi) { ar[i] = ai[i] = 0; continue; }
    const x = ar[i] * br[i] + ai[i] * bi[i], y = ai[i] * br[i] - ar[i] * bi[i], m = Math.hypot(x, y); // every pitch counts the same, so a room's echo matters less
    ar[i] = m ? x / m : 0; ai[i] = m ? y / m : 0;
  }
  fft(ar, ai, true);
  let best = 0; for (let i = 1; i < n; i++) if (ar[i] > ar[best]) best = i;
  let next = 0, sum = 0; const near = RATE * 0.06;
  for (let i = 0; i < n; i++) { sum += ar[i] * ar[i]; const gap = Math.abs(i - best); if (Math.min(gap, n - gap) > near && ar[i] > next) next = ar[i]; }
  const score = next > 0 ? ar[best] / next : 0, lag = best > song.length ? best - n : best, over = Math.min(song.length, lag + take.length) - Math.max(0, lag);
  return { at: lag / RATE, score, sure: score >= 1.5 && ar[best] > 9 * Math.sqrt(sum / n) && over > RATE * 2 };
}
/** A file's sound, one channel at RATE. Browser only. */
export async function soundOf(blob: Blob): Promise<Float32Array> {
  if (blob.size > TOO_BIG) throw new Error("That clip is too big to listen to on a phone. Line it up by hand.");
  let b: AudioBuffer; try { b = await new OfflineAudioContext(1, 1, 24000).decodeAudioData(await blob.arrayBuffer()); } catch { throw new Error("That clip has no sound this browser can read. Line it up by hand."); }
  const step = b.sampleRate / RATE, out = new Float32Array(Math.floor(b.length / step)), ch = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));
  for (let i = 0; i < out.length; i++) { let s = 0, k = 0; for (let j = Math.floor(i * step); j < (i + 1) * step && j < b.length; j++) for (const c of ch) { s += c[j]; k++; } out[i] = k ? s / k : 0; }
  return out;
}
