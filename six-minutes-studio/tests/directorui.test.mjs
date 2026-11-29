import { test } from "node:test";
import assert from "node:assert/strict";
import { directorPanel, startLine, RUN_HERE } from "../js/ui/director.js";

function withDom(fn) {
  const mk = (tag) => {
    const el = { tag, attrs: {}, children: [], listeners: {}, style: {}, className: "", textContent: "", hidden: false, value: "",
      setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] ?? null; },
      addEventListener(k, f) { (this.listeners[k] ||= []).push(f); },
      append(...k) { this.children.push(...k); }, replaceChildren(...k) { this.children = [...k]; } };
    Object.setPrototypeOf(el, globalThis.Node.prototype);
    return el;
  };
  globalThis.Node = class {};
  globalThis.document = { createElement: mk, createTextNode: (t) => ({ t }) };
  return Promise.resolve().then(fn).finally(() => { delete globalThis.document; delete globalThis.Node; });
}
const all = (el, pred, out = []) => {
  if (!el || typeof el !== "object") return out;
  if (pred(el)) out.push(el);
  for (const c of el.children ?? []) all(c, pred, out);
  return out;
};
const textOf = (el) => (el.textContent ?? "") + (el.children ?? []).map((c) => (c.t ?? textOf(c))).join("");
const buttons = (el) => all(el, (x) => x.tag === "button");
const byText = (el, t) => buttons(el).filter((b) => textOf(b) === t);
const click = (el) => { for (const f of el.listeners.click ?? []) f({}); };
const recorder = (calls) => new Proxy({ preview: () => "blob:x", audioPlayer: () => ({ t: "player" }) }, { get: (o, k) => o[k] ?? ((...a) => { calls.push([k, ...a]); }) });

const take = (n, file, o = {}) => ({ n, file, status: "done", ...o });
const dir = (o = {}) => ({ on: true, paused: false, runner: "PC-1", stop: null, done: {}, ceiling: null, spent: 0, raiseNeed: null,
  estimates: { shots: { A: 4, B: null }, clips: {} }, picks: {}, library: {}, previews: {}, sheetOnly: null, error: null, ...o });
const mk = (d, st = {}, o = {}) => ({ state: { director: d, assets: [], ...st }, steps: [{ key: "mix", label: "First mix", status: "done" }], view: {}, thisComputer: "PC-1", runnerSeen: true, costs: { scores: 6, portraits: 8 }, ...o });
const render = (m, calls = []) => directorPanel(m, recorder(calls));

test("off shows the start button with both costs", () => withDom(() => {
  const calls = [];
  const el = render({ state: { director: null }, costs: { scores: 6, portraits: null } }, calls);
  assert.match(textOf(el), /two scores in ElevenLabs \(6 credits\) and two portraits \(\? credits\); nothing else paid until you approve the first mix\./);
  click(byText(el, "Let Claude make the film")[0]);
  assert.deepEqual(calls, [["start"]]);
  assert.equal(startLine({ scores: 1, portraits: 2 }).includes("(2 credits)"), true);
}));

test("stop 1 needs a portrait before Approve", () => withDom(() => {
  const calls = [];
  const st = { audio: { score: { chosen: 1, takes: [take(1, "a.mp3"), take(2, "b.mp3")] } }, mix: { mix: { files: { mp3: "m.mp3" }, at: 1 } },
    presenter: { portraits: { chosen: 0, takes: [take(1, "p1.png"), take(2, "p2.png")] } } };
  const d = dir({ stop: "mix", previews: { 2: "pv.mp3" }, picks: { SCORE: { reason: "Warmer" } } });
  let el = render(mk(d, st), calls);
  assert.equal(byText(el, "Approve the mix")[0].disabled, true);
  assert.match(textOf(el), /Up to 8 credits for pictures and on camera; 1 cost unknown/);
  assert.equal(byText(el, "Use this one").length, 2);
  click(byText(el, "Use this score")[0]);
  click(byText(el, "Another look (8 credits)")[0]);
  assert.deepEqual(calls, [["useScore", 2], ["anotherLook"]]);
  st.presenter.portraits.chosen = 2;
  el = render(mk(d, st), calls);
  const ok = byText(el, "Approve the mix")[0];
  assert.ok(!ok.disabled);
  click(ok);
  assert.deepEqual(calls.at(-1), ["approveStop", "mix", { ceiling: 8 }]);
}));

test("contact sheet lists clips in film order with reasons", () => withDom(() => {
  const calls = [];
  const a = (id, i, o = {}) => ({ id, kind: "broll", tool: "higgsfield", line: `Line ${id}`, lineIndex: i, chosen: 1, takes: [take(1, `${id}.png`, { tool: "higgsfield" }), take(2, `${id}b.png`)], ...o });
  const st = { assets: [a("B", 2), a("A", 1), a("C", 3, { takes: [{ n: 1, status: "failed" }], chosen: 1 })] };
  const d = dir({ stop: "sheet", picks: { A: { n: 1, runnerUp: 2, reason: "Cleaner" } }, library: { B: { match: { id: "L1", file: "l.mp4", description: "x" } } } });
  const el = render(mk(d, st), calls);
  const t = textOf(el);
  assert.ok(t.indexOf("Line A") < t.indexOf("Line B") && t.indexOf("Line B") < t.indexOf("Line C"));
  assert.match(t, /Claude: Cleaner/);
  assert.match(t, /Higgsfield/);
  assert.match(t, /Couldn't be made/);
  assert.equal(byText(el, "Use the library clip").length, 1);
  click(byText(el, "Swap")[0]);
  click(byText(el, "Use the library clip")[0]);
  assert.deepEqual(calls, [["swap", "A"], ["useLibrary", "B"]]);
  assert.equal(byText(el, "Approve the pictures").length, 1);
}));

test("sheetOnly shows only those clips", () => withDom(() => {
  const a = (id, i) => ({ id, kind: "broll", line: `Line ${id}`, lineIndex: i, chosen: 1, takes: [take(1, `${id}.png`)] });
  const el = render(mk(dir({ stop: "sheet", sheetOnly: ["B"] }), { assets: [a("A", 1), a("B", 2)] }));
  assert.match(textOf(el), /Line B/);
  assert.doesNotMatch(textOf(el), /Line A/);
}));

test("other computer is read-only, with Run it here instead only when away", () => withDom(() => {
  const calls = [];
  const m = mk(dir({ stop: "mix" }), {}, { thisComputer: "LAPTOP" });
  let el = render(m, calls);
  assert.match(textOf(el), /Claude is running this film on PC-1\./);
  assert.equal(byText(el, "Approve the mix").length + byText(el, "Pause").length, 0);
  assert.equal(byText(el, RUN_HERE).length, 0);
  el = render({ ...m, runnerSeen: false }, calls);
  click(byText(el, RUN_HERE)[0]);
  assert.deepEqual(calls, [["takeOver"]]);
  // Paused but still seen: no takeover (the desktop may be working on it).
  el = render(mk(dir({ paused: true }), {}, { thisComputer: "LAPTOP" }));
  assert.equal(byText(el, RUN_HERE).length, 0);
}));

test("ceiling stop offers Raise by the need", () => withDom(() => {
  const calls = [];
  const el = render(mk(dir({ stop: "ceiling", raiseNeed: 12, ceiling: 20, spent: 19, error: { text: "Oops" } })), calls);
  assert.match(textOf(el), /The next job needs 12 more credits\./);
  assert.match(textOf(el), /Credits: 19 of 20/);
  assert.match(textOf(el), /Oops/);
  click(byText(el, "Raise by 12")[0]);
  assert.deepEqual(calls, [["raise", 12]]);
}));

test("stop 3 shows clips with sync line and the three buttons", () => withDom(() => {
  const calls = [];
  const c = (id, ch) => ({ id, kind: "presenter", line: `Say ${id}`, chosen: 1, checkedTake: 1, voiceoverChanged: ch, takes: [take(1, `${id}.mp4`)] });
  const el = render(mk(dir({ stop: "oncam" }), { assets: [c("TC-1", false), c("TC-2", true)] }), calls);
  assert.match(textOf(el), /In sync with the voiceover/);
  assert.match(textOf(el), /The voiceover for this line changed/);
  click(byText(el, "Keep")[1]);
  click(byText(el, "Drop (voice-over instead)")[0]);
  assert.deepEqual(calls, [["keep", "TC-2"], ["drop", "TC-1"]]);
}));

test("badges: library take, and Couldn't be made only when nothing usable or queued", () => withDom(() => {
  const a = (id, i, takes, chosen = 1) => ({ id, kind: "broll", line: `Line ${id}`, lineIndex: i, chosen, takes });
  const st = { assets: [
    a("A", 1, [take(1, "a.mp4", { tool: "library" })]),
    a("B", 2, [{ n: 1, status: "failed" }, { n: 2, status: "running" }], 2),
    a("C", 3, [{ n: 1, status: "failed" }, take(2, "c.png")], 2),
    a("D", 4, [{ n: 1, status: "failed" }]),
  ] };
  const el = render(mk(dir({ stop: "sheet" }), st));
  const heads = all(el, (x) => x.className === "dhead").map(textOf);
  assert.match(heads[0], /From the library/);
  assert.doesNotMatch(heads[1], /Couldn't/);
  assert.doesNotMatch(heads[2], /Couldn't/);
  assert.match(heads[3], /Couldn't be made/);
}));

test("stop 1: ceiling must be a positive number; no portraits needed without portraits", () => withDom(() => {
  const calls = [];
  const el = render(mk(dir({ stop: "mix", ceiling: 5 }), { audio: { score: { chosen: 1, takes: [take(1, "a.mp3")] } } }), calls);
  const ok = byText(el, "Approve the mix")[0];
  assert.ok(!ok.disabled);
  const box = all(el, (x) => x.tag === "input")[0];
  for (const bad of ["", "0", "-3", "abc"]) {
    box.value = bad;
    for (const f of box.listeners.input ?? []) f({});
    assert.equal(ok.disabled, true, `value ${JSON.stringify(bad)}`);
    click(ok);
  }
  assert.deepEqual(calls, []);
  box.value = "7";
  for (const f of box.listeners.input ?? []) f({});
  assert.ok(!ok.disabled);
  click(ok);
  assert.deepEqual(calls, [["approveStop", "mix", { ceiling: 7 }]]);
}));

test("ceiling stop with an unknown need has no Raise button", () => withDom(() => {
  const calls = [];
  const el = render(mk(dir({ stop: "ceiling", raiseNeed: null })), calls);
  assert.match(textOf(el), /The next job's cost isn't known\./);
  assert.equal(buttons(el).filter((b) => /^Raise/.test(textOf(b))).length, 0);
  click(byText(el, "Pause")[1] ?? byText(el, "Pause")[0]);
  assert.ok(calls.every((c) => c[0] !== "raise"));
}));

test("a press that failed shows its message, on or off", () => withDom(() => {
  assert.match(textOf(render(mk(dir(), {}, { uiError: "Couldn't start: no photos." }))), /Couldn't start: no photos\./);
  assert.match(textOf(render({ state: { director: null }, costs: {}, uiError: "Couldn't start: no photos." })), /Couldn't start: no photos\./);
}));

// ---- final review fixes ----
test("an unknown cost names the shot, with Carry on and Skip this one", () => withDom(() => {
  const calls = [];
  const el = render(mk(dir({ stop: "ceiling", raiseNeed: null, raiseFor: "HF-07" })), calls);
  assert.match(textOf(el), /HF-07's cost isn't known\./);
  click(byText(el, "Carry on")[0]);
  click(byText(el, "Skip this one")[0]);
  assert.deepEqual(calls, [["carryOn"], ["skip"]]);
}));

test("while a take on the sheet is being made, Approve waits for it", () => withDom(() => {
  const calls = [];
  const a = (id, i, takes) => ({ id, kind: "broll", line: `Line ${id}`, lineIndex: i, chosen: takes.length, takes });
  const st = { assets: [a("HF-01", 1, [take(1, "a.png")]), a("HF-02", 2, [take(1, "b.png"), { n: 2, status: "running" }])] };
  let el = render(mk(dir({ stop: "sheet" }), st), calls);
  let ok = byText(el, "Approve the pictures")[0];
  assert.equal(ok.disabled, true);
  assert.match(textOf(el), /Waiting for HF-02's new take/);
  // A take being started (in the job list, not yet saved) counts too.
  st.assets[1].takes[1].status = "done";
  el = render(mk(dir({ stop: "sheet" }), st, { view: { busyIds: ["HF-01"] } }), calls);
  assert.match(textOf(el), /Waiting for HF-01's new take/);
  el = render(mk(dir({ stop: "sheet" }), st), calls);
  ok = byText(el, "Approve the pictures")[0];
  assert.ok(!ok.disabled);
  // Stop 3 the same way.
  const c = { id: "TC-1", kind: "presenter", line: "Say", chosen: 2, takes: [take(1, "c.mp4"), { n: 2, status: "queued" }] };
  el = render(mk(dir({ stop: "oncam" }), { assets: [c] }), calls);
  assert.equal(byText(el, "Approve on camera")[0].disabled, true);
  assert.match(textOf(el), /Waiting for TC-1's new take/);
}));

test("after the Part 2 handover the panel says so and has no Pause", () => withDom(() => {
  const el = render(mk(dir({ done: { mix: 1, sheet: 2, oncam: 3, part2: 4 } })));
  assert.match(textOf(el), /Part 2 is handed over\. Building the film on the desktop comes in the next version of Studio\./);
  assert.equal(byText(el, "Pause").length, 0);
}));

test("Use the library clip shows only when the chosen take isn't the library one", () => withDom(() => {
  const match = { id: "L1", file: "l.mp4", description: "x" };
  const a = (takes, chosen) => ({ id: "B", kind: "broll", line: "Line B", lineIndex: 1, chosen, takes });
  const d = dir({ stop: "sheet", library: { B: { match } } });
  let el = render(mk(d, { assets: [a([take(1, "l.mp4", { tool: "library" })], 1)] }));
  assert.equal(byText(el, "Use the library clip").length, 0);
  el = render(mk(d, { assets: [a([take(1, "l.mp4", { tool: "library" }), take(2, "b.png")], 2)] }));
  assert.equal(byText(el, "Use the library clip").length, 1);
}));

test("the start press waits for both costs", () => withDom(() => {
  const calls = [];
  const lines = { presenter: { lines: [{ id: "2" }] } };
  // Unknown costs: Get the costs, and the start is greyed.
  let el = render({ state: { director: null, ...lines }, costs: { scores: null, portraits: 8 } }, calls);
  assert.equal(byText(el, "Let Claude make the film")[0].disabled, true);
  click(byText(el, "Let Claude make the film")[0]);
  click(byText(el, "Get the costs")[0]);
  assert.deepEqual(calls, [["getCosts"]]);
  el = render({ state: { director: null, ...lines }, costs: { scores: 6, portraits: null, getting: true } }, calls);
  assert.match(textOf(el), /Getting the costs…/);
  assert.equal(byText(el, "Get the costs").length, 0);
  assert.equal(byText(el, "Let Claude make the film")[0].disabled, true);
  // Both known: the start goes.
  el = render({ state: { director: null, ...lines }, costs: { scores: 6, portraits: 8 } }, calls);
  assert.ok(!byText(el, "Let Claude make the film")[0].disabled);
  // No on-camera lines: no portraits, so only the score cost is needed.
  el = render({ state: { director: null }, costs: { scores: 6, portraits: null } }, calls);
  assert.ok(!byText(el, "Let Claude make the film")[0].disabled);
}));

test("stop 3 says In sync only for a finished take that was checked", () => withDom(() => {
  const c = (id, o) => ({ id, kind: "presenter", line: `Say ${id}`, chosen: 1, takes: [take(1, `${id}.mp4`)], ...o });
  const el = render(mk(dir({ stop: "oncam" }), { assets: [c("TC-1", { checkedTake: 1 }), c("TC-2", {}), c("TC-3", { takes: [{ n: 1, status: "failed" }] })] }));
  const rows = all(el, (x) => x.className === "dclip").map(textOf);
  assert.match(rows[0], /In sync with the voiceover/);
  assert.doesNotMatch(rows[1], /In sync/);
  assert.match(rows[1], /Not checked against the voiceover yet/);
  assert.doesNotMatch(rows[2], /In sync/);
}));
