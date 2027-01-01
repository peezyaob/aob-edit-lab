// The owner's own steps, in order. Reads only.
const STEPS: [string, string][] = [
  ["Approve a script", "Create, Scripts. Tap Approve, Edit or Skip."],
  ["Film it", "Create, Scripts, To film, with the teleprompter."],
  ["Upload the clips", "Tap Create, New, then Upload my clips. Pick Cinematic, Yap or Music video."],
  ["Watch your video", "You get one finished video. Ask for a change, or tap Try another style if you want to see it another way."],
  ["Tap Post this one", "It goes out as a Trial Reel at the next slot, 11:30am or 6:30pm Pacific. Nothing posts before this tap."],
  ["Read the numbers", "Brain, Growth, 48 hours after a post."],
];

export function HowItWorks() {
  return <details className="opt howto">
    <summary>How it works</summary>
    <ol className="tl">{STEPS.map(([what, how]) => <li key={what}><b>{what}</b><span>{how}</span></li>)}</ol>
  </details>;
}
