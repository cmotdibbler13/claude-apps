// The director's step machine: from a film's saved state, the one next thing to do. Pure: no I/O, no clock.
//
// view (gathered by the executor each time, never saved):
//   hasLineScript   the film has a line script (the join needs it)
//   joinStale       the voiceover join is out of date (a narration take saved after it started; mixplan.joinStale
//                   needs the Narration rows, which are not in state, so the executor works it out)
//   transcript      the current join's transcript (on-camera clips need each line's length)
//   transcriptAt    the join (mix.voiceover.at) that transcript was read from; a clip waits while it is not the current
//                   join (presenter.clipLock)
//   comfy           { broll, t2i, i2v }: which ComfyUI workflows are ready (b-roll, drawings, animation)
//   canSeePictures  Claude may look at pictures (used by the pick, not here)
//   scoreCost       ElevenLabs credits for one score take of the current prompt, or null
//   sfxCost         { [sfxId]: credits | null } for an ElevenLabs take of each sound effect
//   busyIds         Set of holder ids with a take being started or in the job list
//   part2InFlight   Approve Part 2 is running
//
// Moves: {op:"planShots"} {op:"planMusic"} {op:"join"} {op:"scoreCost"} {op:"scoreTakes"} {op:"pickScore"} {op:"fit"}
// {op:"mix"} {op:"approveMix"} {op:"previews"} {op:"suggestLook"} {op:"portraits"} {op:"estimate"} {op:"library", id}
// {op:"useLibrary", id} {op:"take", id, tool, paid, cost} {op:"pick", id} {op:"approveSource", id} (id: the drawing)
// {op:"sfxTake", id} {op:"sfxFallback", id, cost} {op:"clipTake", id, cost} {op:"clipCheck"} {op:"shotForLine", lineId}
// {op:"part2"} {stop:"mix"|"sheet"|"oncam"} {stop:"ceiling", need} {wait: text} {done: true} {idle: true}
//
// Order: shot list, music plan, voiceover join, score cost, two scores, pick the score, fit, mix, quick mixes of the
// other scores, look, two portraits, library check per picture shot, estimates, Stop 1; pictures in script order and
// sound effects; Stop 2; the mix made again with the approved sound effects and approved (R7); one take per
// on-camera clip, clip check, Stop 3; shots for dropped lines (their pictures,
// then Stop 2 again for those only); Part 2. The steps up to Stop 1 are not looked at again once the user has approved it.
import { orderByScript, onCameraConflict, sameLine } from "../shots.js";
import { fitStale, mixStale } from "../mixplan.js";
import { clipLock, TOO_LONG } from "../presenter.js";
import { part2Readiness, leftText } from "../part2.js";
import { NO_LINE_SCRIPT } from "../narration.js";

export const DIRECTOR_STEPS = [
  { key: "shots", label: "Shot list" },
  { key: "music", label: "Music and sound effects plan" },
  { key: "join", label: "Voiceover join" },
  { key: "scores", label: "Two scores" },
  { key: "pickScore", label: "Score picked" },
  { key: "fit", label: "Score fitted to the film" },
  { key: "mix", label: "First mix" },
  { key: "previews", label: "Quick mixes of the other scores" },
  { key: "look", label: "On-camera look", oncam: true },
  { key: "portraits", label: "Two portraits", oncam: true },
  { key: "library", label: "B-roll library check" },
  { key: "estimates", label: "Credit estimates" },
  { key: "stop1", label: "Stop 1: the first mix" },
  { key: "pictures", label: "Pictures and sound effects" },
  { key: "stop2", label: "Stop 2: the contact sheet" },
  { key: "remix", label: "Mix again with the sound effects" },
  { key: "clips", label: "On-camera clips", oncam: true },
  { key: "clipCheck", label: "Clip check", oncam: true },
  { key: "stop3", label: "Stop 3: on camera", oncam: true },
  { key: "dropped", label: "Shots for dropped lines" },
  { key: "part2", label: "Part 2 handover" },
].map((s) => Object.freeze(s));

// Which step each move belongs to, for the messages the user sees (never the op's own name).
const OP_STEP = {
  planShots: "shots", planMusic: "music", join: "join", scoreCost: "scores", scoreTakes: "scores", pickScore: "pickScore",
  fit: "fit", mix: "mix", previews: "previews", suggestLook: "look", portraits: "portraits", library: "library",
  estimate: "estimates", estimateOne: "estimates", useLibrary: "pictures", take: "pictures", pick: "pictures",
  approveSource: "pictures", sfxTake: "pictures", sfxFallback: "pictures", approveMix: "remix", clipTake: "clips",
  clipCheck: "clipCheck", shotForLine: "dropped", part2: "part2", approveMixStop: "stop1", approveSheet: "stop2",
  approveOnCam: "stop3",
};
// "Pictures and sound effects (HF-07)": the step a move is part of, and what it was for.
export function moveLabel(move) {
  const op = typeof move === "string" ? move : move?.op;
  const label = DIRECTOR_STEPS.find((s) => s.key === OP_STEP[op])?.label ?? "that step";
  const id = typeof move === "object" ? move?.id ?? move?.lineId : null;
  return id ? `${label} (${id})` : label;
}

export function startDirector(state, { runner, now }) {
  // The user's own picks are kept: anything they chose by hand wins over the director, even across a restart.
  const jon = Object.fromEntries(Object.entries(state?.director?.picks ?? {}).filter(([, p]) => p?.by === "jon"));
  return {
    on: true, paused: false, runner, startedAt: now,
    stop: null,
    done: { mix: null, sheet: null, oncam: null, part2: null },
    ceiling: null, spent: 0, raiseNeed: null, raiseFor: null,
    estimates: { shots: {}, clips: {} },
    picks: jon,
    // Shots the user switched to another tool by hand (Review's card): the director makes their takes with that tool.
    toolBy: Object.fromEntries(Object.entries(state?.director?.toolBy ?? {}).filter(([, by]) => by === "jon")),
    library: {},
    previews: {},
    previewsFor: null,
    autoApproved: [],
    sheetOnly: null,
    error: null,
    clipCheckedAt: null,
    estimatesAt: null,
    skipped: {}, // [id]: at, left for Stop 2 by the user at an unknown-cost stop (Skip this one)
    dropped: [], // { lineId, line, lineIndex, at }: on-camera lines the user dropped at Stop 3
  };
}

// ---- helpers ----
const live = (t) => t?.status === "queued" || t?.status === "running";
const failed = (s) => s === "failed" || s === "interrupted";
const busy = (h, c) => !!h && ((h.takes ?? []).some(live) || !!c.view.busyIds?.has?.(h.id));
const doneTakes = (h) => (h?.takes ?? []).filter((t) => t.status === "done");
const chosenDone = (h) => (h?.takes ?? []).some((t) => t.n === h.chosen && t.status === "done");
const GPU = new Set(["comfyui", "blender", "stableaudio"]);
const laneOf = (tool) => (GPU.has(tool) ? "gpu" : "connector");

// A wait that only the user can end (something failed, or they have something to do). stepStatus shows it as "waiting".
const waitJon = (text) => ({ wait: text, forJon: true });
const strip = (m) => { if (m && "forJon" in m) { const { forJon, ...rest } = m; return rest; } return m; };

// A paid move goes ahead only with a known cost inside the ceiling. An unknown cost names what it is for (id).
function paid(c, move, cost) {
  if (!Number.isFinite(cost)) return { stop: "ceiling", need: null, id: move.id ?? null };
  if (!Number.isFinite(c.d.ceiling)) return { stop: "ceiling", need: cost };
  const over = (c.d.spent ?? 0) + cost - c.d.ceiling;
  if (!Number.isFinite(over)) return { stop: "ceiling", need: cost };
  if (over > 0) return { stop: "ceiling", need: over };
  return { ...move, cost };
}

const PICTURE_KINDS = new Set(["broll", "lineart", "animated", "blender"]);
const COMFY_FLAG = { broll: "broll", lineart: "t2i", animated: "i2v" };
const liveAssets = (state) => (state.assets ?? []).filter((a) => !a.removedAt);
export const pictures = (state) => orderByScript(liveAssets(state).filter((a) => PICTURE_KINDS.has(a.kind) && !onCameraConflict(a, state)));
const clips = (state) => orderByScript(liveAssets(state).filter((a) => a.kind === "presenter"));
const hasClips = (state) => clips(state).length > 0;

const SETTLED = { settled: true };
const BLOCKED = { blocked: true };
const busyResult = (h, what) => {
  const t = [...(h.takes ?? [])].reverse().find(live);
  return { busy: true, lane: laneOf(t?.tool ?? t?.source ?? h.tool ?? h.source), wait: `Waiting for ${what}${t ? ` take ${t.n}` : ""}` };
};

// Settled by the user: approved, chosen by them, or skipped at an unknown cost. A take they asked for (a redo) that is still
// being made is waited for, never taken as settled.
function jonSettled(x, c) {
  if (x.approved) return SETTLED;
  const jon = c.d.picks?.[x.id]?.by === "jon";
  if ((jon || c.d.skipped?.[x.id]) && busy(x, c)) return busyResult(x, x.id);
  if (jon || c.d.skipped?.[x.id]) return SETTLED;
  return null;
}
// A paid take's cost from the estimates: asked again first when it isn't there (Carry on at an unknown cost).
const priced = (c, kind, x, move, lane) => {
  const est = c.d.estimates?.[kind] ?? {};
  if (!Object.prototype.hasOwnProperty.call(est, x.id)) return { move: { op: "estimateOne", id: x.id } };
  return { move, cost: est[x.id] ?? null, lane };
};

// The next step for one picture: { move } | { busy, lane, wait } | SETTLED | BLOCKED (its drawing is not ready).
function pictureNext(a, c) {
  const settled = jonSettled(a, c);
  if (settled) return settled;
  // A library match is used, never remade (R8); anything after that is the user's, at the contact sheet.
  if (c.d.library?.[a.id]?.match) return (a.takes ?? []).length ? SETTLED : { move: { op: "useLibrary", id: a.id } };
  if (busy(a, c)) return busyResult(a, a.id);
  const takes = a.takes ?? [];
  if (a.kind === "blender" || a.kind === "animated") {
    if (a.kind === "blender" && takes.length) return SETTLED; // one take per Blender version
    if (a.kind === "animated" && !c.view.comfy?.i2v && !takes.length) return SETTLED; // can't be made without the workflow
    // Only a drawing that is itself a live, walked picture can be its source: one removed, or on a line the user says to
    // camera, leaves this version for Stop 2.
    const src = pictures(c.state).find((x) => x.id === a.sourceId);
    if (!src) return SETTLED;
    if (!src.approved) {
      if (!pictureNext(src, c).settled) return BLOCKED;
      return chosenDone(src) ? { move: { op: "approveSource", id: src.id } } : SETTLED;
    }
    if (a.kind === "blender") return { move: { op: "take", id: a.id, tool: "blender", paid: false, cost: 0 }, lane: "gpu" };
  }
  // A tool the user chose by hand is kept: only that tool's takes are made.
  const jonTool = c.d.toolBy?.[a.id] === "jon" ? a.tool : null;
  const comfyOk = !!c.view.comfy?.[COMFY_FLAG[a.kind]] && (!jonTool || jonTool === "comfyui");
  const hfOk = !jonTool || jonTool === "higgsfield";
  const comfyN = takes.filter((t) => t.tool === "comfyui").length; // failed ones count as used attempts
  const hfN = takes.filter((t) => t.tool === "higgsfield").length;
  const done = doneTakes(a);
  const pick = c.d.picks?.[a.id];
  const picked = !!pick && done.every((t) => (t.at ?? 0) <= pick.at); // picked among the takes there are now
  if (comfyOk && comfyN < 2) return { move: { op: "take", id: a.id, tool: "comfyui", paid: false, cost: 0 }, lane: "gpu" };
  if (hfN === 0 && done.length) {
    if (!picked) return { move: { op: "pick", id: a.id } };
    if (pick.goodEnough || !hfOk) return SETTLED;
  }
  if (a.kind === "animated" || !hfOk) return SETTLED; // no Higgsfield fallback for animated versions
  if (hfN < 2) return priced(c, "shots", a, { op: "take", id: a.id, tool: "higgsfield", paid: true }, "connector");
  if (done.length && !picked) return { move: { op: "pick", id: a.id } };
  return SETTLED; // done, or couldn't be made (no done take): left for the contact sheet
}

function sfxNext(x, c) {
  const settled = jonSettled(x, c);
  if (settled) return settled;
  if (busy(x, c)) return busyResult(x, x.id);
  const takes = x.takes ?? [];
  const sa = takes.filter((t) => t.source === "stableaudio");
  if (takes.some((t) => t.source === "elevenlabs")) return SETTLED; // one ElevenLabs try, never re-fired
  if (!sa.length && x.source !== "elevenlabs") return { move: { op: "sfxTake", id: x.id }, lane: "gpu" };
  const last = sa[sa.length - 1];
  if (last && last.status === "done" && !last.quiet) return SETTLED;
  return { move: { op: "sfxFallback", id: x.id }, cost: c.view.sfxCost?.[x.id] ?? null, lane: "connector" };
}

// Walk items in order. A busy item blocks its lane (one ComfyUI move at a time); later items go ahead only in
// another lane. Returns a move, a wait, or null when everything is settled.
function walk(c, items) {
  const blocked = new Set();
  let wait = null, jon = null, pending = false;
  for (const [item, next] of items) {
    const r = next(item, c);
    if (r.settled) continue;
    pending = true;
    if (r.busy) { blocked.add(r.lane); wait ??= r.wait; continue; }
    if (r.blocked || (r.lane && blocked.has(r.lane))) continue;
    if (r.waitJon) { jon ??= r.waitJon; continue; }
    return "cost" in r ? paid(c, r.move, r.cost) : r.move;
  }
  if (wait) return { wait };
  if (jon) return waitJon(jon);
  return pending ? { wait: "Waiting for the pictures" } : null;
}

function holderStep(c, h, label, { current, run }) {
  if (busy(h, c)) return { wait: `Waiting for the ${label}` };
  if (h?.status === "done" && current()) return null;
  if (h && failed(h.status) && run.sameInputs?.()) return waitJon(`The ${label} failed: ${h.error ?? "no reason given"}. Run it again by hand and Claude carries on.`);
  return run.move;
}

// The mix: null when it is done and up to date (or there is no score to mix), else the move.
function mixStep(c) {
  if (!c.state.audio?.score) return null;
  const { fit, mix } = c.state.mix ?? {};
  return holderStep(c, mix, "mix", {
    current: () => !mixStale(c.state),
    run: { move: { op: "mix" }, sameInputs: () => mix.fromFitAt === fit?.at },
  });
}

// ---- the steps: each check returns null when the step is satisfied, else the move ----
const before1 = (fn) => (c) => (c.d.done?.mix ? null : fn(c));

const CHECKS = {
  shots: before1((c) => (liveAssets(c.state).some((a) => a.kind !== "presenter") ? null : { op: "planShots" })),
  music: before1((c) => (c.state.audio && (c.state.audio.score || (c.state.audio.sfx ?? []).length) ? null : { op: "planMusic" })),
  join: before1((c) => {
    const vo = c.state.mix?.voiceover;
    if (busy(vo, c)) return { wait: "Waiting for the voiceover join" };
    if (vo?.status === "done" && !c.view.joinStale) return null;
    if (!c.view.hasLineScript) return waitJon(NO_LINE_SCRIPT);
    if (vo && failed(vo.status)) return waitJon(`The voiceover join failed: ${vo.error ?? "no reason given"}. Join it again by hand and Claude carries on.`);
    return { op: "join" };
  }),
  scores: before1((c) => {
    const sc = c.state.audio?.score;
    if (!sc) return null;
    if (busy(sc, c)) return { wait: "Waiting for the two scores" };
    if ((sc.takes ?? []).length) return null;
    return c.view.scoreCost == null && sc.est == null ? { op: "scoreCost" } : { op: "scoreTakes" };
  }),
  pickScore: before1((c) => {
    const sc = c.state.audio?.score;
    if (!sc || sc.approved) return null;
    if (!doneTakes(sc).length) return waitJon("Neither score could be made. Make a score by hand and Claude carries on.");
    if (!c.d.picks?.SCORE) return { op: "pickScore" };
    return waitJon("Waiting for the score to be approved.");
  }),
  // No score (planned without one): no fit and no mix, since the mix is made from the fitted score.
  fit: before1((c) => {
    const { voiceover: vo, fit } = c.state.mix ?? {};
    const sc = c.state.audio?.score;
    if (!sc) return null;
    return holderStep(c, fit, "score fit", {
      current: () => !fitStale(c.state),
      run: { move: { op: "fit" }, sameInputs: () => fit.fromVoiceoverAt === vo?.at && fit.fromScoreTake === sc?.chosen },
    });
  }),
  mix: before1(mixStep),
  previews: before1((c) => {
    const sc = c.state.audio?.score;
    // Previews are of one join (director.previewsFor, the voiceover's at): after a new join they are made again.
    const stale = c.d.previewsFor != null && c.d.previewsFor !== (c.state.mix?.voiceover?.at ?? null);
    const missing = doneTakes(sc).filter((t) => t.n !== sc.chosen && t.file && (stale || !c.d.previews?.[t.n]));
    return missing.length ? { op: "previews" } : null;
  }),
  look: before1((c) => (c.state.presenter?.look ? null : { op: "suggestLook" })),
  portraits: before1((c) => {
    const p = c.state.presenter?.portraits;
    if (busy(p, c)) return { wait: "Waiting for the portraits" };
    return (p?.takes ?? []).length >= 2 ? null : { op: "portraits" };
  }),
  library: before1((c) => {
    const a = pictures(c.state).find((x) => (x.kind === "broll" || x.kind === "lineart") && !(x.takes ?? []).length && !c.d.library?.[x.id]);
    return a ? { op: "library", id: a.id } : null;
  }),
  estimates: before1((c) => (c.d.estimatesAt ? null : { op: "estimate" })),
  stop1: (c) => (c.d.done?.mix ? null : { stop: "mix" }),
  pictures: (c) => walk(c, [
    ...pictures(c.state).map((a) => [a, pictureNext]),
    ...(c.state.audio?.sfx ?? []).map((x) => [x, sfxNext]),
  ]),
  stop2: (c) => (c.d.done?.sheet ? null : { stop: "sheet" }),
  // Stop 2 approves the sound effects, so the Stop 1 mix is out of date: make it again and approve it (R7).
  remix: (c) => {
    if (!c.d.done?.sheet || !c.state.audio?.score) return null;
    return mixStep(c) ?? (c.state.mix.mix.approved ? null : { op: "approveMix" });
  },
  clips: (c) => walk(c, clips(c.state).map((a) => [a, clipNext])),
  // Checked once after the clips, and again when a clip has a newer finished take (a redo at Stop 3).
  clipCheck: (c) => {
    const at = c.d.clipCheckedAt;
    const newer = clips(c.state).some((a) => (a.takes ?? []).some((t) => t.n === a.chosen && t.status === "done" && (t.at ?? 0) > at));
    return at && !newer ? null : { op: "clipCheck" };
  },
  stop3: (c) => (c.d.done?.oncam ? null : { stop: "oncam" }),
  dropped: (c) => {
    const lines = droppedLines(c.state, c.d);
    const bare = lines.find((r) => !liveAssets(c.state).some((a) => a.kind !== "presenter" && sameLine(a.line, r.line)));
    if (bare) return { op: "shotForLine", lineId: bare.lineId };
    return lines.length ? { stop: "sheet" } : null; // the mini contact sheet (director.sheetOnly)
  },
  part2: (c) => {
    if (c.d.done?.part2) return null;
    if (c.view.part2InFlight) return { wait: "Waiting for the Part 2 handover" };
    const r = part2Readiness(c.state);
    if (!r.ready) return waitJon(`${leftText(r.left)}.`);
    return { op: "part2" };
  },
};

function clipNext(a, c) {
  const settled = jonSettled(a, c);
  if (settled) return settled;
  if (busy(a, c)) return busyResult(a, a.id);
  if ((a.takes ?? []).length) return SETTLED; // one take per clip
  const lock = clipLock(a, c.state, c.view.transcript, c.view.transcriptAt);
  if (lock === TOO_LONG) return SETTLED; // left for Stop 3
  if (lock) return { waitJon: `${a.id}: ${lock}` };
  return priced(c, "clips", a, { op: "clipTake", id: a.id }, "connector");
}

// On-camera lines the user dropped since the contact sheet was last approved, and not on camera again: the drops the
// director recorded (director.dropped, also for a clip with no takes, which leaves nothing in state.removed), and
// clips with takes that went to state.removed.
export function droppedLines(state, d) {
  const since = d.done?.sheet;
  if (since == null) return [];
  const onCam = new Set(liveAssets(state).filter((a) => a.kind === "presenter").map((a) => a.lineId));
  const seen = new Set();
  const all = [
    ...(d.dropped ?? []).map((x) => ({ ...x, kind: "presenter", removedAt: x.at })),
    ...(state.removed ?? []),
  ];
  return all.filter((r) => {
    if (r.kind !== "presenter" || !(r.removedAt > since) || onCam.has(r.lineId) || seen.has(r.lineId)) return false;
    seen.add(r.lineId);
    return true;
  });
}

const stepsFor = (state) => DIRECTOR_STEPS.filter((s) => !s.oncam || hasClips(state));
const ctxOf = (state, view) => ({ state, view: view ?? {}, d: state?.director ?? startDirector(state, { runner: null, now: null }) });

export function nextMove(state, view) {
  const d = state?.director;
  if (!d?.on || d.paused) return { idle: true };
  // A ceiling stop (the director's own, or a redo the user asked for over the ceiling) holds until raise() or carryOn().
  if (d.stop === "ceiling") return { stop: "ceiling", need: d.raiseNeed ?? null, ...(d.raiseFor ? { id: d.raiseFor } : {}) };
  const c = ctxOf(state, view);
  for (const s of stepsFor(state)) {
    const m = CHECKS[s.key](c);
    if (m) return strip(m);
  }
  return { done: true };
}

// Every step with its status, for the panel. The first step not yet satisfied is "running" (working or waiting for
// a job) or "waiting" (for the user); the later ones are "todo" unless already satisfied.
export function stepStatus(state, view) {
  const c = ctxOf(state ?? {}, view);
  let current = false;
  return stepsFor(c.state).map(({ key, label }) => {
    const m = CHECKS[key](c);
    let status;
    if (!m) status = "done";
    else if (current) status = "todo";
    else { current = true; status = m.stop || m.forJon ? "waiting" : "running"; }
    return { key, label, status };
  });
}
