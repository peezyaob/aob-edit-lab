export const looks = ["Slow push-in", "Smooth pullback", "Side tracking", "Warm rim light", "Ruby stage lighting", "Soft daylight"];
export const limit = 600;
const locked = ". Edit the supplied footage only. Keep the original performer visible throughout. Preserve face, skin tone, tattoos, build, wardrobe, movements, lip sync, timing and original audio. No new people, face swaps, duplicates, stock shots, text or cutaways. If the performer is absent or unclear, skip generation.";
const separator = "\n\nRequired source rules: ";
export function performerPrompt(name: string) {
  return looks.includes(name) ? name + locked : "";
}
export function customPrompt(input: string) {
  const text = input.trim();
  if (text.length < 3 || text.length > limit || text.includes(separator) || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(text)) return "";
  return performerPrompt(text) || text + separator + locked.slice(2);
}
export function direction(value: unknown) {
  if (typeof value !== "string") return "";
  const preset = looks.find(name => performerPrompt(name) === value);
  if (preset) return preset;
  const text = value.split(separator)[0];
  return text && customPrompt(text) === value ? text : "";
}
export function validPrompt(value: unknown) {
  return !!direction(value);
}
export function revision(input: string) {
  const ask = customPrompt(input);
  if (!ask) throw new Error("Enter a valid direction.");
  return { ask, title: input.trim().slice(0,80), status: "suggested", credits: null, model: null,
    quoteAt: null, approvedCredits: null, approvedAt: null, note: "Prompt revised. New price required." };
}
