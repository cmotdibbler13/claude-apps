import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeHost } from "./fake-host.mjs";
import { openFilm } from "../js/store.js";
import { startDirector } from "../js/director/plan.js";
import { makeDirector } from "../js/director/run.js";

const DIR = "S:\\Youtube video ideas\\Film A";
const ME = "DESKTOP";
const shot = (o = {}) => ({ id: "HF-01", kind: "broll", line: "The lighthouse stood alone on the rock.", lineIndex: 0, desc: "A lighthouse", tool: "comfyui", takes: [], chosen: 0, approved: false, ...o });
const view = (o = {}) => ({ hasLineScript: false, joinStale: false, comfy: { broll: false, t2i: false, i2v: false }, busyIds: new Set(), sfxCost: {}, ...o });

async function setup(director, fill = () => {}) {
  const host = new FakeHost();
  await host.fs.mkdir(DIR);
  const store = await openFilm(host, DIR);
  await store.update((d) => { if (director) d.director = director; fill(d); });
  return store;
}

// A director after Stop 1 with one b-roll shot that ComfyUI can't make: the next move is a paid Higgsfield take.
const afterStop1 = (o = {}) => ({ ...startDirector({}, { runner: ME, now: 1 }), done: { mix: 5, sheet: null, oncam: null, part2: null }, ceiling: 100, estimates: { shots: { "HF-01": 20 }, clips: {} }, library: { "HF-01": { match: null, reason: "none" } }, ...o });

function make(store, ops, o = {}) {
  const logged = [];
  const sleeps = [];
  const d = makeDirector({
    store, ops, gatherView: async () => view(o.view), computer: o.computer ?? ME, now: () => 777,
    log: (t) => logged.push(t), sleep: async (ms) => { sleeps.push(ms); },
  });
  return { d, logged, sleeps };
}

test("runs moves until a wait", async () => {
  const store = await setup(startDirector({}, { runner: ME, now: 1 }));
  const calls = [];
  const ops = {
    planShots: async (m) => { calls.push(m.op); await store.update((s) => { s.assets = [shot()]; }); },
    planMusic: async (m) => { calls.push(m.op); await store.update((s) => { s.audio = { score: { id: "SCORE", takes: [] }, sfx: [] }; }); },
    join: async (m) => { calls.push(m.op); },
  };
  const { d, sleeps } = make(store, ops);
  await d.kick();
  assert.deepEqual(calls, ["planShots", "planMusic"]); // then the join waits for a line script
  assert.ok(sleeps.every((ms) => ms === 500));
  await d.kick();
  assert.deepEqual(calls, ["planShots", "planMusic"]);
});

test("many quick kicks run one move at a time", async () => {
  const store = await setup(startDirector({}, { runner: ME, now: 1 }));
  let running = 0, most = 0;
  const calls = [];
  const slow = (fn) => async (m) => {
    running++; most = Math.max(most, running); calls.push(m.op);
    await new Promise((r) => setTimeout(r, 5));
    await fn();
    running--;
  };
  const ops = {
    planShots: slow(() => store.update((s) => { s.assets = [shot()]; })),
    planMusic: slow(() => store.update((s) => { s.audio = { score: { id: "SCORE", takes: [] }, sfx: [] }; })),
  };
  const { d } = make(store, ops);
  const runs = [d.kick(), d.kick(), d.kick()];
  await new Promise((r) => setTimeout(r, 2));
  runs.push(d.kick(), d.kick()); // while planShots runs: one more pass after it
  await Promise.all(runs);
  assert.equal(most, 1);
  assert.deepEqual(calls, ["planShots", "planMusic"]);
});

test("other computer never acts", async () => {
  const store = await setup(startDirector({}, { runner: "LAPTOP", now: 1 }));
  const calls = [];
  const { d } = make(store, { planShots: async () => { calls.push("planShots"); } });
  await d.kick();
  await d.carryOn();
  await d.kick();
  assert.deepEqual(calls, []);
});

test("an op that throws pauses with the message", async () => {
  const store = await setup(startDirector({}, { runner: ME, now: 1 }));
  let tries = 0;
  const { d, logged } = make(store, { planShots: async () => { tries++; throw new Error("The script could not be read."); } });
  await d.kick();
  assert.equal(tries, 1);
  const dir = store.state.director;
  assert.equal(dir.paused, true);
  assert.deepEqual(dir.error, { move: "planShots", text: "The script could not be read.", at: 777 });
  assert.equal(logged.length, 1);
  assert.match(logged[0], /The script could not be read\./);
  await d.kick();
  assert.equal(tries, 1); // never retried
  await d.carryOn();
  await d.kick();
  assert.equal(tries, 2);
});

test("paid spend is recorded before the op runs", async () => {
  const store = await setup(afterStop1(), (s) => { s.assets = [shot()]; });
  const seen = [];
  const { d } = make(store, { take: async (m) => { seen.push({ move: m, spent: store.state.director.spent }); throw new Error("Higgsfield said no."); } });
  await d.kick();
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].move, { op: "take", id: "HF-01", tool: "higgsfield", paid: true, cost: 20 });
  assert.equal(seen[0].spent, 20);
  assert.equal(store.state.director.spent, 20);
  assert.equal(store.state.director.error.move, "take");
});

test("a free move records no spend", async () => {
  const store = await setup(afterStop1(), (s) => { s.assets = [shot()]; });
  const calls = [];
  const { d } = make(store, { take: async (m) => { calls.push(m); await store.update((s) => { s.assets[0].takes.push({ n: 1, tool: "comfyui", status: "running" }); }); } }, { view: { comfy: { broll: true } } });
  await d.kick();
  assert.equal(calls[0].tool, "comfyui");
  assert.equal(store.state.director.spent, 0);
});

test("a stop move sets director.stop and calls nothing", async () => {
  const store = await setup(afterStop1({ ceiling: null }), (s) => { s.assets = [shot()]; });
  const calls = [];
  const { d } = make(store, { take: async () => { calls.push("take"); } });
  await d.kick();
  assert.deepEqual(calls, []);
  assert.equal(store.state.director.stop, "ceiling");
  assert.equal(store.state.director.raiseNeed, 20);
});

test("raise lifts the ceiling and carries on; a bad number throws and changes nothing", async () => {
  const store = await setup(afterStop1({ ceiling: 10, stop: "ceiling", raiseNeed: 10 }), (s) => { s.assets = [shot()]; });
  const calls = [];
  const { d } = make(store, { take: async (m) => { calls.push(m); await store.update((s) => { s.assets[0].takes.push({ n: 1, tool: "higgsfield", status: "running" }); }); } });
  const before = structuredClone(store.state.director);
  await assert.rejects(d.raise(-5), /positive number/);
  await assert.rejects(d.raise(NaN), /positive number/);
  assert.deepEqual(store.state.director, before);
  await d.raise(10);
  await d.kick();
  assert.equal(store.state.director.ceiling, 20);
  assert.equal(store.state.director.raiseNeed, null);
  assert.equal(store.state.director.stop, null);
  assert.equal(calls.length, 1);
  assert.equal(store.state.director.spent, 20);
});

test("approveStop marks the stop done and carries on", async () => {
  const store = await setup(afterStop1({ done: { mix: null, sheet: null, oncam: null, part2: null }, ceiling: null, stop: "mix", estimatesAt: 3 }), (s) => { s.assets = [shot()]; });
  const calls = [];
  const ops = {
    approveMixStop: async (opts) => { calls.push(["approveMixStop", opts]); await store.update((s) => { s.director.ceiling = opts.ceiling; }); },
    take: async (m) => { calls.push(["take", m.tool]); await store.update((s) => { s.assets[0].takes.push({ n: 1, tool: "higgsfield", status: "running" }); }); },
  };
  const { d } = make(store, ops);
  await d.approveStop("mix", { portrait: 2, ceiling: 50 });
  await d.kick();
  assert.deepEqual(calls, [["approveMixStop", { portrait: 2, ceiling: 50 }], ["take", "higgsfield"]]);
  assert.equal(store.state.director.done.mix, 777);
  assert.equal(store.state.director.stop, null);
});

test("start makes a director for this computer, or only clears a pause", async () => {
  const store = await setup(null);
  const calls = [];
  const ops = {
    planShots: async (m) => { calls.push(m.op); await store.update((s) => { s.assets = [shot()]; }); },
    planMusic: async (m) => { calls.push(m.op); await store.update((s) => { s.audio = { score: { id: "SCORE", takes: [] }, sfx: [] }; }); },
  };
  const { d } = make(store, ops);
  await d.start();
  await d.kick();
  assert.deepEqual(calls, ["planShots", "planMusic"]);
  assert.equal(store.state.director.runner, ME);
  assert.equal(store.state.director.startedAt, 777);
  await d.pause();
  await store.update((s) => { s.director.error = { move: "join", text: "x", at: 1 }; s.director.startedAt = 5; });
  await d.start();
  await d.kick();
  assert.equal(store.state.director.paused, false);
  assert.equal(store.state.director.error, null);
  assert.equal(store.state.director.startedAt, 5); // the same director, not a new one
  d.stop();
  await store.update((s) => { delete s.audio; });
  await d.kick();
  assert.deepEqual(calls, ["planShots", "planMusic"]); // stopped: no more moves
});
