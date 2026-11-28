import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeHost } from "./fake-host.mjs";
import { openFilm } from "../js/store.js";
import { startDirector } from "../js/director/plan.js";
import { makeDirector, makeDirectorSlot } from "../js/director/run.js";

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
    log: (t) => logged.push(t), sleep: o.sleep ?? (async (ms) => { sleeps.push(ms); }), runnerSeen: o.runnerSeen,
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
  const before = structuredClone(store.state);
  for (const act of [() => d.start(), () => d.carryOn(), () => d.raise(10), () => d.approveStop("mix", {})]) {
    await assert.rejects(act(), { message: "Claude is running this film on LAPTOP." });
  }
  assert.deepEqual(store.state, before);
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

test("an op that resolves doing nothing runs once, then the director pauses", async () => {
  const store = await setup(startDirector({}, { runner: ME, now: 1 }));
  let calls = 0;
  const { d, logged } = make(store, { planShots: async () => { calls++; } });
  await d.kick();
  assert.equal(calls, 1);
  assert.equal(store.state.director.paused, true);
  assert.deepEqual(store.state.director.error, { move: "planShots", text: 'Claude did "planShots" but nothing changed, so it stopped rather than try again.', at: 777 });
  assert.equal(logged.length, 1);
  await d.carryOn(); // Jon carries on: one more try
  await d.kick();
  assert.equal(calls, 2);
  assert.equal(store.state.director.paused, true);
});

test("two of the same move in a row run when the state changed", async () => {
  const store = await setup(afterStop1(), (s) => { s.assets = [shot()]; });
  const calls = [];
  const take = async (m) => { calls.push(m.tool); await store.update((s) => { s.assets[0].takes.push({ n: s.assets[0].takes.length + 1, tool: m.tool, status: "failed" }); }); };
  const { d } = make(store, { take }, { view: { comfy: { broll: true } } });
  await d.kick();
  // two ComfyUI takes, then two Higgsfield takes (20 each); nothing made, so it is left for Stop 2
  assert.deepEqual(calls, ["comfyui", "comfyui", "higgsfield", "higgsfield"]);
  assert.equal(store.state.director.paused, false);
  assert.equal(store.state.director.spent, 40);
  assert.equal(store.state.director.stop, "sheet");
});

test("a stream of kicks still runs a pass within the cap", async () => {
  const store = await setup(startDirector({}, { runner: ME, now: 1 }));
  const calls = [];
  let d, sleeps = 0;
  ({ d } = make(store, { planShots: async (m) => { calls.push(m.op); await store.update((s) => { s.assets = [shot()]; }); }, planMusic: async (m) => { calls.push(m.op); await store.update((s) => { s.audio = { score: { id: "SCORE", takes: [] }, sfx: [] }; }); } }, {
    sleep: async () => { sleeps++; if (!calls.length) d.kick(); }, // someone kicks during every wait before the first move
  }));
  await d.kick();
  assert.deepEqual(calls, ["planShots", "planMusic"]);
  assert.equal(sleeps, 4 + 1 + 1); // capped at 2 s (4 waits of 500 ms) for the first pass, then one wait per pass
});

test("stop waits for the running move and nothing fires after it", async () => {
  const store = await setup(afterStop1(), (s) => { s.assets = [shot()]; });
  const calls = [];
  let release;
  const { d } = make(store, { take: async (m) => { calls.push(m.tool); await new Promise((r) => { release = r; }); await store.update((s) => { s.assets[0].takes.push({ n: 1, tool: "comfyui", status: "failed" }); }); } }, { view: { comfy: { broll: true } } });
  d.kick();
  while (!release) await new Promise((r) => setTimeout(r, 1));
  const stopping = d.stop();
  release();
  await stopping;
  assert.deepEqual(calls, ["comfyui"]);
});

test("approveStop refuses at the wrong stop or without a step", async () => {
  const store = await setup(afterStop1({ stop: "sheet" }), (s) => { s.assets = [shot()]; });
  const calls = [];
  const { d } = make(store, { approveMixStop: async () => { calls.push("mix"); } });
  await assert.rejects(d.approveStop("mix", {}), { message: "Claude isn't waiting at that stop." });
  await assert.rejects(d.approveStop("sheet", {}), { message: 'Claude doesn\'t know how to do the step "approveSheet".' });
  assert.deepEqual(calls, []);
  assert.equal(store.state.director.done.sheet, null);
});

test("carryOn at a ceiling stop clears the need", async () => {
  const store = await setup(afterStop1({ stop: "ceiling", raiseNeed: 30, paused: true }), (s) => { s.assets = [shot()]; });
  const { d } = make(store, {});
  await d.carryOn();
  assert.equal(store.state.director.stop, null);
  assert.equal(store.state.director.raiseNeed, null);
  d.stop();
});

test("takeOver: only when the director is paused or its computer isn't seen; then it runs here", async () => {
  const fill = (s) => { s.assets = []; };
  // Running on the laptop, which is seen: refused, nothing saved.
  let store = await setup(startDirector({}, { runner: "LAPTOP", now: 1 }), fill);
  const calls = [];
  const ops = { planShots: async () => { calls.push("planShots"); await store.update((s) => { s.assets = [shot()]; }); } };
  let m = make(store, ops, { runnerSeen: () => true });
  const before = structuredClone(store.state);
  await assert.rejects(m.d.takeOver(), { message: "Claude is running this film on LAPTOP." });
  assert.deepEqual(store.state, before);

  // The laptop isn't seen: this computer takes the film and carries on.
  m = make(store, ops, { runnerSeen: (name) => name !== "LAPTOP" });
  await m.d.takeOver();
  assert.equal(store.state.director.runner, ME);
  await m.d.kick();
  assert.deepEqual(calls, ["planShots"]);

  // Paused on a laptop that is seen: allowed; it stays paused until Carry on.
  store = await setup({ ...startDirector({}, { runner: "LAPTOP", now: 1 }), paused: true }, fill);
  const ops2 = { planShots: async () => { calls.push("again"); await store.update((s) => { s.assets = [shot()]; }); } };
  m = make(store, ops2, { runnerSeen: () => true });
  await m.d.takeOver();
  assert.equal(store.state.director.runner, ME);
  assert.equal(store.state.director.paused, true);
  await m.d.carryOn();
  await m.d.kick();
  assert.deepEqual(calls, ["planShots", "again"]);
});

test("takeOver with no director refuses", async () => {
  const store = await setup(null);
  const { d } = make(store, {});
  await assert.rejects(d.takeOver(), { message: "Claude isn't making this film." });
});

test("an op that fails after the film was closed doesn't pause the director", async () => {
  const store = await setup(startDirector({}, { runner: ME, now: 1 }));
  let release;
  const gate = new Promise((r) => { release = r; });
  const { d } = make(store, { planShots: async () => { await gate; throw new Error("The film was closed."); } });
  const run = d.kick();
  await new Promise((r) => setTimeout(r, 2));
  const stopping = d.stop();
  release();
  await Promise.all([run, stopping]);
  assert.equal(store.state.director.paused, false);
  assert.equal(store.state.director.error, null);
});

test("a stop already saved is not saved again (each save kicks the director)", async () => {
  const store = await setup(afterStop1({ ceiling: null }), (s) => { s.assets = [shot()]; });
  const { d } = make(store, {});
  await d.kick();
  assert.equal(store.state.director.stop, "ceiling");
  let saves = 0;
  const update = store.update;
  store.update = (fn) => { saves++; return update(fn); };
  await d.kick();
  await d.kick();
  assert.equal(saves, 0);
});

test("a refused takeOver changes nothing, not even the executor's own records", async () => {
  const store = await setup(startDirector({}, { runner: "LAPTOP", now: 1 }));
  let runs = 0;
  const { d } = make(store, { planShots: async () => { runs++; await store.update((s) => { s.assets = [shot()]; }); } }, { runnerSeen: () => true });
  await d.stop(); // the film was closed
  await assert.rejects(d.takeOver(), { message: "Claude is running this film on LAPTOP." });
  await store.update((s) => { s.director.runner = ME; });
  await d.kick(); // still stopped: a refused takeOver didn't start it again
  assert.equal(runs, 0);
});

test("film A, then B, then A again: A's new director waits for the old one's move, so the move runs once", async () => {
  const stores = { A: await setup(startDirector({}, { runner: ME, now: 1 })), B: await setup(null) };
  let release, running = 0, most = 0, calls = 0;
  const gate = new Promise((r) => { release = r; });
  const slot = makeDirectorSlot((store, isCurrent) => {
    const ops = {
      planShots: async () => {
        calls++; running++; most = Math.max(most, running);
        if (calls === 1) await gate;
        await store.update((s) => { s.assets = [shot()]; });
        running--;
      },
      planMusic: async () => { await store.update((s) => { s.audio = { score: { id: "SCORE", takes: [] }, sfx: [] }; }); },
    };
    const d = makeDirector({ store, ops, gatherView: async () => view(), computer: ME, now: () => 777, log: () => {}, sleep: async () => {} });
    return { d, isCurrent };
  });
  const a1 = slot.open(stores.A);
  await new Promise((r) => setTimeout(r, 5)); // A's first director is inside planShots
  assert.equal(calls, 1);
  slot.open(stores.B);
  const a2 = slot.open(stores.A);
  assert.equal(a1.isCurrent(), false);
  assert.equal(a2.isCurrent(), true);
  await slot.kick(); // too early: a2 isn't kicking until the old one stopped
  assert.equal(calls, 1);
  release();
  await a2.started;
  await slot.kick();
  assert.equal(most, 1);
  assert.equal(calls, 1); // the shot list was made once; a2 went on to the music
  assert.ok(stores.A.state.audio);
});
