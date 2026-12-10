import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeHost } from "./fake-host.mjs";
import { openFilm } from "../js/store.js";
import { startDirector, nextMove } from "../js/director/plan.js";
import { makeOps } from "../js/director/ops.js";
import { makeDirector } from "../js/director/run.js";

const DIR = "S:\\Youtube video ideas\\Film A";
const ROOT = "S:\\Youtube video ideas";
const ME = "DESKTOP";
const shot = (o = {}) => ({ id: "HF-01", kind: "broll", line: "The lighthouse stood alone.", lineIndex: 0, desc: "A lighthouse", tool: "higgsfield", takes: [], chosen: 0, approved: false, ...o });
const done = (n, o = {}) => ({ n, status: "done", file: `${DIR}\\studio\\media\\HF-01_t${n}.mp4`, at: 100 + n, ...o });

async function setup(fill = () => {}) {
  const host = new FakeHost();
  host.t = 5000;
  await host.fs.mkdir(DIR);
  const store = await openFilm(host, DIR);
  await store.update((d) => { d.director = startDirector({}, { runner: ME, now: 1 }); fill(d); });
  return { host, store };
}

// ops with every Studio function faked: each records its call and, where the real one would, changes the state.
function opsFor({ host, store }, fns = {}, deps = {}) {
  const calls = [];
  const rec = (name, fn = async () => {}) => async (...a) => { calls.push([name, ...a.filter((x) => !(x instanceof FakeHost || x?.update || x?.store))]); return fn(...a); };
  const ctx = { host, store, jobs: {}, settings: { endCardS: 12 }, lineScript: null, transcript: null };
  const ops = makeOps({
    ctx: () => ctx, mixCtx: () => ({ ...ctx, narration: null }), root: () => ROOT,
    planShots: rec("planShots"), planMusic: rec("planMusic"), join: rec("join"),
    filmTexts: async () => ({ handoverText: "H", scriptText: "S" }), lastLook: async () => null,
    estimate: async () => 7,
    ...deps,
    fns: Object.fromEntries(Object.entries({ ...fns, ...(deps.fns ?? {}) }).map(([k, f]) => [k, rec(k, f)])),
  });
  return { ops, calls, ctx };
}
const names = (calls) => calls.map((c) => c[0]);

test("pickScore measures the takes that need it, picks, chooses, approves and records the pick", async () => {
  const t = await setup((d) => {
    d.audio = { score: { id: "SCORE", prompt: "slow strings", durationS: 300, takes: [
      { n: 1, status: "done", file: "s1.mp3", lengthS: 300, meanDb: -18, peakDb: -1 },
      { n: 2, status: "done", file: "s2.mp3" },
      { n: 3, status: "failed" },
    ], chosen: 2, approved: false }, sfx: [] };
    d.mix = { voiceover: { status: "done", lengthS: 290 } };
  });
  let asked;
  const { ops, calls } = opsFor(t, {
    measure: async () => ({ lengthS: 301, meanDb: -20, peakDb: -2, quiet: false }),
    pickScore: async (host, a) => { asked = a; return { n: 1, runnerUp: 2, reason: "Right length." }; },
    chooseAudio: async () => {}, approveAudio: async () => {},
  });
  await ops.pickScore({ op: "pickScore" });
  assert.deepEqual(names(calls), ["measure", "pickScore", "chooseAudio", "approveAudio"]);
  assert.equal(calls[0][1], "s2.mp3");
  assert.equal(asked.filmS, 302);
  assert.equal(asked.brief, "slow strings");
  assert.deepEqual(asked.takes.map((x) => [x.n, x.lengthS]), [[1, 300], [2, 301]]);
  assert.deepEqual(calls[2].slice(1), ["SCORE", 1]);
  const d = t.store.state.director;
  assert.deepEqual(d.autoApproved, ["SCORE"]);
  assert.deepEqual(d.picks.SCORE, { n: 1, runnerUp: 2, reason: "Right length.", goodEnough: true, by: "claude", at: 5000 });
});

test("take switches the tool only when it differs, then starts the take", async () => {
  const t = await setup((d) => { d.assets = [shot({ tool: "higgsfield" }), shot({ id: "HF-02", kind: "blender", tool: "blender", sourceId: "HF-01" })]; });
  const { ops, calls } = opsFor(t, { setTool: async () => {}, startTake: async () => {} });
  await ops.take({ op: "take", id: "HF-01", tool: "comfyui" });
  assert.deepEqual(calls, [["setTool", "HF-01", "comfyui"], ["startTake", "HF-01"]]);
  calls.length = 0;
  await ops.take({ op: "take", id: "HF-02", tool: "blender" });
  assert.deepEqual(calls, [["startTake", "HF-02"]]);
});

test("pick: stills in the film's tmp folder, Claude's pick chosen and recorded with its time", async () => {
  const t = await setup((d) => { d.assets = [shot({ takes: [done(1, { lengthS: 4 }), done(2), { n: 3, status: "failed" }], chosen: 2 })]; });
  let asked;
  const { ops, calls } = opsFor(t, {
    pickTake: async (host, a) => { asked = a; return { n: 1, runnerUp: 2, reason: "Cleaner.", goodEnough: false }; },
    choose: async () => {},
  });
  await ops.pick({ op: "pick", id: "HF-01" });
  assert.equal(asked.dir, `${DIR}\\studio\\tmp\\director_stills`);
  assert.ok(await t.host.fs.exists(asked.dir));
  assert.deepEqual(asked.takes.map((x) => [x.n, x.lengthS]), [[1, 4], [2, 5]]);
  assert.deepEqual(calls[1], ["choose", "HF-01", 1]);
  assert.deepEqual(t.store.state.director.picks["HF-01"], { n: 1, runnerUp: 2, reason: "Cleaner.", goodEnough: false, by: "claude", at: 5000 });
});

test("pick leaves the user's pick alone", async () => {
  const jon = { n: 2, runnerUp: null, reason: null, goodEnough: true, by: "jon", at: 9 };
  const t = await setup((d) => { d.assets = [shot({ takes: [done(1), done(2)], chosen: 2 })]; d.director.picks = { "HF-01": jon }; });
  const { ops, calls } = opsFor(t, { pickTake: async () => assert.fail("asked"), choose: async () => assert.fail("chose") });
  await ops.pick({ op: "pick", id: "HF-01" });
  assert.equal(calls.length, 0);
  assert.deepEqual(t.store.state.director.picks["HF-01"], jon);
});

test("useLibrary adds the library take and records Claude's pick with the match's reason", async () => {
  const match = { id: "BR-0007", file: `${ROOT}\\B-roll library\\clips\\x.mp4`, description: "a lighthouse" };
  const t = await setup((d) => { d.assets = [shot()]; d.director.library = { "HF-01": { match, reason: "Same lighthouse." } }; });
  const { ops, calls } = opsFor(t, { useLibraryClip: async () => ({ n: 1, tool: "library", status: "done", at: 5000 }) });
  await ops.useLibrary({ op: "useLibrary", id: "HF-01" });
  assert.deepEqual(calls, [["useLibraryClip", "HF-01", match]]);
  assert.deepEqual(t.store.state.director.picks["HF-01"], { n: 1, runnerUp: null, reason: "Same lighthouse.", goodEnough: true, by: "claude", at: 5000 });
  await ops.useLibraryByHand("HF-01");
  assert.equal(t.store.state.director.picks["HF-01"].by, "jon");
});

test("sfxFallback moves the cue to ElevenLabs, gets the cost, then starts one take", async () => {
  const t = await setup((d) => { d.audio = { score: null, sfx: [{ id: "SFX-01", source: "stableaudio", takes: [{ n: 1, source: "stableaudio", status: "done", quiet: true }] }] }; });
  const { ops, calls } = opsFor(t, { editItem: async () => {}, getEstimate: async () => 3, startAudioTake: async () => [2] });
  await ops.sfxFallback({ op: "sfxFallback", id: "SFX-01", cost: 3 });
  assert.deepEqual(calls.map((c) => c[0]), ["editItem", "getEstimate", "startAudioTake"]);
  assert.deepEqual(calls[0].slice(1), ["SFX-01", { source: "elevenlabs" }]);
  assert.deepEqual(calls[2].slice(1), ["SFX-01"]);
});

test("sfxCosts: a cue that needs its fallback is moved to ElevenLabs and its cost asked; others are left", async () => {
  const sa = (o) => ({ prompt: "rain on a tin roof", durationS: 5, loop: false, source: "stableaudio", ...o });
  const t = await setup((d) => {
    d.audio = { score: null, sfx: [
      sa({ id: "SFX-01", takes: [{ n: 1, source: "stableaudio", status: "done", quiet: true }] }),
      sa({ id: "SFX-02", takes: [{ n: 1, source: "stableaudio", status: "done", quiet: false }] }),
      sa({ id: "SFX-03", takes: [{ n: 1, source: "stableaudio", status: "failed" }] }),
    ] };
  });
  const edits = [];
  const { ops } = opsFor(t, {
    editItem: async (store, id, patch) => { edits.push(id); await store.update((d) => { d.audio.sfx.find((x) => x.id === id).source = patch.source; }); },
    getEstimate: async (ctx, id) => { if (id === "SFX-03") throw new Error("no"); return 4; },
  });
  assert.deepEqual(await ops.sfxCosts(), { "SFX-01": 4, "SFX-03": null });
  assert.deepEqual(edits, ["SFX-01", "SFX-03"]);
  assert.equal(t.store.state.audio.sfx[1].source, "stableaudio");
});

test("approveMixStop approves the chosen portrait and the mix, and sets the ceiling", async () => {
  const t = await setup((d) => { d.presenter = { portraits: { takes: [], chosen: 0, approved: false } }; d.mix = { mix: { status: "done", approved: false } }; d.director.stop = "mix"; });
  const { ops, calls } = opsFor(t, { approvePortrait: async () => {}, approveMix: async () => {} });
  await ops.approveMixStop({ portrait: 2, ceiling: 120 });
  assert.deepEqual(calls, [["approvePortrait", 2], ["approveMix"]]);
  assert.equal(t.store.state.director.ceiling, 120);
  await assert.rejects(ops.approveMixStop({ ceiling: 0 }), { message: "Enter the most credits to spend." });
});

test("approveSheet approves every picture with a finished chosen take and every sound effect", async () => {
  const t = await setup((d) => {
    d.assets = [
      shot({ takes: [done(1)], chosen: 1 }),
      shot({ id: "HF-02", takes: [{ n: 1, status: "failed" }], chosen: 1 }),
      shot({ id: "HF-03", approved: true, takes: [done(1)], chosen: 1 }),
      { id: "TC-01", kind: "presenter", lineId: "2", takes: [done(1)], chosen: 1 },
    ];
    d.audio = { score: null, sfx: [{ id: "SFX-01", takes: [{ n: 1, status: "done" }], chosen: 1 }, { id: "SFX-02", takes: [], chosen: 0 }] };
  });
  const { ops, calls } = opsFor(t, { approve: async () => {}, approveAudio: async () => {} });
  await ops.approveSheet();
  assert.deepEqual(calls, [["approve", "HF-01"], ["approveAudio", "SFX-01"]]);
});

test("approveSheet after a dropped line: only the mini sheet, then it is cleared", async () => {
  const t = await setup((d) => {
    d.assets = [shot({ takes: [done(1)], chosen: 1 }), shot({ id: "HF-09", takes: [done(1)], chosen: 1 })];
    d.audio = { score: null, sfx: [{ id: "SFX-01", takes: [{ n: 1, status: "done" }], chosen: 1 }] };
    d.director.sheetOnly = ["HF-09"];
  });
  const { ops, calls } = opsFor(t, { approve: async () => {}, approveAudio: async () => {} });
  await ops.approveSheet();
  assert.deepEqual(calls, [["approve", "HF-09"]]);
  assert.equal(t.store.state.director.sheetOnly, null);
});

test("approveOnCam approves each clip still on camera with a finished take", async () => {
  const t = await setup((d) => {
    d.assets = [
      { id: "TC-01", kind: "presenter", lineId: "2", takes: [done(1)], chosen: 1, approved: false },
      { id: "TC-02", kind: "presenter", lineId: "4", takes: [], chosen: 0, approved: false },
      shot({ takes: [done(1)], chosen: 1 }),
    ];
  });
  const { ops, calls } = opsFor(t, { approve: async () => {} });
  await ops.approveOnCam();
  assert.deepEqual(calls, [["approve", "TC-01"]]);
});

test("drop takes the line off camera; shotForLine adds its shot with an estimate and puts it on the mini sheet", async () => {
  const t = await setup((d) => {
    d.presenter = { lines: [{ id: "2", from: "script" }, { id: "4", from: "jon" }] };
    d.assets = [{ id: "TC-01", kind: "presenter", lineId: "2", line: "I went to the rock.", lineIndex: 3, takes: [done(1)], chosen: 1 }];
  });
  const { ops, calls } = opsFor(t, {
    setCameraLines: async (ctx, ids) => {
      await ctx.store.update((d) => { const a = d.assets.shift(); (d.removed ??= []).push({ ...a, removedAt: 6000 }); d.presenter.lines = ids.map((id) => ({ id })); });
    },
    addShotForLine: async (host, store, a) => {
      const asset = shot({ id: "HF-05", kind: "lineart", tool: "comfyui", line: a.line, lineIndex: a.lineIndex, lineId: a.lineId });
      await store.update((d) => { d.assets.push(asset); });
      return asset;
    },
    estimateAll: async (est, state) => ({ shots: Object.fromEntries(state.assets.map((a) => [a.id, 9])), clips: {} }),
  });
  await ops.drop("TC-01");
  assert.deepEqual(calls[0], ["setCameraLines", ["4"]]);
  calls.length = 0;
  await ops.shotForLine({ op: "shotForLine", lineId: "2" });
  assert.deepEqual(calls[0], ["addShotForLine", { lineId: "2", line: "I went to the rock.", lineIndex: 3, scriptText: "S" }]);
  assert.equal(calls[1][0], "estimateAll");
  const d = t.store.state.director;
  assert.equal(d.estimates.shots["HF-05"], 9);
  assert.deepEqual(d.sheetOnly, ["HF-05"]);
});

test("part2 approves Part 2 with the project folder and marks it done", async () => {
  const t = await setup();
  let got;
  const { ops } = opsFor(t, { approvePart2: async (c) => { got = c; return { warnings: [] }; } });
  await ops.part2({ op: "part2" });
  assert.equal(got.root, ROOT);
  assert.equal(got.store, t.store);
  assert.equal(t.store.state.director.done.part2, 5000);
});

test("The user's swap and choose are their: picks[id].by is jon", async () => {
  const t = await setup((d) => {
    d.assets = [shot({ takes: [done(1), done(2)], chosen: 1 })];
    d.director.picks = { "HF-01": { n: 1, runnerUp: 2, reason: "Cleaner.", goodEnough: true, by: "claude", at: 200 } };
  });
  const { ops, calls } = opsFor(t, { choose: async () => {} });
  await ops.swap("HF-01");
  assert.deepEqual(calls, [["choose", "HF-01", 2]]);
  assert.deepEqual(t.store.state.director.picks["HF-01"], { n: 2, runnerUp: 1, reason: "Cleaner.", goodEnough: true, by: "jon", at: 5000 });
  await ops.markJon("HF-01", { n: 1 });
  assert.equal(t.store.state.director.picks["HF-01"].n, 1);
  assert.equal(t.store.state.director.picks["HF-01"].runnerUp, 2);
});

test("useScore picks another score by hand and leaves Stop 1 so the mix is made again", async () => {
  const t = await setup((d) => { d.director.stop = "mix"; d.director.picks = { SCORE: { n: 1, runnerUp: 2, reason: "x", by: "claude", at: 1 } }; });
  const { ops, calls } = opsFor(t, { chooseAudio: async () => {}, approveAudio: async () => {} });
  await ops.useScore(2);
  assert.deepEqual(calls, [["chooseAudio", "SCORE", 2], ["approveAudio", "SCORE"]]);
  const d = t.store.state.director;
  assert.equal(d.stop, null);
  assert.equal(d.picks.SCORE.by, "jon");
  assert.equal(d.picks.SCORE.n, 2);
  assert.equal(d.picks.SCORE.runnerUp, 1);
});

// Every op leaves a saved change (Task 1's contract), with Studio's functions faked as making their own change.
test("each op leaves a state change", async () => {
  const touch = (name) => async (...a) => {
    const store = a.find((x) => x?.update) ?? a.find((x) => x?.store)?.store;
    await store.update((d) => { d.touched = [...(d.touched ?? []), name]; });
    return name === "useLibraryClip" ? { n: 1, at: 5000 } : name === "addShotForLine" ? shot({ id: "HF-05" }) : undefined;
  };
  const studio = ["getEstimate", "startAudioTake", "chooseAudio", "approveAudio", "editItem", "startFit", "startMix", "approveMix", "setLook", "startPortraits",
    "checkClipAudio", "startTake", "choose", "approve", "setTool", "useLibraryClip", "addShotForLine", "approvePart2"];
  const free = {
    measure: async () => ({ lengthS: 1, meanDb: -1, peakDb: -1 }), pickScore: async () => ({ n: 1, runnerUp: null, reason: "r" }),
    quickMix: async (h, a) => a.out, suggestLooks: async () => ({ outfits: ["a", "b", "c"], sets: ["d", "e", "f"] }),
    readCatalogue: async () => ({ entries: [] }), matchLibrary: async () => ({ match: null, reason: "none" }),
    estimateAll: async () => ({ shots: {}, clips: {} }), pickTake: async () => ({ n: 1, runnerUp: null, reason: "r", goodEnough: true }),
  };
  const match = { id: "L", file: "l.mp4" };
  const fill = (d) => {
    d.assets = [shot({ takes: [done(1)], chosen: 1 })];
    d.audio = { score: { id: "SCORE", prompt: "p", takes: [done(1), done(2)], chosen: 1 }, sfx: [{ id: "SFX-01", takes: [] }] };
    d.mix = { voiceover: { status: "done", wav: "v.wav", lengthS: 10 } };
    d.removed = [{ id: "TC-01", kind: "presenter", lineId: "2", line: "l", lineIndex: 1, removedAt: 9 }];
    d.director.library = { "HF-01": { match, reason: "r" } };
  };
  const moves = [
    { op: "planShots" }, { op: "planMusic" }, { op: "join" }, { op: "scoreCost" }, { op: "scoreTakes" }, { op: "pickScore" }, { op: "fit" },
    { op: "mix" }, { op: "approveMix" }, { op: "previews" }, { op: "suggestLook" }, { op: "portraits" }, { op: "estimate" },
    { op: "library", id: "HF-01" }, { op: "useLibrary", id: "HF-01" }, { op: "take", id: "HF-01", tool: "comfyui" }, { op: "pick", id: "HF-01" },
    { op: "approveSource", id: "HF-01" }, { op: "sfxTake", id: "SFX-01" }, { op: "sfxFallback", id: "SFX-01" }, { op: "clipTake", id: "HF-01" },
    { op: "clipCheck" }, { op: "shotForLine", lineId: "2" }, { op: "part2" }, { op: "estimateOne", id: "HF-01" },
  ];
  for (const move of moves) {
    const t = await setup(fill);
    const fns = { ...free, ...Object.fromEntries(studio.map((n) => [n, touch(n)])) };
    const deps = { planShots: touch("planShots"), planMusic: touch("planMusic"), join: touch("join") };
    const ctx = { host: t.host, store: t.store, settings: {} };
    for (const k of Object.keys(deps)) { const f = deps[k]; deps[k] = () => f(ctx); }
    const { ops } = opsFor(t, {}, { ...deps, fns });
    const before = JSON.stringify(t.store.state);
    await ops[move.op](move);
    assert.notEqual(JSON.stringify(t.store.state), before, `${move.op} changed nothing`);
  }
});

// The panel's "Let Claude make the film" on a film without a director is covered in directorui.test.mjs.
test("a film with no shot list: once started, the first move plans the shots through the Make shot list path", async () => {
  const t = await setup();
  await t.store.update((d) => { delete d.director; });
  await t.store.update((d) => { d.director = startDirector(d, { runner: ME, now: 1 }); });
  const move = nextMove(t.store.state, { busyIds: new Set() });
  assert.deepEqual(move, { op: "planShots" });
  const { ops, calls } = opsFor(t);
  await ops[move.op](move);
  assert.deepEqual(names(calls), ["planShots"]);
});

test("previews are named by the join; after a new join they are made again, never reusing the old file", async () => {
  const t = await setup((d) => {
    d.audio = { score: { id: "SCORE", takes: [done(1), done(2)], chosen: 1 }, sfx: [] };
    d.mix = { voiceover: { status: "done", wav: "v.wav", at: 700 } };
    d.director.previews = { 2: "old.wav" };
    d.director.previewsFor = 600;
  });
  const outs = [];
  const { ops } = opsFor(t, { quickMix: async (h, a) => { outs.push(a.out); return a.out; } });
  await ops.previews({ op: "previews" });
  assert.deepEqual(outs, [`${DIR}\\studio\\mix\\Film_A_score_t2_preview_j700.wav`]);
  assert.deepEqual(t.store.state.director.previews, { 2: outs[0] });
  assert.equal(t.store.state.director.previewsFor, 700);
});

test("a pick is saved before the take is chosen, and the score pick before it is approved", async () => {
  const t = await setup((d) => {
    d.assets = [shot({ takes: [done(1), done(2)], chosen: 2 })];
    d.audio = { score: { id: "SCORE", takes: [{ n: 1, status: "done", file: "s1", lengthS: 1, meanDb: -1, peakDb: -1 }], chosen: 1 }, sfx: [] };
  });
  const seen = [];
  const { ops } = opsFor(t, {
    pickTake: async () => ({ n: 1, runnerUp: 2, reason: "r", goodEnough: true }),
    choose: async () => { seen.push(["choose", !!t.store.state.director.picks["HF-01"]]); },
    pickScore: async () => ({ n: 1, runnerUp: null, reason: "r" }),
    chooseAudio: async () => { seen.push(["chooseAudio", !!t.store.state.director.picks.SCORE, t.store.state.director.autoApproved.includes("SCORE")]); },
    approveAudio: async () => { throw new Error("The film was closed."); },
  });
  await ops.pick({ op: "pick", id: "HF-01" });
  await assert.rejects(ops.pickScore({ op: "pickScore" }), /closed/);
  assert.deepEqual(seen, [["choose", true], ["chooseAudio", true, true]]);
});

test("The user's redo of a Higgsfield picture is priced and checked against the ceiling", async () => {
  const t = await setup((d) => {
    d.assets = [shot({ takes: [done(1)], chosen: 1 }), shot({ id: "HF-02", tool: "comfyui" }), { id: "TC-01", kind: "presenter", tool: "higgsfield", lineId: "2", takes: [done(1)], chosen: 1 }];
    Object.assign(d.director, { ceiling: 50, spent: 30, stop: "sheet", estimates: { shots: { "HF-01": 15 }, clips: { "TC-01": 40 } } });
  });
  const { ops } = opsFor(t);
  const pick = ({ go, cost }) => ({ go, cost });
  assert.deepEqual(pick(await ops.chargeRedo("HF-02")), { go: true, cost: 0 }); // ComfyUI is free
  assert.equal(t.store.state.director.spent, 30);
  const charged = await ops.chargeRedo("HF-01");
  assert.deepEqual(pick(charged), { go: true, cost: 15 });
  assert.equal(t.store.state.director.spent, 45);
  await charged.refund();
  assert.equal(t.store.state.director.spent, 30);
  // Over the ceiling: the ceiling stop shows with what more is needed, and nothing is spent.
  const over = await ops.chargeRedo("TC-01");
  assert.deepEqual(pick(over), { go: false, cost: null });
  assert.match(over.why, /20 more credits/);
  const d = t.store.state.director;
  assert.equal(d.stop, "ceiling");
  assert.equal(d.raiseNeed, 20);
  assert.equal(d.spent, 30);
  // No estimate: it is asked first; still unknown, the ceiling stop names the shot.
  await t.store.update((s) => { s.director.estimates.shots = {}; s.director.stop = "sheet"; });
  const asked = [];
  const { ops: ops2 } = opsFor(t, { estimateAll: async (est, state) => { asked.push(state.assets.map((a) => a.id)); return { shots: {}, clips: {} }; } });
  const unknown = await ops2.chargeRedo("HF-01");
  assert.deepEqual(asked, [["HF-01"]]);
  assert.equal(unknown.go, false);
  assert.match(unknown.why, /isn't known/);
  assert.equal(t.store.state.director.raiseNeed, null);
  assert.equal(t.store.state.director.raiseFor, "HF-01");
  assert.equal(t.store.state.director.estimates.shots["HF-01"], null);
});

test("an over-ceiling redo's stop survives the director's next pass, until raised", async () => {
  const t = await setup((d) => {
    d.assets = [shot({ takes: [done(1)], chosen: 1, approved: true })];
    Object.assign(d.director, { ceiling: 50, spent: 45, stop: "sheet", done: { mix: 5, sheet: null, oncam: null, part2: null },
      estimates: { shots: { "HF-01": 15 }, clips: {} }, library: { "HF-01": { match: null, reason: "none" } } });
  });
  const { ops } = opsFor(t, {}, { computer: ME });
  assert.deepEqual((await ops.chargeRedo("HF-01")).go, false);
  const d = makeDirector({ store: t.store, ops, gatherView: async () => ({ busyIds: new Set(), comfy: {}, sfxCost: {} }), computer: ME, now: () => 1, log: () => {}, sleep: async () => {} });
  await d.kick();
  assert.equal(t.store.state.director.stop, "ceiling");
  assert.equal(t.store.state.director.raiseNeed, 10);
  await d.raise(10);
  await d.kick();
  assert.equal(t.store.state.director.stop, "sheet");
});

test("chargeRedo refuses on a computer that isn't the director's, and writes nothing", async () => {
  const t = await setup((d) => {
    d.assets = [shot()];
    Object.assign(d.director, { runner: "LAPTOP", ceiling: 50, estimates: { shots: { "HF-01": 5 }, clips: {} } });
  });
  const { ops } = opsFor(t, {}, { computer: ME });
  const before = JSON.stringify(t.store.state);
  await assert.rejects(ops.chargeRedo("HF-01"), { message: "Claude is running this film on LAPTOP." });
  assert.equal(JSON.stringify(t.store.state), before);
});

test("a pick whose choose fails is taken back, so Carry on picks again", async () => {
  const t = await setup((d) => {
    d.assets = [shot({ takes: [done(1), done(2)], chosen: 2 })];
    Object.assign(d.director, { done: { mix: 5, sheet: null, oncam: null, part2: null }, ceiling: 100, library: { "HF-01": { match: null, reason: "none" } } });
  });
  const { ops } = opsFor(t, { pickTake: async () => ({ n: 1, runnerUp: 2, reason: "r", goodEnough: true }), choose: async () => { throw new Error("busy"); } });
  await assert.rejects(ops.pick({ op: "pick", id: "HF-01" }), /busy/);
  assert.equal(t.store.state.director.picks["HF-01"], undefined);
  assert.deepEqual(nextMove(t.store.state, { busyIds: new Set(), comfy: {} }).op, "pick");
});

// ---- final review fixes ----
test("estimateOne asks one shot's or clip's cost and saves it, null when it can't be had", async () => {
  const t = await setup((d) => {
    d.assets = [shot(), { id: "TC-01", kind: "presenter", tool: "higgsfield", lineId: "2", takes: [], chosen: 0 }];
    d.director.estimates = { shots: { "HF-09": 3 }, clips: {} };
  });
  const seen = [];
  const { ops } = opsFor(t, { estimateAll: async (est, state, o) => { seen.push([state.assets.map((a) => a.id), o.transcript]); return state.assets[0].kind === "presenter" ? { shots: {}, clips: { "TC-01": 12 } } : { shots: {}, clips: {} }; } });
  await ops.estimateOne({ op: "estimateOne", id: "HF-01" });
  await ops.estimateOne({ op: "estimateOne", id: "TC-01" });
  assert.deepEqual(t.store.state.director.estimates, { shots: { "HF-09": 3, "HF-01": null }, clips: { "TC-01": 12 } });
  assert.deepEqual(seen.map((x) => x[0]), [["HF-01"], ["TC-01"]]);
});

test("forgetEstimate lets a cue's failed estimate be asked again", async () => {
  const t = await setup((d) => {
    d.audio = { score: null, sfx: [{ id: "SFX-01", prompt: "rain", durationS: 5, loop: false, source: "elevenlabs", takes: [{ n: 1, source: "stableaudio", status: "failed" }] }] };
  });
  let asks = 0;
  const { ops } = opsFor(t, { getEstimate: async () => { asks++; throw new Error("no"); } });
  await ops.sfxCosts();
  await ops.sfxCosts();
  assert.equal(asks, 1);
  ops.forgetEstimate("SFX-01");
  await ops.sfxCosts();
  assert.equal(asks, 2);
});

test("drop records the dropped line even when the clip had no takes; shotForLine finds it there", async () => {
  const t = await setup((d) => {
    d.presenter = { lines: [{ id: "2", from: "script" }] };
    d.assets = [{ id: "TC-01", kind: "presenter", lineId: "2", line: "I went to the rock.", lineIndex: 3, takes: [], chosen: 0 }];
  });
  const { ops, calls } = opsFor(t, {
    setCameraLines: async (ctx, ids) => { await ctx.store.update((d) => { d.assets = []; d.presenter.lines = ids.map((id) => ({ id })); }); },
    addShotForLine: async (host, store, a) => { const asset = shot({ id: "HF-05", line: a.line, lineIndex: a.lineIndex }); await store.update((d) => { d.assets.push(asset); }); return asset; },
    estimateAll: async () => ({ shots: { "HF-05": 9 }, clips: {} }),
  });
  await ops.drop("TC-01");
  assert.deepEqual(t.store.state.director.dropped, [{ lineId: "2", line: "I went to the rock.", lineIndex: 3, at: 5000 }]);
  assert.equal(t.store.state.removed, undefined);
  calls.length = 0;
  await ops.shotForLine({ op: "shotForLine", lineId: "2" });
  assert.deepEqual(calls[0], ["addShotForLine", { lineId: "2", line: "I went to the rock.", lineIndex: 3, scriptText: "S" }]);
});

test("a tool the user switched by hand is their: markTool records it and take never switches it back", async () => {
  const t = await setup((d) => { d.assets = [shot({ tool: "higgsfield" })]; });
  const { ops, calls } = opsFor(t, { setTool: async () => {}, startTake: async () => {} });
  await ops.markTool("HF-01");
  assert.deepEqual(t.store.state.director.toolBy, { "HF-01": "jon" });
  await ops.take({ op: "take", id: "HF-01", tool: "higgsfield" });
  assert.deepEqual(calls, [["startTake", "HF-01"]]);
  await assert.rejects(ops.take({ op: "take", id: "HF-01", tool: "comfyui" }), { message: "HF-01 is set to Higgsfield by you, so Claude leaves it." });
  assert.deepEqual(calls, [["startTake", "HF-01"]]);
});

// Taken over while briefly unseen: this computer's copy still says it runs the film. chargeRedo and markTool read
// the film again first, then refuse, writing nothing (R16).
test("a taken-over computer's chargeRedo and markTool refuse after reading the film again", async () => {
  for (const press of [(ops) => ops.chargeRedo("HF-01"), (ops) => ops.markTool("HF-01")]) {
    const t = await setup((d) => {
      d.assets = [shot()];
      Object.assign(d.director, { ceiling: 50, estimates: { shots: { "HF-01": 5 }, clips: {} } });
    });
    const laptop = await openFilm(t.host, DIR);
    await laptop.update((d) => { d.director.runner = "LAPTOP"; d.director.spent = 33; });
    const disk = () => t.host.fs.read(DIR + "\\studio\\state.json", "utf8");
    const before = await disk();
    const { ops } = opsFor(t, {}, { computer: ME });
    await assert.rejects(press(ops), { message: "Claude is running this film on LAPTOP." });
    assert.equal(await disk(), before);
    assert.equal(t.store.state.director.spent, 33);
  }
});
