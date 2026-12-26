import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_TOPIC, topicOf, topicsOf } from "../../app/src/lib/scriptTopics.ts";
test("topics count their scripts, biggest first, and scripts without one come last", () => {
  assert.equal(topicOf({ topic: "  Cars  and loans " }), "Cars and loans"); for (const topic of [undefined, null, 4, " "]) assert.equal(topicOf({ topic }), NO_TOPIC);
  assert.deepEqual(topicsOf([{}, {}, {}, { topic: "B" }, { topic: "A" }, { topic: "C" }, { topic: "C" }]), [{ name: "C", n: 2 }, { name: "A", n: 1 }, { name: "B", n: 1 }, { name: NO_TOPIC, n: 3 }]); assert.deepEqual(topicsOf([]), []);
});
