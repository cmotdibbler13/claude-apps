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

// Everything before Stop 1 done (one score take, so no previews): the next move is Stop 1.
const atStop1 = (s) => {
  s.assets = [shot()];
  s.audio = { score: { id: "SCORE", takes: [{ n: 1, source: "elevenlabs", status: "done", file: "s1.mp3", at: 1 }], chosen: 1, approved: true, est: { credits: 5 } }, sfx: [] };
  s.mix = {
    voiceover: { id: "VOICEOVER", status: "done", at: 100, wav: "vo.wav", takes: [{ n: 1, status: "done" }] },
    fit: { id: "FIT", status: "done", at: 200, file: "fit.wav", fromVoiceoverAt: 100, fromScoreTake: 1, takes: [{ n: 1, status: "done" }] },
    mix: { id: "MIX", status: "done", at: 300, fromFitAt: 200, fromVoiceoverAt: 100, fromSfx: [], takes: [{ n: 1, status: "done" }] },
  };
};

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
  const store = await setup(afterStop1({ done: { mix: null, sheet: null, oncam: null, part2: null }, ceiling: null, stop: "mix", estimatesAt: 3 }), atStop1);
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
  assert.deepEqual(store.state.director.error, { move: "planShots", text: 'Claude tried the step "Shot list" but nothing changed, so it stopped rather than try again.', at: 777 });
  assert.equal(logged.length, 1);
  await d.carryOn(); // the user carries on: one more try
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
  await assert.rejects(d.approveStop("sheet", {}), { message: 'Claude doesn\'t know how to do the step "Stop 2: the contact sheet".' });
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

test("takeOver: only when the director's computer isn't seen; then it runs here", async () => {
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

  // Paused on a laptop that is seen: refused too (the laptop may still be working on it).
  store = await setup({ ...startDirector({}, { runner: "LAPTOP", now: 1 }), paused: true }, fill);
  m = make(store, ops, { runnerSeen: () => true });
  await assert.rejects(m.d.takeOver(), { message: "Claude is running this film on LAPTOP." });
  assert.equal(store.state.director.runner, "LAPTOP");
});

test("takeOver reads the film again first, so the other computer's work is kept", async () => {
  const host = new FakeHost();
  await host.fs.mkdir(DIR);
  const mine = await openFilm(host, DIR);
  await mine.update((d) => { d.director = startDirector({}, { runner: "LAPTOP", now: 1 }); d.assets = []; });
  const theirs = await openFilm(host, DIR); // the laptop's own copy, read after this one
  await theirs.update((d) => { d.assets = [shot({ takes: [{ n: 1, status: "done", file: "a.mp4", at: 5 }] })]; d.director.spent = 40; });
  const { d } = make(mine, {}, { runnerSeen: () => false });
  await d.takeOver();
  d.stop();
  const disk = JSON.parse(await host.fs.read(DIR + "\\studio\\state.json", "utf8"));
  assert.equal(disk.director.runner, ME);
  assert.equal(disk.director.spent, 40);
  assert.equal(disk.assets[0].takes.length, 1);
});

test("the executor reads the runner from disk before each pass and stops when it isn't this computer", async () => {
  const host = new FakeHost();
  await host.fs.mkdir(DIR);
  const store = await openFilm(host, DIR);
  await store.update((d) => { d.director = startDirector({}, { runner: ME, now: 1 }); d.assets = []; });
  const laptop = await openFilm(host, DIR);
  await laptop.update((d) => { d.director.runner = "LAPTOP"; }); // the laptop took the film over
  const calls = [];
  let saves = 0;
  const update = store.update;
  store.update = (fn) => { saves++; return update(fn); };
  const { d } = make(store, { planShots: async () => { calls.push("planShots"); } });
  await d.kick();
  assert.deepEqual(calls, []);
  assert.equal(saves, 0);
  assert.equal(store.state.director.runner, "LAPTOP");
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

test("a saved stop is cleared when the next move is no longer that stop", async () => {
  // At Stop 2, the user redid HF-01: its new take is running, so Claude waits for it rather than stay at the stop.
  const store = await setup(afterStop1({ stop: "sheet", picks: { "HF-01": { n: null, runnerUp: null, reason: null, goodEnough: true, by: "jon", at: 9 } } }),
    (s) => { s.assets = [shot({ tool: "higgsfield", chosen: 1, takes: [{ n: 1, tool: "higgsfield", status: "running", at: 9 }] })]; });
  const { d } = make(store, {});
  await d.kick();
  assert.equal(store.state.director.stop, null);
  await assert.rejects(d.approveStop("sheet"), { message: "Claude isn't waiting at that stop." });
});

test("approveStop refuses when the plan has moved on from the saved stop", async () => {
  const store = await setup(afterStop1({ stop: "sheet" }), (s) => { s.assets = [shot({ takes: [{ n: 1, tool: "higgsfield", status: "queued", at: 9 }], chosen: 1 })]; });
  const calls = [];
  const { d } = make(store, { approveSheet: async () => { calls.push("sheet"); } });
  await assert.rejects(d.approveStop("sheet"), { message: "Claude isn't waiting at that stop." });
  assert.deepEqual(calls, []);
  assert.equal(store.state.director.done.sheet, null);
});

test("an unknown cost stops at the ceiling naming the shot; Carry on asks its cost again", async () => {
  const store = await setup(afterStop1({ estimates: { shots: { "HF-01": null }, clips: {} } }), (s) => { s.assets = [shot()]; });
  const forgot = [];
  const calls = [];
  const ops = {
    forgetEstimate: (id) => { forgot.push(id); },
    estimateOne: async (m) => { calls.push(m); await store.update((s) => { s.director.estimates.shots[m.id] = null; }); },
  };
  const { d } = make(store, ops);
  await d.kick();
  assert.equal(store.state.director.stop, "ceiling");
  assert.equal(store.state.director.raiseNeed, null);
  assert.equal(store.state.director.raiseFor, "HF-01");
  await d.carryOn();
  await d.kick();
  assert.deepEqual(forgot, ["HF-01"]);
  assert.deepEqual(calls, [{ op: "estimateOne", id: "HF-01" }]);
  // Still unknown: the ceiling stop comes back for the same shot, and nothing paid ran.
  assert.equal(store.state.director.stop, "ceiling");
  assert.equal(store.state.director.raiseFor, "HF-01");
  assert.equal(store.state.director.spent, 0);
});

test("Skip this one leaves the shot for Stop 2", async () => {
  const store = await setup(afterStop1({ estimates: { shots: { "HF-01": null }, clips: {} } }), (s) => { s.assets = [shot()]; });
  const { d } = make(store, {});
  await assert.rejects(d.skip(), { message: "Claude isn't waiting on a cost." });
  await d.kick();
  await d.skip();
  await d.kick();
  const dir = store.state.director;
  assert.deepEqual(dir.skipped, { "HF-01": 777 });
  assert.equal(dir.raiseFor, null);
  assert.equal(dir.stop, "sheet");
  assert.equal(dir.spent, 0);
});

test("the read-only panel reads the film again every 30 s while the other computer runs it", async () => {
  const { watchReadOnly } = await import("../js/director/run.js");
  const host = new FakeHost();
  await host.fs.mkdir(DIR);
  const store = await openFilm(host, DIR);
  await store.update((d) => { d.director = startDirector({}, { runner: "PC-1", now: 1 }); });
  const other = await openFilm(host, DIR);
  let tick = null, every = null, cleared = false, changes = 0;
  const stop = watchReadOnly({ store, computer: "LAPTOP", onChange: () => { changes++; },
    setTimer: (fn, ms) => { tick = fn; every = ms; return 1; }, clearTimer: () => { cleared = true; } });
  assert.equal(every, 30000);
  await tick();
  assert.equal(changes, 0); // nothing new on disk
  await other.update((d) => { d.director.spent = 12; });
  await tick();
  assert.equal(changes, 1);
  assert.equal(store.state.director.spent, 12);
  // This computer runs it now: no more reads.
  let reads = 0;
  const reload = store.reload;
  store.reload = () => { reads++; return reload(); };
  await store.update((d) => { d.director.runner = "LAPTOP"; });
  await tick();
  assert.equal(reads, 0);
  stop();
  assert.equal(cleared, true);
});

// A computer that was briefly unseen and taken over: its copy of the film still says it runs it. Its panel presses
// read the film again first, so they refuse and write nothing (R16).
async function takenOver(director, fill) {
  const host = new FakeHost();
  await host.fs.mkdir(DIR);
  const store = await openFilm(host, DIR);
  await store.update((d) => { d.director = director; fill?.(d); });
  const laptop = await openFilm(host, DIR);
  await laptop.update((d) => { d.director.runner = "LAPTOP"; d.director.spent = 33; });
  const disk = () => host.fs.read(DIR + "\\studio\\state.json", "utf8");
  return { store, disk, before: await disk() };
}

test("a taken-over computer's approveStop, raise, carryOn and skip refuse after reading the film again", async () => {
  const presses = [
    [afterStop1({ stop: "sheet" }), (d) => d.approveStop("sheet")],
    [afterStop1({ stop: "ceiling", raiseNeed: 30 }), (d) => d.raise(50)],
    [afterStop1({ stop: "ceiling", raiseNeed: 30, paused: true }), (d) => d.carryOn()],
    [afterStop1({ stop: "ceiling", raiseNeed: null, raiseFor: "HF-01" }), (d) => d.skip()],
  ];
  for (const [director, press] of presses) {
    const { store, disk, before } = await takenOver(director, (s) => { s.assets = [shot({ takes: [{ n: 1, status: "done", file: "a.mp4", at: 5 }], chosen: 1 })]; });
    const calls = [];
    const { d } = make(store, { approveSheet: async () => { calls.push("sheet"); } });
    await assert.rejects(press(d), { message: "Claude is running this film on LAPTOP." });
    assert.deepEqual(calls, []);
    assert.equal(await disk(), before);
    assert.equal(store.state.director.runner, "LAPTOP");
  }
});

test("the read-only panel reads the film while the director is off, and sees it start on the other computer", async () => {
  const { watchReadOnly } = await import("../js/director/run.js");
  const host = new FakeHost();
  await host.fs.mkdir(DIR);
  const store = await openFilm(host, DIR); // the laptop opened the film before the desktop pressed start
  const desk = await openFilm(host, DIR);
  let tick = null, changes = 0;
  const stop = watchReadOnly({ store, computer: "LAPTOP", onChange: () => { changes++; }, setTimer: (fn) => { tick = fn; return 1; }, clearTimer: () => {} });
  await tick();
  assert.equal(changes, 0);
  await desk.update((d) => { d.director = startDirector(d, { runner: "DESKTOP", now: 1 }); });
  await tick();
  assert.equal(changes, 1);
  assert.equal(store.state.director.runner, "DESKTOP");
  assert.equal(store.state.director.on, true);
  // So the laptop's own start press is refused, never a second director from its old copy.
  const { d } = make(store, {}, { computer: "LAPTOP" });
  await assert.rejects(d.start(), { message: "Claude is running this film on DESKTOP." });
  stop();
});

test("a start press on a stale copy reads the film first: a director started on the other computer is never replaced", async () => {
  const host = new FakeHost();
  await host.fs.mkdir(DIR);
  const store = await openFilm(host, DIR); // the laptop's copy, from before the desktop pressed start
  const desk = await openFilm(host, DIR);
  await desk.update((d) => { d.director = { ...startDirector(d, { runner: "DESKTOP", now: 1 }), spent: 12 }; });
  const { d } = make(store, {}, { computer: "LAPTOP" });
  await assert.rejects(d.start(), { message: "Claude is running this film on DESKTOP." });
  const disk = JSON.parse(await host.fs.read(DIR + "\\studio\\state.json", "utf8"));
  assert.equal(disk.director.runner, "DESKTOP");
  assert.equal(disk.director.spent, 12);
});
