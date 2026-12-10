import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeHost } from "./fake-host.mjs";
import { makeJobs } from "../js/jobs.js";
import { openFilm } from "../js/store.js";
import { watchJobs } from "../js/redo.js";
import { makeFilmSession, readSavedJobs } from "../js/session.js";

const ROOT = "S:\\Youtube video ideas";
const A = ROOT + "\\Film A", B = ROOT + "\\Film B";

function setup() {
  const host = new FakeHost();
  const jobs = makeJobs(host, {});
  const opened = [], watching = new Set();
  const session = makeFilmSession({
    host, jobs,
    open: async (h, dir) => { await new Promise((r) => setTimeout(r, 5)); const s = await openFilm(h, dir); opened.push(s); return s; },
    watch: (ctx) => { const off = watchJobs(ctx); watching.add(ctx.store); return () => { off(); watching.delete(ctx.store); }; },
  });
  return { host, jobs, session, opened, watching };
}

test("opening the same film twice at once makes one store and one watcher", async () => {
  const { host, session, opened, watching } = setup();
  await host.fs.mkdir(A);
  const [s1, s2] = await Promise.all([session.open(A), session.open(A)]);
  assert.equal(s1, s2);
  assert.equal(opened.length, 1);
  assert.equal(watching.size, 1);
  assert.equal(await session.open(A), s1, "already open: same store");
  assert.equal(opened.length, 1);
});

test("opening A then B quickly watches only B", async () => {
  const { host, session, watching } = setup();
  await host.fs.mkdir(A); await host.fs.mkdir(B);
  const pa = session.open(A);
  const pb = session.open(B);
  const [sa, sb] = await Promise.all([pa, pb]);
  assert.equal(sa, null, "superseded open is discarded");
  assert.equal(sb.dir, B);
  assert.deepEqual([...watching].map((s) => s.dir), [B]);
  assert.equal(session.current.dir, B);
});

test("switching films unwatches the old one", async () => {
  const { host, session, watching } = setup();
  await host.fs.mkdir(A); await host.fs.mkdir(B);
  await session.open(A);
  await session.open(B);
  assert.deepEqual([...watching].map((s) => s.dir), [B]);
  session.close();
  assert.equal(watching.size, 0);
  assert.equal(session.current, null);
});

test("saved updates call onSaved", async () => {
  const host = new FakeHost();
  await host.fs.mkdir(A);
  let n = 0;
  const session = makeFilmSession({ host, jobs: makeJobs(host, {}), onSaved: () => { n++; } });
  const s = await session.open(A);
  await s.update((d) => { d.waiting = "x"; });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(n, 1);
});

const FILE = ROOT + "\\.studio-jobs.json";

test("saved jobs: missing file gives [] and moves nothing", async () => {
  const host = new FakeHost();
  await host.fs.mkdir(ROOT);
  assert.deepEqual(await readSavedJobs(host, FILE), []);
  assert.deepEqual([...host.files.keys()], []);
});

test("saved jobs: valid file is returned", async () => {
  const host = new FakeHost();
  await host.fs.mkdir(ROOT);
  await host.fs.write(FILE, JSON.stringify([{ id: "j1", jobRef: "abc" }]));
  assert.deepEqual(await readSavedJobs(host, FILE), [{ id: "j1", jobRef: "abc" }]);
  assert.ok(await host.fs.exists(FILE));
});

test("saved jobs: unreadable or bad file is renamed aside before starting empty", async () => {
  for (const bad of ["{not json", JSON.stringify({ not: "an array" })]) {
    const host = new FakeHost();
    await host.fs.mkdir(ROOT);
    await host.fs.write(FILE, bad);
    assert.deepEqual(await readSavedJobs(host, FILE), []);
    assert.equal(await host.fs.exists(FILE), false);
    assert.equal(await host.fs.read(`${ROOT}\\.studio-jobs.bad-${host.now()}.json`, "utf8"), bad);
  }
  const host = new FakeHost();
  await host.fs.mkdir(ROOT);
  await host.fs.write(FILE, "[]");
  host.fs.read = async () => { throw new Error("EIO: i/o error"); };
  assert.deepEqual(await readSavedJobs(host, FILE), []);
  assert.ok(await host.fs.exists(`${ROOT}\\.studio-jobs.bad-${host.now()}.json`));
});

test("going back to the open film while another opens keeps the open one watched", async () => {
  const { host, session, watching } = setup();
  await host.fs.mkdir(A); await host.fs.mkdir(B);
  const sa = await session.open(A);
  const pb = session.open(B);
  assert.equal(await session.open(A), sa);
  assert.equal(await pb, null);
  assert.deepEqual([...watching].map((s) => s.dir), [A]);
});

test("A then B then A during a redo keeps one store per film and the new take survives", async () => {
  const { startTake } = await import("../js/redo.js");
  const host = new FakeHost();
  await host.fs.mkdir(A); await host.fs.mkdir(B);
  let release; const gate = new Promise((r) => { release = r; });
  host.claudeScript(async () => { await gate; return { prompt: "new prompt" }; });
  const jobs = makeJobs(host, { runners: { higgsfield: { lane: "connector", start: () => new Promise(() => {}) } } });
  const session = makeFilmSession({ host, jobs });
  const sA = await session.open(A);
  await sA.update((d) => { d.assets = [{ id: "HF-01", kind: "broll", tool: "higgsfield", line: "l", lineIndex: 0, desc: "d", draftPrompt: "p", takes: [{ n: 1, prompt: "p", status: "done", file: "x.mp4", at: 0 }], chosen: 1, approved: false }]; });
  const p = startTake({ host, store: sA, jobs }, "HF-01", { note: "darker" });
  await session.open(B);
  const sA2 = await session.open(A.toUpperCase());
  assert.equal(sA2, sA, "reopening a film reuses its store");
  release();
  assert.equal((await p).n, 2);
  await new Promise((r) => setTimeout(r, 20));
  const disk = JSON.parse(await host.fs.read(A + "\\studio\\state.json", "utf8"));
  assert.deepEqual(disk.assets[0].takes.map((t) => t.n), [1, 2]);
  assert.deepEqual(sA2.state.assets[0].takes.map((t) => t.n), [1, 2]);
});

test("saved jobs: a moved-aside file is reported by its new name", async () => {
  const host = new FakeHost();
  await host.fs.mkdir(ROOT);
  await host.fs.write(FILE, "{not json");
  const moved = [];
  await readSavedJobs(host, FILE, { onMovedAside: (name) => moved.push(name) });
  assert.deepEqual(moved, [`.studio-jobs.bad-${host.now()}.json`]);
  const ok = [];
  await readSavedJobs(host, FILE, { onMovedAside: (name) => ok.push(name) });
  assert.deepEqual(ok, []);
});

test("the job watcher is told this computer's name: its own film's lost jobs are marked, the other's are not", async () => {
  for (const [runner, want] of [["LAPTOP", "interrupted"], ["DESKTOP", "running"]]) {
    const host = new FakeHost();
    await host.fs.mkdir(A);
    const first = await openFilm(host, A);
    await first.update((d) => {
      d.director = { on: true, paused: false, runner };
      d.assets = [{ id: "HF-01", kind: "broll", tool: "higgsfield", takes: [{ n: 1, status: "running", jobId: "gone", at: 1 }], chosen: 1, approved: false }];
    });
    const session = makeFilmSession({ host, jobs: makeJobs(host, {}), computer: "LAPTOP" });
    await session.open(A);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(JSON.parse(await host.fs.read(A + "\\studio\\state.json", "utf8")).assets[0].takes[0].status, want, runner);
    session.close();
  }
});

test("after this computer takes a film over, sync() looks at its jobs again: the other computer's busy takes are lost here", async () => {
  const host = new FakeHost();
  await host.fs.mkdir(A);
  const first = await openFilm(host, A);
  await first.update((d) => {
    d.director = { on: true, paused: false, runner: "DESKTOP" };
    d.assets = [{ id: "HF-01", kind: "broll", tool: "higgsfield", takes: [{ n: 1, status: "running", jobId: "desk-1", at: 1 }], chosen: 1, approved: false }];
  });
  const session = makeFilmSession({ host, jobs: makeJobs(host, {}), computer: "LAPTOP" });
  const store = await session.open(A);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(store.state.assets[0].takes[0].status, "running");
  await store.update((d) => { d.director.runner = "LAPTOP"; }); // the takeover
  session.sync();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(store.state.assets[0].takes[0].status, "interrupted");
  assert.equal(store.state.assets[0].takes[0].error, "Lost track of this job");
  session.close();
  session.sync(); // nothing open: nothing to do
});
