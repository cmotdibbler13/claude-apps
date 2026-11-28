import { test } from "node:test";
import assert from "node:assert/strict";
import { archiveModel, archiveSection, EMPTY, REFUSED, HANDED_OVER, NO_LIST, GONE, KEEP } from "../js/ui/archive.js";
import { reviewModel, render } from "../js/ui/review.js";
import { part1Model } from "../js/ui/part1.js";

// A stub DOM with just enough for h(), the fold button and click handlers.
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
const recorder = (calls) => new Proxy({}, { get: (o, k) => (...a) => { calls.push([k, ...a]); } });

const item = (o = {}) => ({ id: "A1", item: "Coal tar works, 1890s", from: "script", words: [], where: "Clip 03", picks: [], chosen: null, handedOver: false, refused: false, ...o });
const result = (o = {}) => ({ pageid: 11, title: "Coal works", width: 2400, height: 1600, licence: "Public domain", author: "unknown author", kind: "pd", bySa: false, small: false, check: null,
  credit: "Coal works, public domain, via Wikimedia Commons", thumbFile: "D:\\F\\studio\\tmp\\archive_thumbs\\11.jpg", ...o });

test("archive: no list in the script", () => {
  const m = archiveModel({ archive: { items: [], noList: true } });
  assert.equal(m.noList, NO_LIST);
  assert.equal(NO_LIST, "No archive list found in the script");
  assert.deepEqual(m.rows, []);
});

test("archive: an item with results shows size, licence, author and badges in order", () => {
  const results = new Map([["A1", [
    result(),
    result({ pageid: 12, width: 640, height: 480, licence: "CC BY-SA 4.0", author: "J. Smith", kind: "bysa", bySa: true, small: true, check: "Check: trademarked", thumbFile: "t12.jpg" }),
    result({ pageid: 13, kind: "by", licence: "CC BY 2.0", thumbFile: undefined }),
  ]]]);
  const m = archiveModel({ archive: { items: [item({ words: ["coal tar works", "gas works 1890"] })] }, results, ui: { thumbUrls: new Map([["t12.jpg", "blob:12"]]) } });
  const row = m.rows[0];
  assert.equal(row.item, "Coal tar works, 1890s");
  assert.equal(row.where, "Clip 03");
  assert.equal(row.searched, true);
  assert.equal(row.message, null);
  assert.equal(row.words, "coal tar works / gas works 1890");
  const [a, b, c] = row.results;
  assert.equal(a.size, "2400×1600");
  assert.deepEqual(a.badges, ["Public domain"]);
  assert.equal(a.thumb, null);
  assert.deepEqual(b.badges, ["CC BY-SA: not on the newspaper", "Small: use as a card", "Check: trademarked"]);
  assert.equal(b.thumb, "blob:12");
  assert.equal(b.author, "J. Smith");
  assert.equal(b.licence, "CC BY-SA 4.0");
  assert.deepEqual(c.badges, ["CC BY"]);
  assert.deepEqual(m.files.sort(), ["D:\\F\\studio\\tmp\\archive_thumbs\\11.jpg"]);
});

test("archive: not yet searched shows Find pictures, no grid and no message", () => {
  const row = archiveModel({ archive: { items: [item()] } }).rows[0];
  assert.equal(row.searched, false);
  assert.equal(row.showFind, true);
  assert.equal(row.message, null);
  assert.deepEqual(row.results, []);
});

test("archive: an empty search and a refused item give their messages", () => {
  const empty = archiveModel({ archive: { items: [item()] }, results: new Map([["A1", []]]) }).rows[0];
  assert.equal(empty.message, EMPTY);
  assert.equal(EMPTY, "Nothing on Wikimedia: try other words, or the Links tab");
  const refused = archiveModel({ archive: { items: [item({ refused: true })] }, results: new Map([["A1", [result()]]]) }).rows[0];
  assert.equal(refused.message, REFUSED);
  assert.equal(REFUSED, "Wikimedia refused this; it's in the Links tab");
  assert.equal(refused.results.length, 1);
  // Refused before this session: still said, with Search again.
  const old = archiveModel({ archive: { items: [item({ refused: true })] } }).rows[0];
  assert.equal(old.message, REFUSED);
  assert.equal(old.searched, true);
});

test("archive: a chosen pick shows Change; Change shows the grid again; handed over is said", () => {
  const pick = { n: 1, file: "D:\\F\\archive\\coal.jpg", title: "Coal works", licence: "Public domain", credit: "Coal works, public domain, via Wikimedia Commons" };
  const a = { items: [item({ picks: [pick], chosen: 1 })] };
  const m = archiveModel({ archive: a, ui: { thumbUrls: new Map([[pick.file, "blob:c"]]) } });
  const row = m.rows[0];
  assert.deepEqual(row.chosen, { title: "Coal works", licence: "Public domain", credit: pick.credit, file: pick.file, thumbFile: pick.file, thumb: "blob:c" });
  assert.equal(row.showFind, false);
  assert.equal(row.handedOver, null);
  assert.equal(archiveModel({ archive: a, ui: { changing: new Set(["A1"]) } }).rows[0].showFind, true);
  const ho = archiveModel({ archive: { items: [item({ picks: [{ ...pick, file: null }], chosen: 1, handedOver: true })] } }).rows[0];
  assert.equal(ho.handedOver, HANDED_OVER);
  assert.equal(HANDED_OVER, "Handed over: download it yourself");
  assert.equal(ho.chosen.thumb, null);
});

test("archive: a gone item has its tag; busy and errors per row", () => {
  const m = archiveModel({ archive: { items: [item({ gone: true }), item({ id: "A2", item: "Mine", from: "jon" })] }, busy: new Set(["A2"]), errors: new Map([["A1", "Claude is unavailable."]]) });
  assert.equal(m.rows[0].gone, GONE);
  assert.equal(GONE, "no longer in the script");
  assert.equal(m.rows[0].error, "Claude is unavailable.");
  assert.equal(m.rows[1].gone, null);
  assert.equal(m.rows[1].busy, true);
});

test("archive DOM: Use this per result calls use(id, pageid); Search again splits the words", () => withDom(() => {
  const results = new Map([["A1", [result(), result({ pageid: 12, thumbFile: "t12.jpg" })]]]);
  const calls = [];
  const el = archiveSection(archiveModel({ archive: { items: [item({ words: ["coal tar", "gas works"] })] }, results, ui: { thumbUrls: new Map([["t12.jpg", "blob:12"]]) } }), recorder(calls));
  assert.equal(el.attrs["aria-label"], "Archive pictures");
  const uses = byText(el, "Use this");
  assert.equal(uses.length, 2);
  click(uses[1]);
  assert.deepEqual(calls.at(-1), ["use", "A1", 12]);
  const txt = textOf(el);
  assert.match(txt, /2400×1600/);
  assert.match(txt, /Public domain/);
  const box = all(el, (x) => x.tag === "input" && x.attrs["aria-label"]?.startsWith("Search words"))[0];
  assert.equal(box.value, "coal tar / gas works");
  box.value = " coal tar works /  old gas works ";
  for (const f of box.listeners.input ?? []) f({});
  assert.deepEqual(calls.at(-1), ["editWords", "A1", " coal tar works /  old gas works "]);
  click(byText(el, "Search again")[0]);
  assert.deepEqual(calls.at(-1), ["find", "A1", ["coal tar works", "old gas works"]]);
  // A thumbnail opens the file; a missing one is a grey box.
  const imgs = all(el, (x) => x.tag === "img");
  assert.equal(imgs.length, 1);
  assert.equal(imgs[0].src, "blob:12");
  assert.equal(all(el, (x) => String(x.className).includes("athumb none")).length, 1);
}));

test("archive DOM: Find pictures, Change, a busy row, the messages and Add a picture", () => withDom(() => {
  const pick = { n: 1, file: null, title: "Coal works", licence: "CC BY 2.0", credit: "Coal works, A, CC BY 2.0, via Wikimedia Commons" };
  const a = { items: [item(), item({ id: "A2", item: "Pithead", picks: [pick], chosen: 1, handedOver: true, gone: true }), item({ id: "A3", item: "Kiln", refused: true })] };
  const calls = [];
  const el = archiveSection(archiveModel({ archive: a, busy: new Set(["A3"]) }), recorder(calls));
  const txt = textOf(el);
  assert.match(txt, /no longer in the script/);
  assert.match(txt, /Handed over: download it yourself/);
  assert.match(txt, /Wikimedia refused this; it's in the Links tab/);
  assert.match(txt, /Coal works, A, CC BY 2\.0, via Wikimedia Commons/);
  click(byText(el, "Find pictures")[0]);
  assert.deepEqual(calls.at(-1), ["find", "A1"]);
  click(byText(el, "Change")[0]);
  assert.deepEqual(calls.at(-1), ["change", "A2"]);
  assert.equal(byText(el, "Search again")[0].disabled, true);
  const add = byText(el, "Add a picture")[0];
  const [what, words, where] = all(el, (x) => x.tag === "input" && String(x.attrs.id ?? "").startsWith("arch-add-"));
  what.value = "My photo"; words.value = "old pit / colliery"; where.value = "Clip 5";
  click(add);
  assert.deepEqual(calls.at(-1), ["add", { item: "My photo", words: ["old pit", "colliery"], where: "Clip 5" }]);
}));

test("archive DOM: no list says so and still offers Add a picture", () => withDom(() => {
  const el = archiveSection(archiveModel({ archive: { items: [], noList: true } }), recorder([]));
  assert.match(textOf(el), /No archive list found in the script/);
  assert.equal(byText(el, "Add a picture").length, 1);
}));

test("review: the archive section sits after Part 2 and before B-roll, also with no shot list", () => withDom(() => {
  const state = { assets: [{ id: "HF-01", kind: "broll", takes: [], approved: false, line: "x", desc: "d" }], archive: { items: [item()] } };
  const labels = (st) => {
    const el = document.createElement("div");
    render(el, reviewModel({ film: { title: "F", dir: "D" }, state: st }), recorder([]));
    return el.children.map((c) => c.attrs?.["aria-label"] ?? c.className);
  };
  const full = labels(state);
  assert.ok(full.indexOf("Archive pictures") > full.findIndex((x) => String(x).startsWith("sum")));
  assert.equal(full.indexOf("Archive pictures") + 1, full.indexOf("B-roll"));
  const none = labels({ assets: [], archive: { items: [item()] } });
  assert.equal(none.indexOf("Archive pictures") + 1, none.indexOf("B-roll"));
  assert.ok(reviewModel({ film: { title: "F" }, state }).archive.rows.length === 1);
}));

test("archive: a chosen pick previews from its thumbnail, and from the original only when the thumbnail is missing", () => {
  const dir = "D:\\F\\studio\\tmp\\archive_thumbs";
  const pick = { n: 1, pageid: 11, file: "D:\\F\\archive\\coal.tif.jpg", title: "Coal", licence: "Public domain", credit: "c" };
  const a = { items: [item({ picks: [pick], chosen: 1 })] };
  const m = archiveModel({ archive: a, ui: { thumbDir: dir } });
  assert.equal(m.rows[0].chosen.thumbFile, `${dir}\\11.jpg`);
  assert.deepEqual(m.files, [`${dir}\\11.jpg`]);
  const gone = archiveModel({ archive: a, ui: { thumbDir: dir, missing: new Set([`${dir}\\11.jpg`]) } });
  assert.deepEqual(gone.files, [pick.file]);
  // Handed over (no saved file): the thumbnail still gives a preview.
  const ho = archiveModel({ archive: { items: [item({ picks: [{ ...pick, file: null }], chosen: 1, handedOver: true })] }, ui: { thumbDir: dir, thumbUrls: new Map([[`${dir}\\11.jpg`, "blob:t"]]) } });
  assert.equal(ho.rows[0].chosen.thumb, "blob:t");
  assert.deepEqual(ho.files, []);
});

test("archive DOM: the chosen thumbnail opens the original; Keep this one shows while changing", () => withDom(() => {
  const dir = "D:\\F\\studio\\tmp\\archive_thumbs";
  const pick = { n: 1, pageid: 11, file: "D:\\F\\archive\\coal.jpg", title: "Coal", licence: "Public domain", credit: "c" };
  const a = { items: [item({ picks: [pick], chosen: 1 })] };
  const calls = [];
  const el = archiveSection(archiveModel({ archive: a, ui: { thumbDir: dir, thumbUrls: new Map([[`${dir}\\11.jpg`, "blob:t"]]) } }), recorder(calls));
  click(all(el, (x) => x.tag === "button" && String(x.className).includes("athumb"))[0]);
  assert.deepEqual(calls.at(-1), ["openThumb", pick.file]);
  assert.equal(byText(el, KEEP).length, 0);
  const ch = archiveSection(archiveModel({ archive: a, ui: { changing: new Set(["A1"]) } }), recorder(calls));
  assert.equal(KEEP, "Keep this one");
  assert.equal(byText(ch, "Change").length, 0);
  click(byText(ch, KEEP)[0]);
  assert.deepEqual(calls.at(-1), ["change", "A1"]);
  assert.equal(byText(ch, "Find pictures").length, 1);
}));

test("archive DOM: Add a picture is disabled while it saves", () => withDom(() => {
  const m = archiveModel({ archive: { items: [] }, ui: { saving: true } });
  assert.equal(m.saving, true);
  assert.equal(byText(archiveSection(m, recorder([])), "Add a picture")[0].disabled, true);
  assert.equal(byText(archiveSection(archiveModel({ archive: { items: [] } }), recorder([])), "Add a picture")[0].disabled ?? false, false);
}));

test("review: the Part-1-only view leaves the archive section out", () => withDom(() => {
  const el = document.createElement("div");
  const m = reviewModel({ film: { title: "F", dir: "D" }, state: { assets: [], archive: { items: [item()] } }, part1: part1Model({ state: { part1: { setup: { topic: "F" }, drafts: [] } } }) });
  assert.equal(m.part1Only, true);
  render(el, m, { part1: recorder([]), archive: recorder([]) });
  assert.equal(all(el, (x) => x.attrs?.["aria-label"] === "Archive pictures").length, 0);
}));

// ---- final review fixes ----

test("F1: the refused message hides over a saved chosen pick, shows while changing or with a handed-over pick", () => {
  const pick = { n: 1, file: "D:\\F\\archive\\coal.jpg", title: "Coal works", licence: "Public domain", credit: "c" };
  const a = { items: [item({ refused: true, picks: [pick], chosen: 1 })] };
  assert.equal(archiveModel({ archive: a }).rows[0].message, null);
  assert.equal(archiveModel({ archive: a, ui: { changing: new Set(["A1"]) } }).rows[0].message, REFUSED);
  const ho = { items: [item({ refused: true, handedOver: true, picks: [{ ...pick, file: null }], chosen: 1 })] };
  assert.equal(archiveModel({ archive: ho }).rows[0].message, REFUSED);
});

test("M10: an empty author leaves no dangling separator", () => withDom(() => {
  const results = new Map([["A1", [result({ author: "" })]]]);
  const el = archiveSection(archiveModel({ archive: { items: [item()] }, results }), recorder([]));
  const metas = all(el, (x) => x.className === "ameta").map(textOf);
  assert.deepEqual(metas, ["2400×1600 · Public domain"]);
}));
