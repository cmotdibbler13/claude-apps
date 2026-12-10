// Review, Claude directs: the panel at the top of a film's Review. Pure rendering: every button is an action.
import { h, btn, mediaEl } from "./dom.js";
import { orderByScript } from "../shots.js";
import { proposedCeiling } from "../director/ceiling.js";
import { VOICEOVER_CHANGED } from "../presenter.js";

export const START = "Let Claude make the film";
export const CEILING_NEEDED = "Enter the most credits to spend";
export const RUN_HERE = "Run it here instead";
export const GET_COSTS = "Get the costs";
export const GETTING_COSTS = "Getting the costs…";
export const HANDED_OVER = "Part 2 is handed over. Building the film on the desktop comes in the next version of Studio.";
export const BADGE = { library: "From the library", higgsfield: "Higgsfield", failed: "Couldn't be made" };
const STATUS_WORD = { done: "Done", running: "Working", waiting: "Waiting for you", todo: "To do" };
const VIDEO = /\.(mp4|mov|webm|mkv|m4v)$/i;
const STOP_TITLE = { mix: "Stop 1: the first mix", sheet: "Stop 2: the contact sheet", oncam: "Stop 3: on camera", ceiling: "The credit ceiling" };

const cost = (n) => (Number.isFinite(n) ? String(Math.round(n * 10) / 10) : "?");
export const startLine = (costs = {}) =>
  `Makes two scores in ElevenLabs (${cost(costs.scores)} credits) and two portraits (${cost(costs.portraits)} credits); nothing else paid until you approve the first mix.`;

const live = (t) => t?.status === "queued" || t?.status === "running";
// The first item shown at a stop with a take being made (or started: view.busyIds), or null.
const makingOne = (items, busyIds = []) => items.find((a) => (a.takes ?? []).some(live) || busyIds.includes(a.id)) ?? null;
// Approve at a stop, greyed while a take on it is being made (a redo the user asked for).
function approveRow(label, kind, items, m, actions) {
  const making = makingOne(items, m.view?.busyIds ?? []);
  return h("div", { class: "row" },
    btn(label, () => { if (!making) actions.approveStop(kind); }, { disabled: !!making }),
    making ? h("span", { class: "hist", text: `Waiting for ${making.id}'s new take` }) : null);
}

const chosenTake = (a, n) => (a.takes ?? []).find((t) => t.n === (n ?? a.chosen)) ?? null;
const doneFile = (t) => (t?.status === "done" && t.file ? t.file : null);
const media = (file, actions, label) => (file ? mediaEl(file, VIDEO.test(file), actions.preview, label) : null);

function badgeOf(asset, take, d) {
  if (!take || take.status !== "done") {
    const ts = asset.takes ?? [];
    const failed = take?.status === "failed" || (!ts.some((t) => t.status === "done" || t.status === "queued" || t.status === "running") && ts.some((t) => t.status === "failed"));
    return failed ? BADGE.failed : null;
  }
  if (take.tool === "library" || take.from === "library" || (d.library?.[asset.id]?.match && take.file === d.library[asset.id].match.file)) return BADGE.library;
  return take.tool === "higgsfield" ? BADGE.higgsfield : null;
}

// A note box with a button that stays off until something is typed.
function noteRedo(label, onGo) {
  const input = h("input", { type: "text", class: "dnote", "aria-label": "Note for the redo", placeholder: "What should change?" });
  const go = btn(label, () => { const t = String(input.value ?? "").trim(); if (t) onGo(t); }, { ghost: true, disabled: true });
  input.addEventListener("input", () => { go.disabled = String(input.value ?? "").trim() === ""; });
  return h("div", { class: "row" }, input, go);
}

function stepList(steps) {
  return h("ol", { class: "dsteps" }, steps.map((s) => h("li", { class: `dstep ${s.status}` }, h("span", { class: "dst", text: STATUS_WORD[s.status] ?? s.status }), " ", s.label)));
}

function stop1(m, actions) {
  const { state: st, costs } = m;
  const d = st.director;
  const sc = st.audio?.score;
  const mixFile = st.mix?.mix?.files?.mp3 ?? st.mix?.mix?.files?.wav ?? null;
  const pick = d.picks?.SCORE ?? null;
  const others = (sc?.takes ?? []).filter((t) => t.status === "done" && t.n !== sc.chosen);
  const pt = st.presenter?.portraits?.takes ?? [];
  const portraits = pt.filter((t) => t.status === "done" && t.file);
  const hasPortraits = pt.length > 0;
  const chosenPortrait = st.presenter?.portraits?.chosen > 0;
  const est = proposedCeiling(d.estimates);
  const ceilingBox = h("input", { type: "number", min: "0", class: "dceil", "aria-label": "Credit ceiling" });
  ceilingBox.value = String(d.ceiling ?? est.total);
  const validCeiling = () => { const v = String(ceilingBox.value ?? "").trim(); return v !== "" && Number.isFinite(Number(v)) && Number(v) > 0; };
  const approve = btn("Approve the mix", () => { if (validCeiling()) actions.approveStop("mix", { ceiling: Number(ceilingBox.value) }); }, { disabled: (hasPortraits && !chosenPortrait) || !validCeiling() });
  const needCeiling = h("p", { class: "err", text: CEILING_NEEDED, hidden: validCeiling() });
  ceilingBox.addEventListener("input", () => { approve.disabled = (hasPortraits && !chosenPortrait) || !validCeiling(); needCeiling.hidden = validCeiling(); });
  return h("div", { class: "dstop" },
    h("h3", { text: STOP_TITLE.mix }),
    mixFile ? h("div", { class: "mplayer" }, actions.audioPlayer?.("mix", mixFile, `${mixFile}#${st.mix.mix.at ?? ""}`, "the first mix")) : null,
    pick?.reason ? h("p", { class: "hist", text: `Claude's score pick: ${pick.reason}` }) : null,
    others.map((t) => h("div", { class: "drow" },
      h("span", { text: `Score take ${t.n}` }),
      d.previews?.[t.n] ? actions.audioPlayer?.("preview", d.previews[t.n], `${d.previews[t.n]}#${t.n}`, `score take ${t.n} with the voiceover`) : null,
      btn("Use this score", () => actions.useScore(t.n), { ghost: true }))),
    hasPortraits ? h("div", { class: "dportraits" },
      h("h4", { text: "Portraits" }),
      portraits.map((t) => h("div", { class: "dcard" }, media(t.file, actions, `portrait ${t.n}`),
        btn("Use this one", () => actions.usePortrait(t.n), { ghost: st.presenter.portraits.chosen !== t.n }))),
      btn(`Another look (${cost(costs?.portraits)} credits)`, () => actions.anotherLook(), { ghost: true }),
      chosenPortrait ? null : h("p", { class: "hist", text: "Choose a portrait before you approve." })) : null,
    h("label", { class: "dceilrow" }, `Up to ${cost(est.total)} credits for pictures and on camera; ${est.unknown} cost${est.unknown === 1 ? "" : "s"} unknown `, ceilingBox),
    needCeiling,
    h("div", { class: "row" }, approve));
}

function clipsFor(state, only) {
  const list = orderByScript((state.assets ?? []).filter((a) => !a.removedAt && a.kind !== "presenter"));
  return only ? list.filter((a) => only.includes(a.id)) : list;
}

function stop2(m, actions) {
  const d = m.state.director;
  const shown = clipsFor(m.state, d.sheetOnly);
  const rows = shown.map((a) => {
    const pk = d.picks?.[a.id] ?? null;
    const take = chosenTake(a, pk?.n);
    const up = pk?.runnerUp != null ? chosenTake(a, pk.runnerUp) : null;
    const badge = badgeOf(a, take, d);
    const match = d.library?.[a.id]?.match ?? null;
    return h("li", { class: "dclip" },
      h("div", { class: "dhead" }, h("strong", { text: a.id }), " ", badge ? h("span", { class: "dbadge", text: badge }) : null),
      h("blockquote", { class: "line", text: a.line ?? "" }),
      take ? h("div", { class: "dcard" }, h("span", { class: "hist", text: `Chosen: take ${take.n}` }), media(doneFile(take), actions, `${a.id} take ${take.n}`)) : h("p", { class: "hist", text: "No picture yet" }),
      up ? h("div", { class: "dcard" }, h("span", { class: "hist", text: `Runner-up: take ${up.n}` }), media(doneFile(up), actions, `${a.id} take ${up.n}`)) : null,
      pk?.reason ? h("p", { class: "hist", text: `Claude: ${pk.reason}` }) : null,
      h("div", { class: "row" },
        up ? btn("Swap", () => actions.swap(a.id), { ghost: true }) : null,
        match && badge !== BADGE.library ? btn("Use the library clip", () => actions.useLibrary(a.id), { ghost: true }) : null),
      noteRedo("Redo with a note", (note) => actions.redo(a.id, note)));
  });
  return h("div", { class: "dstop" }, h("h3", { text: STOP_TITLE.sheet }), h("ol", { class: "dsheet" }, rows), approveRow("Approve the pictures", "sheet", shown, m, actions));
}

function stop3(m, actions) {
  const clips = (m.state.assets ?? []).filter((a) => a.kind === "presenter" && !a.removedAt);
  const rows = clips.map((a) => {
    const t = chosenTake(a);
    // "In sync" only for a finished take that was checked against the voiceover (presenter.checkClipAudio).
    const finished = t?.status === "done";
    const sync = !finished ? null : a.voiceoverChanged ? VOICEOVER_CHANGED : a.checkedTake === t.n ? "In sync with the voiceover" : "Not checked against the voiceover yet";
    return h("li", { class: "dclip" },
      h("strong", { text: a.id }), h("blockquote", { class: "line", text: a.line ?? "" }),
      media(doneFile(t), actions, `${a.id} clip`),
      sync ? h("p", { class: a.voiceoverChanged ? "mflag" : "hist", text: sync }) : null,
      h("div", { class: "row" }, btn("Keep", () => actions.keep(a.id), { ghost: true }), btn("Drop (voice-over instead)", () => actions.drop(a.id), { ghost: true })),
      noteRedo("Redo with a note", (note) => actions.redo(a.id, note)));
  });
  return h("div", { class: "dstop" }, h("h3", { text: STOP_TITLE.oncam }), h("ol", { class: "dsheet" }, rows), approveRow("Approve on camera", "oncam", clips, m, actions));
}

// Over the ceiling: Raise by what is needed, or Pause. An unknown cost names what it is for (raiseFor): Carry on asks
// its cost again, Skip this one leaves it for Stop 2.
function ceilingStop(m, actions) {
  const { raiseNeed: need, raiseFor } = m.state.director;
  if (Number.isFinite(need) && need > 0) {
    return h("div", { class: "dstop" }, h("h3", { text: STOP_TITLE.ceiling }),
      h("p", { text: `The next job needs ${cost(need)} more credits.` }),
      h("div", { class: "row" }, btn(`Raise by ${cost(need)}`, () => actions.raise(need)), btn("Pause", () => actions.pause(), { ghost: true })));
  }
  return h("div", { class: "dstop" }, h("h3", { text: STOP_TITLE.ceiling }),
    h("p", { text: raiseFor ? `${raiseFor}'s cost isn't known.` : "The next job's cost isn't known." }),
    h("div", { class: "row" },
      btn("Carry on", () => actions.carryOn()),
      raiseFor ? btn("Skip this one", () => actions.skip(), { ghost: true }) : null,
      btn("Pause", () => actions.pause(), { ghost: true })));
}

const STOPS = { mix: stop1, sheet: stop2, oncam: stop3, ceiling: ceilingStop };

export function directorPanel(m, actions) {
  const d = m.state?.director;
  // m.uiError: the last panel press that failed (shown until the next press).
  const uiError = m.uiError ? h("p", { class: "err", text: m.uiError }) : null;
  if (!d?.on) {
    // The start press approves the two scores and the portraits, so both costs must be known first (portraits
    // only when the film has on-camera lines).
    const c = m.costs ?? {};
    const needPortraits = (m.state?.presenter?.lines ?? []).length > 0;
    const known = Number.isFinite(c.scores) && (!needPortraits || Number.isFinite(c.portraits));
    return h("section", { class: "panel director", "aria-label": "Claude directs" },
      h("h2", { text: "Claude directs" }), h("p", { text: startLine(c) }), uiError,
      c.getting ? h("p", { class: "hist", text: GETTING_COSTS }) : null,
      h("div", { class: "row" },
        btn(START, () => { if (known) actions.start(); }, { disabled: !known }),
        !known && !c.getting ? btn(GET_COSTS, () => actions.getCosts(), { ghost: true }) : null));
  }
  const mine = !d.runner || d.runner === m.thisComputer;
  const head = [h("h2", { text: "Claude directs" })];
  if (d.error?.text) head.push(h("p", { class: "err", text: d.error.text }));
  if (uiError) head.push(uiError);
  if (!mine) {
    const away = !m.runnerSeen; // never while that computer is seen, even paused (R13)
    return h("section", { class: "panel director readonly", "aria-label": "Claude directs" }, ...head,
      h("p", { text: `Claude is running this film on ${d.runner}.` }),
      d.stop ? h("p", { class: "hist", text: `Waiting for you: ${STOP_TITLE[d.stop]}.` }) : null,
      stepList(m.steps ?? []),
      away ? btn(RUN_HERE, () => actions.takeOver()) : null);
  }
  const over = !!d.done?.part2;
  return h("section", { class: "panel director", "aria-label": "Claude directs" }, ...head,
    h("p", { class: "hist", text: `Credits: ${cost(d.spent ?? 0)} of ${cost(d.ceiling)}` }),
    over ? h("p", { text: HANDED_OVER }) : d.paused ? btn("Carry on", () => actions.carryOn()) : btn("Pause", () => actions.pause(), { ghost: true }),
    stepList(m.steps ?? []),
    d.stop && STOPS[d.stop] ? STOPS[d.stop](m, actions) : null);
}
