// Shared list cache. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { cached, forget } from "../../app/src/lib/cache.ts";

test("callers within 15 s share one load; after that or after forget, it loads again", async () => {
  forget(); let n = 0; const load = async () => ++n;
  assert.equal(await cached("k", load, 1000), 1);
  assert.equal(await cached("k", load, 5000), 1);
  assert.equal(await cached("k", load, 17000), 2);
  forget("k");
  assert.equal(await cached("k", load, 17001), 3);
});

test("a failed load is not kept", async () => {
  forget(); let n = 0;
  await assert.rejects(cached("e", async () => { n++; throw new Error("x"); }, 1));
  await new Promise(r => setTimeout(r, 0));
  assert.equal(await cached("e", async () => ++n, 2), 2);
});
