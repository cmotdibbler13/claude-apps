import { test } from "node:test";
import assert from "node:assert/strict";
import { nextMove, startDirector, stepStatus, DIRECTOR_STEPS, moveLabel } from "../js/director/plan.js";

// ---- builders ----
const take = (n, o = {}) => ({ n, tool: "comfyui", status: "done", file: `t${n}.mp4`, at: n, ...o });
const shot = (o = {}) => ({ id: "HF-01", kind: "broll", line: "The lighthouse stood alone on the rock.", lineIndex: 0, desc: "A lighthouse", tool: "comfyui", takes: [], chosen: 0, approved: false, ...o });
const scoreTake = (n, o = {}) => ({ n, source: "elevenlabs", status: "done", file: `score_t${n}.mp3`, at: n, ...o });
const clip = (o = {}) => ({ id: "TC-01", kind: "presenter", tool: "higgsfield", lineId: "05", line: "I came here to see it for myself.", lineIndex: 4, desc: "On camera", takes: [], chosen: 0, approved: false, ...o });
const sfx = (o = {}) => ({ id: "SFX-01", cue: "Waves", source: "stableaudio", takes: [], chosen: null, approved: false, ...o });

const view = (o = {}) => ({
  hasLineScript: true, joinStale: false, transcript: { sentences: [{ sentence: "05", start: 10, end: 13 }] },
  comfy: { broll: true, t2i: true, i2v: true }, canSeePictures: true, scoreCost: 5, sfxCost: {},
  busyIds: new Set(), part2InFlight: false, ...o,
});

const director = (o = {}) => ({ ...startDirector({}, { runner: "DESKTOP-1", now: 1000 }), ...o });

// A film with everything before Stop 1 done: shot list, music, join, two scores (take 1 approved), fit, mix,
// the preview of take 2, the library check and the estimates.
function film({ assets = [shot()], presenter, sfxItems = [], dir = {} } = {}) {
  const state = {
    assets,
    audio: { score: { id: "SCORE", takes: [scoreTake(1), scoreTake(2)], chosen: 1, approved: true, est: { credits: 5 } }, sfx: sfxItems },
    mix: {
      voiceover: { id: "VOICEOVER", status: "done", at: 100, startedAt: 90, wav: "vo.wav", csv: "vo.csv", takes: [{ n: 1, status: "done" }] },
      fit: { id: "FIT", status: "done", at: 200, file: "fit.wav", fromVoiceoverAt: 100, fromScoreTake: 1, takes: [{ n: 1, status: "done" }] },
      mix: { id: "MIX", status: "done", at: 300, fromFitAt: 200, fromVoiceoverAt: 100, fromSfx: [], takes: [{ n: 1, status: "done" }] },
    },
    director: director({
      picks: { SCORE: { n: 1, runnerUp: 2, reason: "Fits the length", goodEnough: true, by: "claude", at: 50 } },
      previews: { 2: "preview_t2.wav" },
      library: Object.fromEntries(assets.filter((a) => a.kind === "broll" || a.kind === "lineart").map((a) => [a.id, { match: null, reason: "Nothing like it" }])),
      estimatesAt: 400,
      estimates: { shots: Object.fromEntries(assets.map((a) => [a.id, 20])), clips: {} },
      ...dir,
    }),
  };
  if (presenter) state.presenter = presenter;
  return state;
}
// After Stop 1: the user approved the mix and the ceiling.
const afterStop1 = (opts = {}) => {
  const s = film(opts);
  s.director = { ...s.director, done: { ...s.director.done, mix: 500 }, ceiling: 100, ...(opts.dir ?? {}) };
  s.mix.mix.approved = true; // approved at Stop 1
  return s;
};

// ---- before Stop 1 ----
test("first move is the shot list", () => {
  const s = { assets: [], director: director() };
  assert.deepEqual(nextMove(s, view()), { op: "planShots" });
});

test("music is planned after the shot list", () => {
  const s = { assets: [shot()], director: director() };
  assert.deepEqual(nextMove(s, view()), { op: "planMusic" });
});

test("waits for the join", () => {
  const s = film();
  s.mix.voiceover = { id: "VOICEOVER", status: "running", takes: [{ n: 1, status: "running" }] };
  const m = nextMove(s, view());
  assert.equal(typeof m.wait, "string");
  assert.equal(m.op, undefined);
});

test("joins when never joined, and again when the join is out of date", () => {
  const s = film();
  delete s.mix;
  assert.deepEqual(nextMove(s, view()), { op: "join" });
  assert.deepEqual(nextMove(film(), view({ joinStale: true })), { op: "join" });
});

test("no line script waits for the user instead of joining", () => {
  const s = film();
  delete s.mix;
  const m = nextMove(s, view({ hasLineScript: false }));
  assert.match(m.wait, /line script/i);
});

test("two scores then pick", () => {
  const s = film();
  s.audio.score = { id: "SCORE", takes: [], chosen: null, approved: false, est: null };
  s.director.picks = {};
  assert.deepEqual(nextMove(s, view({ scoreCost: null })), { op: "scoreCost" });
  assert.deepEqual(nextMove(s, view({ scoreCost: 5 })), { op: "scoreTakes" });
  s.audio.score.est = { credits: 5 };
  assert.deepEqual(nextMove(s, view({ scoreCost: null })), { op: "scoreTakes" });
  s.audio.score.takes = [scoreTake(1), scoreTake(2)];
  s.audio.score.chosen = 2;
  assert.deepEqual(nextMove(s, view()), { op: "pickScore" });
});

test("both scores failed waits for the user, never makes more", () => {
  const s = film();
  s.audio.score = { id: "SCORE", takes: [scoreTake(1, { status: "failed" }), scoreTake(2, { status: "failed" })], chosen: 2, approved: false };
  s.director.picks = {};
  const m = nextMove(s, view());
  assert.equal(typeof m.wait, "string");
});

test("fit, then mix, then previews of the other scores", () => {
  let s = film();
  delete s.mix.fit; delete s.mix.mix;
  assert.deepEqual(nextMove(s, view()), { op: "fit" });
  s = film();
  delete s.mix.mix;
  assert.deepEqual(nextMove(s, view()), { op: "mix" });
  s = film();
  s.director.previews = {};
  assert.deepEqual(nextMove(s, view()), { op: "previews" });
});

test("a fit made from another score take is fitted again", () => {
  const s = film();
  s.mix.fit.fromScoreTake = 2;
  assert.deepEqual(nextMove(s, view()), { op: "fit" });
});

test("a failed mix waits for the user rather than running again", () => {
  const s = film();
  s.mix.mix = { id: "MIX", status: "failed", error: "ffmpeg stopped", fromFitAt: 200, takes: [{ n: 1, status: "failed" }] };
  const m = nextMove(s, view());
  assert.match(m.wait, /ffmpeg stopped/);
});

test("look and portraits only when there are clips", () => {
  const s = film({ assets: [shot(), clip()] });
  s.director.estimates.clips = { "TC-01": 30 };
  assert.deepEqual(nextMove(s, view()), { op: "suggestLook" });
  s.presenter = { look: { outfit: "a navy jacket", set: "a reading room", at: 1 } };
  assert.deepEqual(nextMove(s, view()), { op: "portraits" });
  s.presenter.portraits = { id: "PORTRAIT", takes: [take(1, { tool: "higgsfield" }), take(2, { tool: "higgsfield" })] };
  assert.deepEqual(nextMove(s, view()), { stop: "mix" });
  // No clips: straight from the previews to Stop 1, no look.
  assert.deepEqual(nextMove(film(), view()), { stop: "mix" });
});

test("library check per picture shot, then estimates, then Stop 1", () => {
  const s = film({ assets: [shot(), shot({ id: "HF-02", kind: "lineart", lineIndex: 1, line: "Then the light went out." })] });
  s.director.library = {};
  s.director.estimatesAt = null;
  assert.deepEqual(nextMove(s, view()), { op: "library", id: "HF-01" });
  s.director.library["HF-01"] = { match: null, reason: "none" };
  assert.deepEqual(nextMove(s, view()), { op: "library", id: "HF-02" });
  s.director.library["HF-02"] = { match: null, reason: "none" };
  assert.deepEqual(nextMove(s, view()), { op: "estimate" });
  s.director.estimatesAt = 400;
  assert.deepEqual(nextMove(s, view()), { stop: "mix" });
});

test("stop 1 waits for the user", () => {
  const s = film();
  assert.deepEqual(nextMove(s, view()), { stop: "mix" });
});

// ---- pictures ----
test("comfy first, two attempts", () => {
  const s = afterStop1();
  assert.deepEqual(nextMove(s, view()), { op: "take", id: "HF-01", tool: "comfyui", paid: false, cost: 0 });
  s.assets[0].takes = [take(1, { status: "failed", file: undefined })];
  assert.deepEqual(nextMove(s, view()), { op: "take", id: "HF-01", tool: "comfyui", paid: false, cost: 0 });
  s.assets[0].takes = [take(1), take(2)];
  assert.deepEqual(nextMove(s, view()), { op: "pick", id: "HF-01" });
});

test("a good enough ComfyUI pick finishes the shot", () => {
  const s = afterStop1();
  s.assets[0].takes = [take(1), take(2)];
  s.director.picks["HF-01"] = { n: 2, runnerUp: 1, reason: "Sharper", goodEnough: true, by: "claude", at: 10 };
  assert.deepEqual(nextMove(s, view()), { stop: "sheet" });
});

test("falls back to Higgsfield when not good enough", () => {
  const s = afterStop1();
  s.assets[0].takes = [take(1), take(2)];
  s.director.picks["HF-01"] = { n: 2, runnerUp: 1, reason: "Both blurred", goodEnough: false, by: "claude", at: 10 };
  assert.deepEqual(nextMove(s, view()), { op: "take", id: "HF-01", tool: "higgsfield", paid: true, cost: 20 });
  // After two Higgsfield attempts: one pick across all the done takes, then done.
  s.assets[0].takes.push(take(3, { tool: "higgsfield", at: 20 }), take(4, { tool: "higgsfield", status: "failed", at: 21 }));
  assert.deepEqual(nextMove(s, view()), { op: "pick", id: "HF-01" });
  s.director.picks["HF-01"] = { n: 3, runnerUp: 2, reason: "Clean", goodEnough: false, by: "claude", at: 30 };
  assert.deepEqual(nextMove(s, view()), { stop: "sheet" });
});

test("over ceiling stops", () => {
  const s = afterStop1({ dir: { spent: 90 } });
  s.assets[0].takes = [take(1), take(2)];
  s.director.picks["HF-01"] = { n: 2, runnerUp: 1, reason: "x", goodEnough: false, by: "claude", at: 10 };
  assert.deepEqual(nextMove(s, view()), { stop: "ceiling", need: 10 });
});

for (const [name, dir] of [["null", { ceiling: null }], ["NaN", { ceiling: NaN }], ["non-finite spent", { spent: NaN }]]) {
  test(`a ${name} ceiling never lets a paid move through`, () => {
    const s = afterStop1({ dir });
    s.assets[0].takes = [take(1), take(2)];
    s.director.picks["HF-01"] = { n: 2, runnerUp: 1, reason: "x", goodEnough: false, by: "claude", at: 10 };
    assert.deepEqual(nextMove(s, view()), { stop: "ceiling", need: 20 });
  });
}

test("unknown cost stops", () => {
  const s = afterStop1();
  s.director.estimates.shots["HF-01"] = null;
  s.assets[0].takes = [take(1), take(2)];
  s.director.picks["HF-01"] = { n: 2, runnerUp: 1, reason: "x", goodEnough: false, by: "claude", at: 10 };
  assert.deepEqual(nextMove(s, view()), { stop: "ceiling", need: null, id: "HF-01" });
});

test("The user's choice wins", () => {
  const s = afterStop1();
  s.assets[0].takes = [take(1), take(2), take(3, { at: 99 })];
  s.assets[0].chosen = 1;
  s.director.picks["HF-01"] = { n: 1, runnerUp: null, reason: "The user chose it", goodEnough: true, by: "jon", at: 5 };
  assert.deepEqual(nextMove(s, view()), { stop: "sheet" });
  // Even a "not good enough" record by the user never leads to a Higgsfield take.
  s.director.picks["HF-01"].goodEnough = false;
  assert.deepEqual(nextMove(s, view()), { stop: "sheet" });
});

test("a newer take after Claude's pick is picked again", () => {
  const s = afterStop1();
  s.assets[0].takes = [take(1), take(2, { at: 20 })];
  s.director.picks["HF-01"] = { n: 1, runnerUp: null, reason: "x", goodEnough: true, by: "claude", at: 10 };
  assert.deepEqual(nextMove(s, view()), { op: "pick", id: "HF-01" });
});

test("resumes without repeating", () => {
  // Score takes queued: wait, never a second batch.
  const s = film();
  s.audio.score = { id: "SCORE", takes: [scoreTake(1, { status: "queued" }), scoreTake(2, { status: "queued" })], chosen: 2, approved: false };
  s.director.picks = {};
  assert.equal(typeof nextMove(s, view()).wait, "string");
  // Portraits running: wait, never a second pair.
  const p = film({ assets: [shot(), clip()] });
  p.presenter = { look: { outfit: "o", set: "s", at: 1 }, portraits: { id: "PORTRAIT", takes: [take(1, { status: "running" }), take(2, { status: "running" })] } };
  assert.equal(typeof nextMove(p, view()).wait, "string");
  // A picture take in progress (or about to start, in busyIds): wait for it.
  const q = afterStop1();
  q.assets[0].takes = [take(1, { status: "running" })];
  assert.match(nextMove(q, view()).wait, /HF-01/);
  const r = afterStop1();
  assert.match(nextMove(r, view({ busyIds: new Set(["HF-01"]) })).wait, /HF-01/);
});

test("one ComfyUI move at a time, other lanes carry on", () => {
  const a = shot();
  const b = shot({ id: "HF-02", lineIndex: 1, line: "Then the light went out." });
  const c = shot({ id: "HF-03", lineIndex: 2, line: "No one came for a week.", takes: [take(1), take(2)] });
  const s = afterStop1({ assets: [a, b, c] });
  s.assets[0].takes = [take(1, { status: "running" })];
  s.director.picks["HF-03"] = { n: 1, runnerUp: 2, reason: "x", goodEnough: false, by: "claude", at: 10 };
  // HF-02 would be a ComfyUI take: same lane as the running one, so skipped. HF-03 goes to Higgsfield.
  assert.deepEqual(nextMove(s, view()), { op: "take", id: "HF-03", tool: "higgsfield", paid: true, cost: 20 });
  // With nothing for another lane, wait for HF-01.
  delete s.director.picks["HF-03"];
  s.director.picks["HF-03"] = { n: 1, runnerUp: 2, reason: "x", goodEnough: true, by: "claude", at: 10 };
  assert.match(nextMove(s, view()).wait, /HF-01/);
});

test("lineart without a drawing workflow goes to Higgsfield", () => {
  const s = afterStop1({ assets: [shot({ kind: "lineart", tool: "higgsfield" })] });
  assert.deepEqual(nextMove(s, view({ comfy: { broll: true, t2i: false, i2v: true } })), { op: "take", id: "HF-01", tool: "higgsfield", paid: true, cost: 20 });
  assert.deepEqual(nextMove(s, view()), { op: "take", id: "HF-01", tool: "comfyui", paid: false, cost: 0 });
});

test("a library match is used, not remade", () => {
  const s = afterStop1();
  s.director.library["HF-01"] = { match: { id: "BR-12", file: "S:\\lib\\BR-12.mp4", description: "A lighthouse" }, reason: "Same rock" };
  assert.deepEqual(nextMove(s, view()), { op: "useLibrary", id: "HF-01" });
  s.assets[0].takes = [take(1, { tool: "library", file: "S:\\lib\\BR-12.mp4", at: 600 })];
  s.assets[0].chosen = 1;
  s.director.picks["HF-01"] = { n: 1, runnerUp: null, reason: "From the library", goodEnough: true, by: "claude", at: 600 };
  assert.deepEqual(nextMove(s, view()), { stop: "sheet" });
  // Even with no ComfyUI workflow and no pick yet, a library take is never followed by made takes.
  delete s.director.picks["HF-01"];
  assert.deepEqual(nextMove(s, view({ comfy: { broll: false, t2i: false, i2v: false } })), { stop: "sheet" });
});

test("after Stop 2 the mix is remade and approved", () => {
  const s = afterStop1({ sfxItems: [sfx({ approved: true, chosen: 1, takes: [{ n: 1, source: "stableaudio", status: "done", file: "w.wav" }] })] });
  s.assets[0].takes = [take(1), take(2)];
  s.director.picks["HF-01"] = { n: 2, runnerUp: 1, reason: "x", goodEnough: true, by: "claude", at: 10 };
  // The approved sound effect makes the Stop 1 mix out of date, but the director only remakes it after Stop 2.
  assert.deepEqual(nextMove(s, view()), { stop: "sheet" });
  s.director.done.sheet = 600;
  assert.deepEqual(nextMove(s, view()), { op: "mix" });
  s.mix.mix = { id: "MIX", status: "running", fromFitAt: 200, takes: [{ n: 1, status: "running" }] };
  assert.equal(typeof nextMove(s, view()).wait, "string");
  s.mix.mix = { id: "MIX", status: "done", at: 650, fromFitAt: 200, fromVoiceoverAt: 100, approved: false,
    fromSfx: [{ id: "SFX-01", take: 1, file: "w.wav", startS: null, loop: false, meanDb: null }], takes: [{ n: 1, status: "done" }] };
  assert.deepEqual(nextMove(s, view()), { op: "approveMix" });
  s.mix.mix.approved = true;
  const m = nextMove(s, view());
  assert.ok(m.op !== "mix" && m.op !== "approveMix");
  assert.equal(Object.fromEntries(stepStatus(s, view()).map((x) => [x.key, x.status])).remix, "done");
});

test("no take at all after every attempt is left for Stop 2", () => {
  const s = afterStop1();
  s.assets[0].takes = [take(1, { status: "failed" }), take(2, { status: "failed" }), take(3, { tool: "higgsfield", status: "failed" }), take(4, { tool: "higgsfield", status: "failed" })];
  assert.deepEqual(nextMove(s, view()), { stop: "sheet" });
});

test("blender waits for its drawing, then one take", () => {
  const drawing = shot({ kind: "lineart", takes: [take(1, { file: "d1.png" }), take(2, { file: "d2.png" })], chosen: 2 });
  const b = { id: "HF-02", kind: "blender", tool: "blender", sourceId: "HF-01", line: drawing.line, lineIndex: 0, desc: "3D", takes: [], chosen: 0, approved: false };
  const s = afterStop1({ assets: [drawing, b] });
  // Drawing not picked yet: pick it first.
  assert.deepEqual(nextMove(s, view()), { op: "pick", id: "HF-01" });
  s.director.picks["HF-01"] = { n: 2, runnerUp: 1, reason: "x", goodEnough: true, by: "claude", at: 10 };
  assert.deepEqual(nextMove(s, view()), { op: "approveSource", id: "HF-01" });
  s.assets[0].approved = true;
  assert.deepEqual(nextMove(s, view()), { op: "take", id: "HF-02", tool: "blender", paid: false, cost: 0 });
  s.assets[1].takes = [take(1, { tool: "blender", status: "failed" })];
  assert.deepEqual(nextMove(s, view()), { stop: "sheet" });
});

test("animated waits for its drawing too, and has no Higgsfield fallback", () => {
  const drawing = shot({ kind: "lineart", takes: [take(1, { file: "d1.png" }), take(2, { file: "d2.png" })], chosen: 2 });
  const an = { id: "HF-02", kind: "animated", tool: "comfyui", sourceId: "HF-01", line: drawing.line, lineIndex: 0, desc: "Animated", takes: [], chosen: 0, approved: false };
  const s = afterStop1({ assets: [drawing, an] });
  s.director.picks["HF-01"] = { n: 2, runnerUp: 1, reason: "x", goodEnough: true, by: "claude", at: 10 };
  assert.deepEqual(nextMove(s, view()), { op: "approveSource", id: "HF-01" });
  s.assets[0].approved = true;
  assert.deepEqual(nextMove(s, view()), { op: "take", id: "HF-02", tool: "comfyui", paid: false, cost: 0 });
  s.assets[1].takes = [take(1, { at: 20 }), take(2, { at: 21 })];
  s.director.picks["HF-02"] = { n: 1, runnerUp: 2, reason: "x", goodEnough: false, by: "claude", at: 30 };
  assert.deepEqual(nextMove(s, view()), { stop: "sheet" });
  // No animation workflow: left for Stop 2.
  s.assets[1].takes = [];
  delete s.director.picks["HF-02"];
  assert.deepEqual(nextMove(s, view({ comfy: { broll: true, t2i: true, i2v: false } })), { stop: "sheet" });
});

test("sound effects: Stable Audio, then ElevenLabs", () => {
  const s = afterStop1({ sfxItems: [sfx()] });
  s.assets[0].takes = [take(1), take(2)];
  s.director.picks["HF-01"] = { n: 2, runnerUp: 1, reason: "x", goodEnough: true, by: "claude", at: 10 };
  assert.deepEqual(nextMove(s, view()), { op: "sfxTake", id: "SFX-01" });
  s.audio.sfx[0].takes = [{ n: 1, source: "stableaudio", status: "failed" }];
  assert.deepEqual(nextMove(s, view({ sfxCost: { "SFX-01": 4 } })), { op: "sfxFallback", id: "SFX-01", cost: 4 });
  s.audio.sfx[0].takes = [{ n: 1, source: "stableaudio", status: "done", file: "w.wav", quiet: true }];
  assert.deepEqual(nextMove(s, view({ sfxCost: { "SFX-01": 4 } })), { op: "sfxFallback", id: "SFX-01", cost: 4 });
  assert.deepEqual(nextMove(s, view()), { stop: "ceiling", need: null, id: "SFX-01" });
  s.audio.sfx[0].takes.push({ n: 2, source: "elevenlabs", status: "failed" });
  assert.deepEqual(nextMove(s, view()), { stop: "sheet" });
  s.audio.sfx[0].takes = [{ n: 1, source: "stableaudio", status: "done", file: "w.wav", quiet: false }];
  assert.deepEqual(nextMove(s, view()), { stop: "sheet" });
});

// ---- on camera ----
function onCamFilm() {
  const s = afterStop1({ assets: [shot({ takes: [take(1), take(2)] }), clip()] });
  s.presenter = { look: { outfit: "o", set: "s", at: 1 }, portraits: { id: "PORTRAIT", takes: [take(1), take(2)], chosen: 1, approved: true }, portrait: { n: 1, hfId: "hf-1", file: "p.png" } };
  s.director.picks["HF-01"] = { n: 2, runnerUp: 1, reason: "x", goodEnough: true, by: "claude", at: 10 };
  s.director.estimates.clips = { "TC-01": 30 };
  return s;
}

test("on camera after Stop 2", () => {
  const s = onCamFilm();
  assert.deepEqual(nextMove(s, view()), { stop: "sheet" });
  s.director.done.sheet = 600;
  assert.deepEqual(nextMove(s, view()), { op: "clipTake", id: "TC-01", cost: 30 });
  s.assets[1].takes = [take(1, { tool: "higgsfield", status: "running" })];
  assert.equal(typeof nextMove(s, view()).wait, "string");
  s.assets[1].takes = [take(1, { tool: "higgsfield" })];
  assert.deepEqual(nextMove(s, view()), { op: "clipCheck" });
  s.director.clipCheckedAt = 700;
  assert.deepEqual(nextMove(s, view()), { stop: "oncam" });
});

test("a clip over the ceiling stops", () => {
  const s = onCamFilm();
  s.director.done.sheet = 600;
  s.director.spent = 80;
  assert.deepEqual(nextMove(s, view()), { stop: "ceiling", need: 10 });
});

test("a dropped line gets a shot, its pictures, then the mini contact sheet", () => {
  const s = onCamFilm();
  s.director.done.sheet = 600;
  s.director.clipCheckedAt = 700;
  // The user drops TC-01 at Stop 3: it leaves the assets for state.removed, then they approve on camera.
  const [, c] = s.assets;
  s.assets = [s.assets[0]];
  s.removed = [{ ...c, takes: [take(1, { tool: "higgsfield" })], removedAt: 800 }];
  s.director.done.oncam = 900;
  assert.deepEqual(nextMove(s, view()), { op: "shotForLine", lineId: "05" });
  s.assets.push(shot({ id: "HF-02", line: c.line, lineIndex: 4 }));
  s.director.library["HF-02"] = { match: null, reason: "none" };
  s.director.sheetOnly = ["HF-02"];
  assert.deepEqual(nextMove(s, view()), { op: "take", id: "HF-02", tool: "comfyui", paid: false, cost: 0 });
  s.assets[1].takes = [take(1, { at: 950 }), take(2, { at: 951 })];
  s.director.picks["HF-02"] = { n: 1, runnerUp: 2, reason: "x", goodEnough: true, by: "claude", at: 960 };
  assert.deepEqual(nextMove(s, view()), { stop: "sheet" });
  s.director.done.sheet = 1000;
  const m = nextMove(s, view());
  assert.equal(m.stop, undefined);
  assert.match(m.wait, /still to approve/);
});

test("part 2, then done", () => {
  const s = onCamFilm();
  for (const a of s.assets) a.approved = true;
  s.audio.score.approved = true;
  s.mix.mix.approved = true;
  s.assets[1].takes = [take(1, { tool: "higgsfield" })];
  s.assets[1].chosen = 1;
  s.director.done = { mix: 500, sheet: 600, oncam: 900, part2: null };
  s.director.clipCheckedAt = 700;
  assert.deepEqual(nextMove(s, view()), { op: "part2" });
  assert.equal(typeof nextMove(s, view({ part2InFlight: true })).wait, "string");
  s.director.done.part2 = 1100;
  assert.deepEqual(nextMove(s, view()), { done: true });
});

test("part 2 waits for what is still to approve", () => {
  const s = onCamFilm();
  s.director.done = { mix: 500, sheet: 600, oncam: 900, part2: null };
  s.director.clipCheckedAt = 700;
  s.assets[1].takes = [take(1, { tool: "higgsfield" })];
  assert.match(nextMove(s, view()).wait, /still to approve/);
});

// ---- on, off, status ----
test("paused is idle", () => {
  const s = film();
  s.director.paused = true;
  assert.deepEqual(nextMove(s, view()), { idle: true });
  assert.deepEqual(nextMove({ assets: [] }, view()), { idle: true });
  assert.deepEqual(nextMove({ assets: [], director: director({ on: false }) }, view()), { idle: true });
});

test("startDirector gives a fresh director and keeps the user's own picks", () => {
  const d = startDirector({ director: { picks: { "HF-01": { n: 1, by: "jon" }, "HF-02": { n: 2, by: "claude" } }, spent: 40 } }, { runner: "DESKTOP-1", now: 1234 });
  assert.equal(d.on, true);
  assert.equal(d.paused, false);
  assert.equal(d.runner, "DESKTOP-1");
  assert.equal(d.startedAt, 1234);
  assert.equal(d.spent, 0);
  assert.equal(d.stop, null);
  assert.deepEqual(d.done, { mix: null, sheet: null, oncam: null, part2: null });
  assert.deepEqual(d.estimates, { shots: {}, clips: {} });
  assert.deepEqual(d.picks, { "HF-01": { n: 1, by: "jon" } });
  assert.deepEqual(d.library, {});
  assert.deepEqual(d.previews, {});
  assert.deepEqual(d.autoApproved, []);
  assert.equal(d.sheetOnly, null);
  assert.equal(d.error, null);
  assert.equal(d.clipCheckedAt, null);
  assert.equal(d.estimatesAt, null);
});

test("stepStatus marks done steps, the current one and the rest", () => {
  const s = film();
  const steps = stepStatus(s, view());
  assert.ok(steps.every((x) => DIRECTOR_STEPS.some((d) => d.key === x.key && d.label === x.label)));
  const by = Object.fromEntries(steps.map((x) => [x.key, x.status]));
  assert.equal(by.shots, "done");
  assert.equal(by.mix, "done");
  assert.equal(by.stop1, "waiting");
  assert.equal(by.pictures, "todo");
  assert.equal(by.part2, "todo");
  // No clips: no on-camera steps listed.
  assert.ok(!steps.some((x) => x.key === "look" || x.key === "clips" || x.key === "stop3"));
  const r = afterStop1();
  r.assets[0].takes = [take(1, { status: "running" })];
  assert.equal(Object.fromEntries(stepStatus(r, view()).map((x) => [x.key, x.status])).pictures, "running");
});

// ---- review fixes ----
test("a derived version whose drawing is not a walked picture is left for Stop 2", () => {
  const an = (o) => ({ id: "HF-02", kind: "animated", tool: "comfyui", sourceId: "HF-01", line: "Then the light went out.", lineIndex: 1, desc: "Animated", takes: [], chosen: 0, approved: false, ...o });
  const bl = { id: "HF-03", kind: "blender", tool: "blender", sourceId: "HF-01", line: "Then the light went out.", lineIndex: 1, desc: "3D", takes: [], chosen: 0, approved: false };
  // The drawing sits on a line the user says to camera (excluded from the pictures).
  const drawing = shot({ kind: "lineart", line: "I came here to see it for myself.", takes: [take(1, { file: "d1.png" })], chosen: 1 });
  const s = afterStop1({ assets: [drawing, an(), bl, clip()] });
  s.presenter = { look: { outfit: "o", set: "s", at: 1 }, portraits: { id: "PORTRAIT", takes: [take(1), take(2)] } };
  assert.deepEqual(nextMove(s, view()), { stop: "sheet" });
  // The drawing was removed from the review: never approveSource on it.
  const r = afterStop1({ assets: [shot({ kind: "lineart", removedAt: 50, takes: [take(1, { file: "d1.png" })], chosen: 1 }), an()] });
  r.director.picks["HF-01"] = { n: 1, runnerUp: null, reason: "x", goodEnough: true, by: "claude", at: 10 };
  assert.deepEqual(nextMove(r, view()), { stop: "sheet" });
});

test("a clip waits while the transcript is from an earlier join", () => {
  const s = onCamFilm();
  s.director.done.sheet = 600;
  const m = nextMove(s, view({ transcriptAt: 99 }));
  assert.match(m.wait, /Join the voiceover first/);
  assert.deepEqual(nextMove(s, view({ transcriptAt: 100 })), { op: "clipTake", id: "TC-01", cost: 30 });
});

test("no score: no score pick, fit or mix", () => {
  const s = film({ sfxItems: [sfx()] });
  delete s.audio.score;
  delete s.mix.fit; delete s.mix.mix;
  s.director.picks = {};
  assert.deepEqual(nextMove(s, view()), { stop: "mix" });
  const a = afterStop1({ sfxItems: [sfx({ approved: true })] });
  delete a.audio.score;
  delete a.mix.fit; delete a.mix.mix;
  a.director.done.sheet = 600;
  const m = nextMove(a, view());
  assert.ok(m.op !== "mix" && m.op !== "approveMix" && m.op !== "fit");
});

test("previews made from an earlier join are made again", () => {
  const s = film({ dir: { previewsFor: 100 } });
  assert.notDeepEqual(nextMove(s, view()), { op: "previews" });
  s.director.previewsFor = 50; // the voiceover was joined again since (its at is 100)
  assert.deepEqual(nextMove(s, view()), { op: "previews" });
});

test("a ceiling stop holds until it is raised or carried on from", () => {
  const s = afterStop1({ dir: { stop: "ceiling", raiseNeed: 15, done: { mix: 500, sheet: null, oncam: null, part2: null } } });
  s.assets[0].takes = [{ n: 1, tool: "comfyui", status: "done", at: 1 }];
  assert.deepEqual(nextMove(s, view()), { stop: "ceiling", need: 15 });
  s.director.raiseNeed = null;
  assert.deepEqual(nextMove(s, view()), { stop: "ceiling", need: null });
  s.director.stop = null;
  assert.notDeepEqual(nextMove(s, view()).stop, "ceiling");
});

// ---- final review fixes ----
test("a shot with no estimate has its cost asked first; a clip too", () => {
  const s = afterStop1();
  delete s.director.estimates.shots["HF-01"];
  s.assets[0].takes = [take(1), take(2)];
  s.director.picks["HF-01"] = { n: 2, runnerUp: 1, reason: "x", goodEnough: false, by: "claude", at: 10 };
  assert.deepEqual(nextMove(s, view()), { op: "estimateOne", id: "HF-01" });
  s.director.estimates.shots["HF-01"] = 20;
  assert.deepEqual(nextMove(s, view()), { op: "take", id: "HF-01", tool: "higgsfield", paid: true, cost: 20 });

  const c = onCamFilm();
  c.director.done.sheet = 600;
  c.director.estimates.clips = {};
  assert.deepEqual(nextMove(c, view({ transcriptAt: 100 })), { op: "estimateOne", id: "TC-01" });
});

test("a shot skipped at an unknown cost is left for Stop 2", () => {
  const s = afterStop1({ dir: { skipped: { "HF-01": 9 } } });
  s.director.estimates.shots["HF-01"] = null;
  s.assets[0].takes = [take(1), take(2)];
  s.director.picks["HF-01"] = { n: 2, runnerUp: 1, reason: "x", goodEnough: false, by: "claude", at: 10 };
  assert.deepEqual(nextMove(s, view()), { stop: "sheet" });
});

test("a held ceiling stop names what it waits on", () => {
  const s = afterStop1({ dir: { stop: "ceiling", raiseNeed: null, raiseFor: "HF-01" } });
  assert.deepEqual(nextMove(s, view()), { stop: "ceiling", need: null, id: "HF-01" });
});

test("a the user-picked shot whose new take is running is waited for, not settled", () => {
  const s = afterStop1();
  s.assets[0].takes = [take(1), take(2), take(3, { tool: "higgsfield", status: "running", at: 40 })];
  s.assets[0].chosen = 3;
  s.director.picks["HF-01"] = { n: null, runnerUp: null, reason: null, goodEnough: true, by: "jon", at: 40 };
  assert.equal(nextMove(s, view()).wait, "Waiting for HF-01 take 3");
  s.assets[0].takes[2].status = "done";
  assert.deepEqual(nextMove(s, view()), { stop: "sheet" });
});

test("a clip the user redid at Stop 3 is waited for, then checked again before Stop 3", () => {
  const c = afterStop1({ assets: [clip({ chosen: 2, takes: [take(1, { tool: "higgsfield", at: 10 }), take(2, { tool: "higgsfield", status: "queued", at: 700 })] })],
    presenter: { look: { outfit: "a", set: "b" }, portraits: { takes: [take(1), take(2)], chosen: 1, approved: true } },
    dir: { done: { mix: 500, sheet: 600, oncam: null, part2: null }, clipCheckedAt: 650, picks: { "TC-01": { n: null, by: "jon", at: 700 } } } });
  c.mix.mix.fromSfx = [];
  assert.match(nextMove(c, view()).wait ?? "", /TC-01 take 2/);
  c.assets[0].takes[1].status = "done";
  assert.deepEqual(nextMove(c, view()), { op: "clipCheck" });
  c.director.clipCheckedAt = 800;
  assert.deepEqual(nextMove(c, view()), { stop: "oncam" });
});

test("a tool the user chose by hand is kept", () => {
  // The user switched HF-01 to Higgsfield: no ComfyUI takes, straight to a paid one.
  const s = afterStop1({ dir: { toolBy: { "HF-01": "jon" } } });
  s.assets[0].tool = "higgsfield";
  assert.deepEqual(nextMove(s, view()), { op: "take", id: "HF-01", tool: "higgsfield", paid: true, cost: 20 });
  // The user kept it on ComfyUI: two ComfyUI takes and a pick, never a Higgsfield fallback.
  const t = afterStop1({ dir: { toolBy: { "HF-01": "jon" } } });
  t.assets[0].takes = [take(1), take(2)];
  t.director.picks["HF-01"] = { n: 2, runnerUp: 1, reason: "x", goodEnough: false, by: "claude", at: 10 };
  assert.deepEqual(nextMove(t, view()), { stop: "sheet" });
  assert.deepEqual(startDirector({ director: { toolBy: { "HF-01": "jon" } } }, { runner: "X", now: 1 }).toolBy, { "HF-01": "jon" });
});

test("a dropped clip with no takes gets a shot for its line", () => {
  const s = afterStop1({ presenter: { look: { outfit: "a", set: "b" }, portraits: { takes: [take(1), take(2)], chosen: 1, approved: true }, lines: [] },
    dir: { done: { mix: 500, sheet: 600, oncam: 700, part2: null }, clipCheckedAt: 650,
      dropped: [{ lineId: "05", line: "I came here to see it for myself.", lineIndex: 4, at: 690 }] } });
  s.assets[0].takes = [take(1), take(2)];
  s.assets[0].approved = true;
  s.mix.mix.fromSfx = [];
  assert.deepEqual(nextMove(s, view()), { op: "shotForLine", lineId: "05" });
});

test("moves are named by their step", () => {
  assert.equal(moveLabel({ op: "planShots" }), "Shot list");
  assert.equal(moveLabel({ op: "take", id: "HF-07" }), "Pictures and sound effects (HF-07)");
  assert.equal(moveLabel("approveSheet"), "Stop 2: the contact sheet");
  assert.equal(moveLabel({ op: "nonsense" }), "that step");
});
