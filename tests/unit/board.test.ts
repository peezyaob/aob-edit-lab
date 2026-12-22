// Pipeline board columns and stuck days. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { columnOf, stuckDays, COLUMNS } from "../../app/src/lib/board.ts";

test("every stage look lands in one column", () => {
  assert.deepEqual(["script", "film", "edit", "review", "stuck", "ready", "posted"].map(l => columnOf(l as never)),
    ["footage", "footage", "editing", "yours", "yours", "ready", "posted"]);
  assert.equal(COLUMNS.length, 5);
});

test("stuck after 3 days without a change, never for finished videos or unknown dates", () => {
  const now = Date.UTC(2026, 11, 22, 12);
  assert.equal(stuckDays("edit", "2026-12-18T12:00:00Z", now), 4);
  assert.equal(stuckDays("edit", "2026-12-20T12:00:00Z", now), 0);
  assert.equal(stuckDays("posted", "2026-11-01T00:00:00Z", now), 0);
  assert.equal(stuckDays("ready", "2026-11-01T00:00:00Z", now), 0);
  assert.equal(stuckDays("review", undefined, now), 0);
  assert.equal(stuckDays("review", "not a date", now), 0);
});
