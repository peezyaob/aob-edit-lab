// One finished video per upload, other styles only when he asks (owner, 2027-01-01). Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { firstJobs, jobFor, mayMake, versionsNow } from "../../supabase/functions/aob-ai-director/one.ts";
const plan = { seen: "A desk.", recommended: 0, versions: ["Hype", "Clean", "Cinematic"].map(name => ({ name, recipe: { look: name } })) };

test("an upload queues the recommended style and nothing else", () => {
  const jobs = [0, 1, 2].map(i => jobFor("v1", plan, i));
  assert.deepEqual(firstJobs(jobs).map(j => [j.version_index, j.version_name, j.status]), [[0, "Hype", "queued"]]);
  assert.deepEqual(jobs[2].plan_snapshot, { name: "Cinematic", recipe: { look: "Cinematic" }, directorSeen: "A desk.", recommended: false });
  assert.equal(jobs[0].plan_snapshot.recommended, true);
});

test("a style is made once, and one that is there is never touched", () => {
  const jobs = [{ version_index: 0, status: "completed" }, { version_index: 1, status: "failed" }];
  assert.deepEqual(mayMake(plan, jobs, 2), { make: true });
  for (const status of ["queued", "rendering", "completed"]) assert.deepEqual(mayMake(plan, [{ version_index: 2, status }], 2), { make: false, there: true });
  assert.match(mayMake(plan, jobs, 1).why!, /didn't render/); assert.match(mayMake(null, [], 0).why!, /no Director plan/); assert.equal(mayMake(plan, [], 3).make, false);
});

test("the saved plan shows a made style as it renders, and the others as planned", () => {
  const snap = { name: "Hype", recipe: { look: "changed" } };
  assert.deepEqual(versionsNow(plan.versions, [{ version_index: 0, plan_snapshot: snap }, { version_index: 1, plan_snapshot: null }]), [snap, plan.versions[1], plan.versions[2]]);
});
