// Only these instructions can be sent to the performer workflow.
export const looks = ["Slow push-in", "Smooth pullback", "Side tracking", "Warm rim light", "Ruby stage lighting", "Soft daylight"];
export function performerPrompt(name: string) {
  if (!looks.includes(name)) return "";
  return name + ". Edit the supplied footage only. Keep the original performer visible throughout. Preserve face, skin tone, tattoos, build, wardrobe, movements, lip sync, timing and original audio. No new people, face swaps, duplicates, stock shots, text or cutaways. If the performer is absent or unclear, skip generation.";
}
export function validPrompt(value: unknown) {
  return looks.some(name => performerPrompt(name) === value);
}
