// The director's moves made real: one function per Move.op (plan.js), plus the three stops and the user's own presses
// on the panel. Each op uses the same code the Review buttons use, and leaves a saved change behind or throws.
//
// deps (app.js builds them; tests pass fakes):
//   ctx()          { host, store, jobs, settings, lineScript, transcript, transcriptAt } for the director's film
//                  (throws once that film is closed)
//   mixCtx()       ctx() plus narration (the mix steps refuse a stale join)
//   root()         the project folder (the B-roll library and Part 2)
//   planShots()    the Make shot list press, without its button state (reads the handover and the script)
//   planMusic()    the Plan music press, the same way
//   join()         the Join voiceover press: resolves once the join is queued
//   filmTexts()    { handoverText, scriptText } of the film
//   lastLook()     the look of the user's last film, or null
//   estimate(tool, input)  Higgsfield's cost (free to ask)
//   fns            overrides for the Studio functions below (tests)
import { join } from "../paths.js";
import { projectOf, measure } from "../audio.js";
import { getEstimate, startAudioTake, chooseAudio, approveAudio, editItem } from "../audioplan.js";
import { startFit, startMix, approveMix } from "../mixplan.js";
import { suggestLooks, setLook, startPortraits, approvePortrait, checkClipAudio, setCameraLines, keepAnyway } from "../presenter.js";
import { startTake, choose, approve, setTool, useLibraryClip } from "../redo.js";
import { addShotForLine } from "../shots.js";
import { approvePart2 } from "../part2run.js";
import { readCatalogue } from "../libraryio.js";
import { nodeSig } from "../tools/elevenlabs.js";
import { quickMix } from "../tools/quickmix.js";
import { pickTake, pickScore as judgeScore } from "./judge.js";
import { matchLibrary } from "./library.js";
import { estimateAll, addSpend } from "./ceiling.js";
import { pictures } from "./plan.js";

export const REAL = {
  measure, getEstimate, startAudioTake, chooseAudio, approveAudio, editItem, startFit, startMix, approveMix,
  suggestLooks, setLook, startPortraits, approvePortrait, checkClipAudio, setCameraLines, keepAnyway,
  startTake, choose, approve, setTool, useLibraryClip, addShotForLine, approvePart2, readCatalogue,
  quickMix, pickTake, pickScore: judgeScore, matchLibrary, estimateAll,
};

const live = (t) => t?.status === "queued" || t?.status === "running";
const failed = (s) => s === "failed" || s === "interrupted";
const doneTakes = (h) => (h?.takes ?? []).filter((t) => t.status === "done");
const chosenDone = (h) => (h?.takes ?? []).some((t) => t.n === h.chosen && t.status === "done");
const MEASURES = ["lengthS", "meanDb", "peakDb"];
// A video take's length when it wasn't saved: Studio's clips are about five seconds.
const CLIP_S = 5;
const TOOL_NAME = { higgsfield: "Higgsfield", comfyui: "ComfyUI" };
const NO_LIBRARY = "Couldn't read the B-roll library, so new pictures are made.";

export function makeOps(deps) {
  const fns = { ...REAL, ...(deps.fns ?? {}) };
  const c = () => deps.ctx();
  // Each op takes the film's ctx once and uses it throughout, so every write lands on the film it started on.
  const assetIn = (ctx, id) => (ctx.store.state.assets ?? []).find((a) => a.id === id && !a.removedAt);
  const need = (ctx, id) => { const a = assetIn(ctx, id); if (!a) throw new Error(`${id} isn't in the review any more.`); return a; };
  // The user's panel presses read the film again first (a computer briefly unseen may have been taken over), then
  // refuse on a film another computer runs (R16).
  const readAgain = async (ctx) => { if (typeof ctx.store.reload === "function") await ctx.store.reload(); };
  const notOther = (d) => {
    if (deps.computer && d?.runner && d.runner !== deps.computer) throw new Error(`Claude is running this film on ${d.runner}.`);
  };
  const dir = (ctx, fn) => ctx.store.update((s) => { if (!s.director) throw new Error("Claude isn't making this film."); fn(s.director); });
  const addAuto = (d, id) => { d.autoApproved = [...new Set([...(d.autoApproved ?? []), id])]; };
  const pickOf = (ctx, id) => ctx.store.state.director?.picks?.[id] ?? null;
  const setPick = (d, id, p) => { d.picks = { ...(d.picks ?? {}), [id]: p }; };

  // The user's own choice: the director never changes it after this.
  async function markJon(id, { n = null, runnerUp, reason } = {}, ctx = c()) {
    if (!ctx.store.state.director) return;
    const at = ctx.host.now();
    await ctx.store.update((s) => {
      const d = s.director;
      if (!d) return;
      const prev = d.picks?.[id] ?? null;
      const up = runnerUp !== undefined ? runnerUp : prev?.n != null && prev.n !== n ? prev.n : prev?.runnerUp ?? null;
      setPick(d, id, { n, runnerUp: up === n ? null : up, reason: reason ?? prev?.reason ?? null, goodEnough: true, by: "jon", at });
    });
  }

  function sfxNeedsFallback(ctx, x) {
    if (x.approved || pickOf(ctx, x.id)?.by === "jon" || (x.takes ?? []).some(live)) return false;
    const takes = x.takes ?? [];
    if (takes.some((t) => t.source === "elevenlabs")) return false;
    const sa = takes.filter((t) => t.source === "stableaudio");
    if (!sa.length) return x.source === "elevenlabs";
    const last = sa[sa.length - 1];
    return failed(last.status) || (last.status === "done" && !!last.quiet);
  }

  const estFailed = new Map(); // sfx id -> the node sig whose estimate failed (not asked again until it changes)

  const ops = {
    planShots: () => deps.planShots(),
    planMusic: () => deps.planMusic(),
    join: () => deps.join(),
    scoreCost: async () => { await fns.getEstimate(c(), "SCORE"); },
    // The two scores were approved by the start press; the cost is asked again first, so it is the current prompt's.
    scoreTakes: async () => {
      const ctx = c();
      await fns.getEstimate(ctx, "SCORE");
      await fns.startAudioTake(ctx, "SCORE", { count: 2 });
    },

    // The pick is saved before the score is chosen and approved: a film closed part way never has an approved
    // score that isn't Claude's recorded pick.
    async pickScore() {
      const ctx = c();
      const sc = ctx.store.state.audio?.score;
      const takes = [];
      for (const t of doneTakes(sc)) {
        if (MEASURES.every((k) => Number.isFinite(t[k]))) takes.push(t);
        else takes.push({ ...t, ...(await fns.measure(ctx.host, t.file)) });
      }
      const vo = ctx.store.state.mix?.voiceover;
      const filmS = Number.isFinite(vo?.lengthS) ? vo.lengthS + Number(ctx.settings?.endCardS ?? 12) : sc?.durationS ?? null;
      const p = await fns.pickScore(ctx.host, { brief: sc?.prompt ?? "", filmS, takes });
      const at = ctx.host.now();
      await dir(ctx, (d) => {
        addAuto(d, "SCORE");
        setPick(d, "SCORE", { n: p.n, runnerUp: p.runnerUp ?? null, reason: p.reason, goodEnough: true, by: "claude", at });
      });
      await fns.chooseAudio(ctx, "SCORE", p.n);
      await fns.approveAudio(ctx, "SCORE");
    },

    fit: () => fns.startFit(deps.mixCtx()),
    mix: () => fns.startMix(deps.mixCtx()),
    // After Stop 2 (R7): the mix with the sound effects, approved by Claude; the user hears it at the end.
    async approveMix() {
      const ctx = deps.mixCtx();
      await dir(ctx, (d) => addAuto(d, "MIX"));
      await fns.approveMix(ctx);
    },

    // One quick mix per other score take, named by the join it was made from: a new join makes new ones.
    async previews() {
      const ctx = c(), store = ctx.store;
      const sc = store.state.audio?.score;
      const vo = store.state.mix?.voiceover;
      if (!vo?.wav) throw new Error("Join the voiceover first.");
      const out = join(store.dir, "studio", "mix");
      await ctx.host.fs.mkdir(out);
      const fresh = (store.state.director?.previewsFor ?? null) === (vo.at ?? null);
      if (!fresh) await dir(ctx, (d) => { d.previews = {}; d.previewsFor = vo.at ?? null; });
      const have = store.state.director?.previews ?? {};
      const tag = vo.at != null ? `_j${vo.at}` : "";
      for (const t of doneTakes(sc)) {
        if (t.n === sc.chosen || !t.file || have[t.n]) continue;
        const file = await fns.quickMix(ctx.host, { voice: vo.wav, score: t.file, out: join(out, `${projectOf(store.dir)}_score_t${t.n}_preview${tag}.wav`) });
        await dir(ctx, (d) => { d.previews = { ...(d.previews ?? {}), [t.n]: file }; d.previewsFor = vo.at ?? null; });
      }
    },

    async suggestLook() {
      const ctx = c();
      const { scriptText } = await deps.filmTexts();
      const looks = await fns.suggestLooks(ctx.host, { scriptText: scriptText ?? "", lastLook: await deps.lastLook() });
      await fns.setLook(ctx, { outfit: looks.outfits[0], set: looks.sets[0] });
    },
    // The two portraits were approved by the start press.
    portraits: () => fns.startPortraits(c()),

    // One shot's or clip's cost, asked again (Carry on at an unknown cost, or one added after the estimates): saved
    // as the number, or null when it can't be had, so the plan moves on either way.
    async estimateOne({ id }) {
      const ctx = c();
      const a = need(ctx, id);
      const kind = a.kind === "presenter" ? "clips" : "shots";
      let cost = null;
      try {
        const est = await fns.estimateAll(deps.estimate, { assets: [a], director: { library: {} } }, { settings: ctx.settings ?? {}, transcript: ctx.transcript ?? null });
        cost = est?.[kind]?.[id] ?? null;
      } catch { cost = null; }
      await dir(ctx, (d) => {
        const e = d.estimates ?? {};
        d.estimates = { shots: { ...(e.shots ?? {}) }, clips: { ...(e.clips ?? {}) } };
        d.estimates[kind][id] = Number.isFinite(cost) ? cost : null;
      });
    },
    // Carry on at a cue's unknown cost: its failed estimate is asked again.
    forgetEstimate: (id) => { estFailed.delete(id); },

    async estimate() {
      const ctx = c();
      const est = await fns.estimateAll(deps.estimate, ctx.store.state, { settings: ctx.settings ?? {}, transcript: ctx.transcript ?? null });
      const at = ctx.host.now();
      await dir(ctx, (d) => { d.estimates = est; d.estimatesAt = at; });
    },

    async library({ id }) {
      const ctx = c();
      const a = need(ctx, id);
      let entries = null;
      try { entries = (await fns.readCatalogue(ctx.host, deps.root())).entries; } catch { entries = null; }
      const r = entries ? await fns.matchLibrary(ctx.host, { asset: a, entries, root: deps.root() }) : { match: null, reason: NO_LIBRARY };
      await dir(ctx, (d) => { d.library = { ...(d.library ?? {}), [id]: { match: r.match ?? null, reason: r.reason } }; });
    },

    // R8: the library clip is used as a take, and counts as Claude's pick.
    async useLibrary({ id }, by = "claude") {
      const ctx = c();
      const lib = ctx.store.state.director?.library?.[id];
      if (!lib?.match) throw new Error(`${id} has no library clip.`);
      const take = await fns.useLibraryClip(ctx, id, lib.match);
      const at = ctx.host.now();
      await dir(ctx, (d) => { setPick(d, id, { n: take.n, runnerUp: null, reason: lib.reason, goodEnough: true, by, at }); });
    },

    // A tool the user switched by hand (director.toolBy) is never switched back.
    async take({ id, tool }) {
      const ctx = c();
      const a = need(ctx, id);
      if (a.tool !== tool && (a.kind === "broll" || a.kind === "lineart")) {
        if (ctx.store.state.director?.toolBy?.[id] === "jon") throw new Error(`${id} is set to ${TOOL_NAME[a.tool] ?? a.tool} by you, so Claude leaves it.`);
        await fns.setTool(ctx, id, tool);
      }
      await fns.startTake(ctx, id);
    },

    // The pick is saved before the take is chosen (see pickScore).
    async pick({ id }) {
      const ctx = c();
      const a = need(ctx, id);
      if (pickOf(ctx, id)?.by === "jon") return; // the user chose: never overridden
      const takes = doneTakes(a).filter((t) => t.file).map((t) => ({ ...t, lengthS: Number.isFinite(t.lengthS) ? t.lengthS : CLIP_S }));
      if (!takes.length) throw new Error(`${id} has no finished take to pick from.`);
      const stills = join(ctx.store.dir, "studio", "tmp", "director_stills");
      await ctx.host.fs.mkdir(stills);
      const p = await fns.pickTake(ctx.host, { asset: a, takes, dir: stills });
      const at = ctx.host.now();
      let jon = false;
      await dir(ctx, (d) => {
        if (d.picks?.[id]?.by === "jon") { jon = true; return; }
        setPick(d, id, { n: p.n, runnerUp: p.runnerUp ?? null, reason: p.reason, goodEnough: !!p.goodEnough, by: "claude", at });
      });
      if (jon) return;
      try { await fns.choose(ctx, id, p.n); } catch (e) {
        // Not chosen: the pick is taken back, so the step isn't done and Carry on picks again.
        await ctx.store.update((s) => {
          const x = s.director?.picks?.[id];
          if (x && x.by === "claude" && x.at === at) delete s.director.picks[id];
        }).catch(() => {});
        throw e;
      }
    },

    // The drawing a 3D or animated version is made from (R4).
    async approveSource({ id }) {
      const ctx = c();
      await dir(ctx, (d) => addAuto(d, id));
      await fns.approve(ctx, id);
    },

    sfxTake: ({ id }) => fns.startAudioTake(c(), id),
    // Paid, inside the ceiling: one ElevenLabs try when the Stable Audio take failed or came out quiet.
    async sfxFallback({ id }) {
      const ctx = c();
      await fns.editItem(ctx.store, id, { source: "elevenlabs" });
      await fns.getEstimate(ctx, id);
      await fns.startAudioTake(ctx, id);
    },

    async clipTake({ id }) {
      const ctx = c();
      await dir(ctx, (d) => { d.clipCheckedAt = null; });
      await fns.startTake(ctx, id);
    },
    async clipCheck() {
      const ctx = c();
      await fns.checkClipAudio(ctx);
      const at = ctx.host.now();
      await dir(ctx, (d) => { d.clipCheckedAt = at; });
    },

    // A line the user dropped from camera at Stop 3 gets one new shot, estimated, for the mini contact sheet.
    async shotForLine({ lineId }) {
      const ctx = c();
      const r = [...(ctx.store.state.director?.dropped ?? [])].reverse().find((x) => x.lineId === lineId)
        ?? [...(ctx.store.state.removed ?? [])].reverse().find((x) => x.kind === "presenter" && x.lineId === lineId);
      if (!r) throw new Error(`Line ${lineId} isn't one dropped from camera.`);
      const { scriptText } = await deps.filmTexts();
      const a = await fns.addShotForLine(ctx.host, ctx.store, { lineId, line: r.line, lineIndex: r.lineIndex, scriptText: scriptText ?? "" });
      let cost = null;
      try {
        const est = await fns.estimateAll(deps.estimate, { assets: [a], director: { library: {} } }, { settings: ctx.settings ?? {}, transcript: null });
        cost = est.shots?.[a.id] ?? null;
      } catch { cost = null; }
      await dir(ctx, (d) => {
        d.estimates = { shots: { ...(d.estimates?.shots ?? {}), [a.id]: cost }, clips: { ...(d.estimates?.clips ?? {}) } };
        d.sheetOnly = [...new Set([...(d.sheetOnly ?? []), a.id])];
      });
    },

    async part2() {
      const ctx = c();
      await fns.approvePart2({ ...ctx, root: deps.root() });
      const at = ctx.host.now();
      await dir(ctx, (d) => { d.done = { ...d.done, part2: at }; });
    },

    // ---- the stops ----
    // Stop 1: the portrait the user chose, the mix, and the ceiling for everything paid after it.
    async approveMixStop({ portrait, ceiling } = {}) {
      if (!(Number.isFinite(ceiling) && ceiling > 0)) throw new Error("Enter the most credits to spend.");
      const ctx = deps.mixCtx();
      const p = ctx.store.state.presenter?.portraits;
      if (portrait != null && !(p?.approved && p.chosen === portrait)) await fns.approvePortrait(ctx, portrait);
      if (!ctx.store.state.mix?.mix?.approved) await fns.approveMix(ctx);
      await dir(ctx, (d) => { d.ceiling = ceiling; });
    },
    // Stop 2: every picture with a finished chosen take (only the mini sheet's after a dropped line), every sound effect.
    async approveSheet() {
      const ctx = c(), state = ctx.store.state;
      const only = state.director?.sheetOnly ?? null;
      for (const a of pictures(state)) {
        if (a.approved || !chosenDone(a) || (only && !only.includes(a.id))) continue;
        await fns.approve(ctx, a.id);
      }
      if (!only) {
        for (const x of state.audio?.sfx ?? []) if (!x.approved && chosenDone(x)) await fns.approveAudio(ctx, x.id);
      }
      await dir(ctx, (d) => { d.sheetOnly = null; });
    },
    // Stop 3: every clip still on camera with a finished take.
    async approveOnCam() {
      const ctx = c();
      for (const a of ctx.store.state.assets ?? []) {
        if (a.kind !== "presenter" || a.removedAt || a.approved || !chosenDone(a)) continue;
        await fns.approve(ctx, a.id);
      }
    },

    // ---- the user's presses on the panel ----
    markJon: (id, opts) => markJon(id, opts),
    // Stop 1: another score. The fit and the mix are made again from it, then Stop 1 comes back.
    async useScore(n) {
      const ctx = c();
      const prev = pickOf(ctx, "SCORE");
      await markJon("SCORE", { n, runnerUp: prev?.n !== n ? prev?.n ?? null : prev?.runnerUp ?? null, reason: "Your choice." }, ctx);
      await fns.chooseAudio(ctx, "SCORE", n);
      await fns.approveAudio(ctx, "SCORE");
      await dir(ctx, (d) => { if (d.stop === "mix") d.stop = null; });
    },
    usePortrait: (n) => fns.approvePortrait(c(), n),
    // A fresh look from Claude (avoiding the current one) and two portraits of it.
    async anotherLook() {
      const ctx = c();
      const { scriptText } = await deps.filmTexts();
      const cur = ctx.store.state.presenter?.look ?? null;
      const looks = await fns.suggestLooks(ctx.host, { scriptText: scriptText ?? "", lastLook: cur ? { outfit: cur.outfit, set: cur.set } : await deps.lastLook() });
      const outfit = looks.outfits.find((o) => o !== cur?.outfit) ?? looks.outfits[0];
      const set = looks.sets.find((x) => x !== cur?.set) ?? looks.sets[0];
      await fns.setLook(ctx, { outfit, set });
      await fns.startPortraits(ctx);
    },
    // Stop 2: the runner-up instead.
    async swap(id) {
      const ctx = c();
      const pk = pickOf(ctx, id);
      if (pk?.runnerUp == null) throw new Error(`${id} has no runner-up.`);
      await fns.choose(ctx, id, pk.runnerUp);
      await markJon(id, { n: pk.runnerUp, runnerUp: pk.n }, ctx);
    },
    useLibraryByHand: (id) => ops.useLibrary({ id }, "jon"),
    // Stop 3: keep a clip (a changed voiceover under it is kept too).
    async keep(id) {
      const ctx = c();
      const a = need(ctx, id);
      if (a.voiceoverChanged) await fns.keepAnyway(ctx, id);
      if (!a.approved && chosenDone(a)) await fns.approve(ctx, id);
      await markJon(id, { n: a.chosen }, ctx);
    },
    // Stop 3: the line goes back to voice-over; after Stop 3 Claude makes a shot for it.
    async drop(id) {
      const ctx = c();
      const a = need(ctx, id);
      if (a.kind !== "presenter") throw new Error(`${id} isn't an on-camera clip.`);
      const ids = (ctx.store.state.presenter?.lines ?? []).map((l) => l.id).filter((x) => x !== a.lineId);
      await fns.setCameraLines(ctx, ids);
      // Recorded here: a clip with no takes leaves nothing in state.removed, and its line still needs a shot.
      const at = ctx.host.now();
      await dir(ctx, (d) => { d.dropped = [...(d.dropped ?? []), { lineId: a.lineId, line: a.line ?? "", lineIndex: a.lineIndex ?? null, at }]; });
    },
    // The user switched a shot's tool on its Review card: the director's takes use that tool from now on.
    async markTool(id) {
      const ctx = c();
      await readAgain(ctx);
      if (!ctx.store.state.director) return;
      notOther(ctx.store.state.director);
      await dir(ctx, (d) => { d.toolBy = { ...(d.toolBy ?? {}), [id]: "jon" }; });
    },

    // A new take the user asks for at a stop while Claude makes the film: a Higgsfield one is priced from the director's
    // estimates and checked against the ceiling like the director's own paid moves. Inside it, the cost is added
    // to the spend before the take starts ({ go: true, cost }); over it, or with no known cost, the ceiling stop
    // shows instead ({ go: false }). Free tools, or no director, go as they are.
    // The result carries refund(): the spend comes back off this same film, whichever film is open by then.
    async chargeRedo(id) {
      const ctx = c();
      await readAgain(ctx);
      const d = ctx.store.state.director;
      const a = need(ctx, id);
      const free = { go: true, cost: 0, refund: async () => {} };
      if (d?.on) notOther(d);
      if (!d?.on || a.tool !== "higgsfield") return free;
      const kind = a.kind === "presenter" ? "clips" : "shots";
      // A cost not asked yet (or cleared by Carry on) is asked now; asking is free.
      if (!Object.prototype.hasOwnProperty.call(d.estimates?.[kind] ?? {}, id)) await ops.estimateOne({ id });
      const cost = ctx.store.state.director?.estimates?.[kind]?.[id];
      const known = Number.isFinite(cost);
      const over = known && Number.isFinite(d.ceiling) ? (d.spent ?? 0) + cost - d.ceiling : NaN;
      if (!(over <= 0)) {
        const more = !known ? null : Number.isFinite(over) ? over : cost;
        await dir(ctx, (x) => { x.stop = "ceiling"; x.raiseNeed = more; x.raiseFor = known ? null : id; });
        return { go: false, cost: null, refund: async () => {},
          why: known ? `That take needs ${Math.round(more * 10) / 10} more credits than the ceiling allows. Raise it to make the take.` : "That take's cost isn't known, so it wasn't made." };
      }
      await dir(ctx, (x) => { Object.assign(x, addSpend(x, cost)); });
      // The take didn't start after all: the spend is given back, on this film's store.
      return { go: true, cost, refund: () => dir(ctx, (x) => { Object.assign(x, addSpend(x, -cost)); }) };
    },

    // For the view: the ElevenLabs cost of each sound effect that needs its fallback. Asking is free; an item
    // still on Stable Audio is moved to ElevenLabs first so its cost can be asked (no take starts here).
    async sfxCosts() {
      const ctx = c();
      const out = {};
      for (const x of ctx.store.state.audio?.sfx ?? []) {
        if (!sfxNeedsFallback(ctx, x)) continue;
        try {
          if (x.source !== "elevenlabs") await fns.editItem(ctx.store, x.id, { source: "elevenlabs" });
          const item = ctx.store.state.audio.sfx.find((y) => y.id === x.id);
          const sig = nodeSig("sfx", item);
          if (item.est?.sig === sig && item.node?.sig === sig && Number.isFinite(item.est.credits)) { out[x.id] = item.est.credits; continue; }
          if (estFailed.get(x.id) === sig) { out[x.id] = null; continue; }
          try { out[x.id] = await fns.getEstimate(ctx, x.id); } catch { estFailed.set(x.id, sig); out[x.id] = null; }
        } catch { out[x.id] = null; }
      }
      return out;
    },
  };
  return ops;
}
