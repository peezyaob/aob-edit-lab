// "How it works, start to finish". It began as the classic page's text (index.html #howto) and names today's places. Reads only.
const STEPS: [string, string, string][] = [
  ["Every evening, 6:47pm", "Don writes 5 scripts", "They land in Projects, Scripts, and a note waits in Intelligence, Decisions. Each one comes with hooks and shot notes."],
  ["You, about 10 minutes", "Approve or edit", "Open a script, then tap Approve, Edit or Skip. Pick one hook, or film all of them. Adding your own details is optional."],
  ["You, film day", "Film with the teleprompter", "Projects, Scripts, To film. Scripts are grouped by spot so you film back to back."],
  ["You, 1 minute per video", "Upload the footage", "Tap the plus button, then Upload and auto edit. Pick up to 10 clips and the script they belong to. If the project is already there, open it and tap Upload footage."],
  ["AI Director, on its own", "Three versions", "It looks at your footage and script, plans three different cuts, and each one renders on its own. Projects shows when they are ready to watch."],
  ["You, 2 minutes", "Watch, change, choose", "Open the video. Tap Request changes to have a version redone, or Edit timeline to edit it yourself. Tap Use this cut on the one you want, and the Editor finishes it."],
  ["You, one tap", "Post this one", "The project says Ready to post when the finished versions are in. Your pick goes out at the next slot, 11:30am or 6:30pm, as a Trial Reel on Instagram. Nothing posts before this tap."],
  ["Automatic, next 30 days", "Instagram decides what reaches your feed", "A Trial Reel that does well is shared with your followers on its own. The other two versions follow about 15 days apart, also as Trial Reels. Post the Story frames yourself."],
  ["Wednesdays, 1:13pm", "Stan turns filmed Reels into carousels", "Three versions each in Projects, Carousels, plus a short Reel made from the slides. Tap Post this one on your favorite and Approve on the Reel."],
  ["48 hours after a post", "The numbers come back", "Intelligence, Results shows views, saves and shares. If one part dragged, the Editor offers a tighter cut. It only goes out if you approve it."],
  ["Mondays, 11:43am", "Joan's weekly report", "Intelligence, Team: what worked, new sign-ups, and what to film next. Then the loop starts again."],
];

export function HowItWorks() {
  return <details className="opt howto">
    <summary>How it works, start to finish</summary>
    <p className="meta">Eleven steps, from script to weekly report. All times are Pacific.</p>
    <ol className="tl">{STEPS.map(([when, what, how]) => <li key={what}><span className="tl-when">{when}</span><b>{what}</b><span>{how}</span></li>)}</ol>
  </details>;
}
