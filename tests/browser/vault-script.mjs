// Creator Vault Script Director view: only made-up data and mocked storage.
import { b, failed, ok, open, out, ago } from "./lab.mjs";

const lines = [
  { part: "object", text: "Sample: I found a different way.", point: "Sample opening" },
  { part: "problem", text: "Sample: The old method was difficult.", point: "Sample problem" },
  { part: "turn", text: "Sample: I tried one small change.", point: "Sample turn" },
  { part: "camera", text: "Sample: This is what helped me.", point: "Sample point", added: ["Sample: This is what helped me."] },
  { part: "ask", text: "Sample: Tell me your first step.", point: "Sample ask" },
];
const shots = [
  { text: "Sample medium shot", line: "I found a different way", on: "camera", how: "Speak slowly", screen: "Sample opening title", spot: "Window", shoot: "Eye level" },
  { text: "Sample cutaway", line: "The old method was difficult", on: "broll", how: "Keep talking", screen: "", spot: "Desk" },
  { text: "Sample unmatched camera plan", line: "A different earlier script", on: "camera", how: "", screen: "", spot: "" },
];
const doc = (plan = shots) => ({ collection: "room_posts", id: "sample-script", data: { title: "Sample script", mode: "cinematic", stage: "script", postDate: "", asks: [], createdAt: ago(2), updatedAt: ago(1), work: { cinematic: { at: "script", lines, shots: plan, made: { script: [{ name: lines[0].text, note: "", colors: [] }, { name: "Sample alternate opening", note: "", colors: [] }] }, picks: { script: 0 } } } } });

for (const [w, h] of [[320,640],[390,844],[1440,900]]) {
  const { p,c,calls,writes } = await open(w,h,{hash:"#edit/sample-script",docs:[doc()]});
  await p.waitForSelector(".sd-board");
  const beat = p.locator('.sd-beat[data-part="object"]');
  ok(w+" keeps chosen opening without another editable field", await beat.locator(".sd-opening").textContent() === lines[0].text && await beat.locator("textarea").count() === 0);
  ok(w+" shows matched delivery/camera/overlays", (await beat.textContent()).includes("Speak slowly") && (await beat.textContent()).includes("Eye level") && (await beat.textContent()).includes("Sample opening title"));
  ok(w+" leaves other words editable", await p.getByRole("textbox",{name:"Problem",exact:true}).inputValue() === lines[1].text);
  ok(w+" marks added words", (await p.locator('.sd-beat[data-part="camera"] .r-new').textContent()).includes("New, not your words"));
  ok(w+" shows missing directions honestly", (await p.locator('.sd-beat[data-part="turn"] .sd-unplanned').textContent()).includes("No saved shot is linked"));
  const other=p.locator(".sd-unlinked");
  await other.locator("summary").click();
  ok(w+" keeps unmatched shots available in their own area", (await other.textContent()).includes("Sample unmatched camera plan"));
  ok(w+" fits screen width", await p.evaluate(()=>document.documentElement.scrollWidth<=screen.width));
  ok(w+" opening script view does not save or request AI", !writes.length && !calls.length);
  if(out&&w!==320)await p.screenshot({path:out+"/vault-script-"+w+".png",fullPage:true});
  await c.close();
}
const { p,c,calls }=await open(390,844,{hash:"#edit/sample-script",docs:[doc([])]});
await p.waitForSelector(".sd-board");
ok("script before shot planning shows no fabricated camera plan", await p.locator(".sd-board .sd-pending").isVisible() && await p.locator(".sd-shot").count()===0 && !calls.length);
if(out)await p.screenshot({path:out+"/vault-script-unplanned.png",fullPage:true});
await c.close();await b.close();process.exit(failed()?1:0);
