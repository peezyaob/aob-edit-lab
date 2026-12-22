// The classic "How it works, start to finish" (index.html #howto), copied word for word. Reads only.
const STEPS: [string, string, string][] = [
  ["Every evening, 6:47pm", "Don writes 5 scripts", "They land in the Scripts tab, with a note in your Inbox on this page. Each one is ready to film as it is, with three hooks and shot notes."],
  ["You, about 10 minutes", "Approve, edit or regenerate", "Scripts are ready without you. Tap Approve, Edit, Regenerate or Skip, then pick one hook or tap Film all 3. Adding your own details is optional."],
  ["You, film day", "Film with the teleprompter", "Scripts tab, To film. Scripts are grouped by spot so you film back to back. Want a saved style? Film the extra shots listed under Style profile."],
  ["You, 1 minute per video", "Add the video and drop the clip", "Videos tab, Add a video. Match the script, then tap Upload this clip. It copies the code and opens your Drop Box. The card shows when the Editor has the clip."],
  ["Editor, 10:17am and 5:17pm", "A draft, then three versions", "First run: the Editor studies your footage and script, sends one quick draft and its top three style picks. After you tap Looks good, the next run makes Original, Yellow and Red. Each has its own hook, edit, cover and caption, plus three Story frames. Every one goes through the safety check first."],
  ["You, 2 minutes", "Watch, swap, choose", "On the draft, swap the style, color or hook effect and tap Redo, or tap Looks good. Then approve the recommended version, or tap Explore other styles to see the other two. Change a cover in Cover studio, or pin a note at the exact second and tap Send notes to the editor for a re-cut."],
  ["You, one tap", "Post this one", "Your pick goes out at the next slot, 11:30am or 6:30pm, as a Trial Reel on Instagram. Nothing posts before this tap."],
  ["Automatic, next 30 days", "Instagram decides what reaches your feed", "A Trial Reel that does well is shared with your followers on its own. The other two versions follow about 15 days apart, also as Trial Reels. Post the Story frames yourself."],
  ["Wednesdays, 1:13pm", "Stan turns filmed Reels into carousels", "Three versions each in the Carousels tab, plus a short Reel made from the slides. Tap Post this one on your favorite and Approve on the Reel."],
  ["48 hours after a post", "The numbers come back", "The card shows views, saves and shares. If one part dragged, the Editor offers a tighter cut. It only goes out if you approve it."],
  ["Mondays, 11:43am", "Joan's weekly report", "Plan tab: what worked, new sign-ups, and what to film next. Then the loop starts again."],
];

export function HowItWorks() {
  return <details className="opt howto">
    <summary>How it works, start to finish</summary>
    <p className="meta">Eleven steps, from script to weekly report. All times are Pacific.</p>
    <ol className="tl">{STEPS.map(([when, what, how]) => <li key={what}><span className="tl-when">{when}</span><b>{what}</b><span>{how}</span></li>)}</ol>
  </details>;
}
