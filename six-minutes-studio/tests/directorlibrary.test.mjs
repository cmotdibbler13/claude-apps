import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeHost } from "./fake-host.mjs";
import { openFilm } from "../js/store.js";
import { candidates, matchLibrary } from "../js/director/library.js";
import { useLibraryClip } from "../js/redo.js";

const ROOT = "S:\\Youtube video ideas";
const DIR = ROOT + "\\Film A";
const asset = { id: "HF-01", kind: "broll", desc: "Harbour at dusk", line: "The fishing boats came home.", takes: [], chosen: 0 };
const entry = (o) => ({ id: "BR-001", description: "Fishing boats in a harbour", setting: "harbour", period: "1950s", tags: ["boats"], status: "approved", in_library: true, library_path: "B-roll library\\clips\\old\\BR-001.mp4", ...o });

test("candidates skip rejected and not-in-library clips", () => {
  const list = [entry({ id: "BR-001" }), entry({ id: "BR-002", status: "rejected" }), entry({ id: "BR-003", in_library: false }), entry({ id: "BR-004", description: "Desert road" , setting: "desert", tags: [] }), null];
  assert.deepEqual(candidates(list, asset).map((e) => e.id), ["BR-001"]);
});

test("candidates are ranked by shared words and capped", () => {
  const list = [entry({ id: "A", description: "harbour", tags: [], setting: "", period: "" }), entry({ id: "B", description: "fishing boats harbour dusk" }), entry({ id: "C", description: "harbour boats", tags: [], setting: "", period: "" })];
  assert.deepEqual(candidates(list, asset).map((e) => e.id), ["B", "C", "A"]);
  assert.equal(candidates(list, asset, 2).length, 2);
});

test("no candidates, no Claude call", async () => {
  const host = new FakeHost();
  let asked = 0;
  host.claudeScript(() => { asked++; });
  const r = await matchLibrary(host, { asset, entries: [entry({ status: "rejected" })], root: ROOT });
  assert.equal(asked, 0);
  assert.deepEqual(r, { match: null, reason: "Nothing in the library like this." });
});

test("a pick returns the library file under the root", async () => {
  const host = new FakeHost();
  host.claudeScript(() => ({ id: "BR-001", reason: "Same harbour." }));
  const r = await matchLibrary(host, { asset, entries: [entry()], root: ROOT });
  assert.deepEqual(r, { match: { id: "BR-001", file: ROOT + "\\B-roll library\\clips\\old\\BR-001.mp4", description: "Fishing boats in a harbour" }, reason: "Same harbour." });
});

test("null from Claude is no match", async () => {
  const host = new FakeHost();
  host.claudeScript(() => ({ id: null, reason: "Wrong coast." }));
  assert.deepEqual(await matchLibrary(host, { asset, entries: [entry()], root: ROOT }), { match: null, reason: "Wrong coast." });
});

test("match must be a candidate id", async () => {
  const host = new FakeHost();
  host.claudeScript(() => ({ id: "BR-999", reason: "x" }));
  await assert.rejects(matchLibrary(host, { asset, entries: [entry()], root: ROOT }), (e) => e.name === "ClaudeError" && e.code === "invalid");
});

async function film(takes = []) {
  const host = new FakeHost();
  await host.fs.mkdir(DIR);
  const store = await openFilm(host, DIR);
  await store.update((d) => { d.assets = [{ ...asset, tool: "higgsfield", takes, chosen: takes.length, approved: true }]; });
  return { host, store, ctx: { host, store } };
}

test("library take is chosen and done, file unchanged on disk", async () => {
  const { host, store, ctx } = await film([{ n: 1, status: "done", file: "a.mp4" }]);
  const file = ROOT + "\\B-roll library\\clips\\old\\BR-001.mp4";
  await host.fs.mkdir(ROOT + "\\B-roll library\\clips\\old");
  await host.fs.write(file, "clip-bytes");
  const t = await useLibraryClip(ctx, "HF-01", { id: "BR-001", file, description: "d" });
  assert.deepEqual(t, { n: 2, tool: "library", file, libraryId: "BR-001", status: "done", at: t.at });
  const a = store.state.assets[0];
  assert.equal(a.chosen, 2);
  assert.equal(a.approved, false);
  assert.equal(a.takes[1].libraryId, "BR-001");
  assert.equal(await host.fs.read(file, "utf8"), "clip-bytes");
});

test("library take is refused while a take is in progress", async () => {
  const { ctx, store } = await film([{ n: 1, status: "running" }]);
  await assert.rejects(useLibraryClip(ctx, "HF-01", { id: "BR-001", file: "x" }), /already has a take in progress/);
  assert.equal(store.state.assets[0].takes.length, 1);
});
