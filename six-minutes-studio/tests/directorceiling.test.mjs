import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateAll, proposedCeiling, addSpend, raise } from "../js/director/ceiling.js";

const settings = { videoModel: "vm", imageModel: "im" };
const transcript = { sentences: [{ sentence: "05", start: 10, end: 13 }] };

test("ceiling is two Higgsfield takes per shot and one per clip", () => {
  assert.deepEqual(proposedCeiling({ shots: { A: 10, B: 20 }, clips: { C: 30 } }), { total: 90, unknown: 0 });
});

test("unknown estimates are counted, not guessed", () => {
  assert.deepEqual(proposedCeiling({ shots: { A: null }, clips: {} }), { total: 0, unknown: 1 });
});

test("library matches are left out; blender, animated and removed are not priced", async () => {
  const asset = (id, kind, o = {}) => ({ id, kind, line: "x", lineIndex: 0, desc: id, takes: [], ...o });
  const state = {
    assets: [asset("B1", "broll"), asset("B2", "broll"), asset("L1", "lineart"), asset("BL", "blender"), asset("AN", "animated"),
      asset("B3", "broll", { removedAt: 5 }), asset("TC", "presenter", { lineId: "05", line: "To camera." })],
    director: { library: { B2: { match: { id: "m", file: "f", description: "d" }, reason: "r" } } },
  };
  const asked = [];
  const est = async (tool, input) => { asked.push([tool, input]); return 7; };
  const r = await estimateAll(est, state, { settings, transcript });
  assert.deepEqual(Object.keys(r.shots).sort(), ["B1", "L1"]);
  assert.deepEqual(r.clips, { TC: 7 });
  assert.equal(asked.find(([t, i]) => i.params.model === "vm")[0], "estimate_video_cost");
  assert.equal(asked.find(([t, i]) => i.params.model === "im")[0], "estimate_image_cost");
  assert.equal(asked.find(([, i]) => i.params.model === "vm").at(1).params.mode, "pro");
  assert.equal(asked.find(([, i]) => i.params.duration).at(1).params.duration > 0, true);
});

test("a failed estimate is null", async () => {
  const state = { assets: [{ id: "B1", kind: "broll", line: "x", lineIndex: 0, desc: "d", takes: [] }] };
  const r = await estimateAll(async () => { throw new Error("no"); }, state, { settings, transcript });
  assert.deepEqual(r, { shots: { B1: null }, clips: {} });
});

test("addSpend adds and raise adds and clears the need", () => {
  const d = { ceiling: 100, spent: 10, raiseNeed: 40 };
  assert.deepEqual(addSpend(d, 5), { ceiling: 100, spent: 15, raiseNeed: 40 });
  assert.deepEqual(raise(d, 40), { ceiling: 140, spent: 10, raiseNeed: null });
  assert.equal(d.spent, 10);
});

test("raise and addSpend refuse bad numbers", () => {
  for (const by of [0, -5, NaN, Infinity, undefined]) assert.throws(() => raise({ ceiling: 1 }, by), /Raise by a positive number of credits\./);
  for (const c of [NaN, undefined, null, Infinity]) assert.throws(() => addSpend({ spent: 1 }, c));
});

test("a clip whose line is not in the transcript is priced null", async () => {
  const state = { assets: [{ id: "TC", kind: "presenter", lineId: "99", line: "Hi there.", takes: [] }] };
  const r = await estimateAll(async () => 7, state, { settings, transcript });
  assert.deepEqual(r.clips, { TC: null });
});
