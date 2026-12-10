import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeHost } from "./fake-host.mjs";
import { openWebLink } from "../js/archivelinks.js";
import { linksModel, linksFilm, render } from "../js/ui/links.js";
import { saveAsNames } from "../js/archive.js";

const DIR = "S:\\Films\\Film";
const fakeSpawn = () => {
  const calls = [];
  return { calls, spawn: (cmd, args) => { calls.push([cmd, args]); let ex; return { onOut() {}, onErr() {}, onExit(f) { ex = f; setTimeout(() => f(1)); }, kill() {} }; } };
};
const pick = (o = {}) => ({ n: 1, file: null, title: "Eddystone", author: "A. Hand", licence: "CC BY 4.0", page: "https://commons.wikimedia.org/wiki/File:E.jpg", original: "https://upload.wikimedia.org/x/E.jpg", credit: "Eddystone, A. Hand, CC BY 4.0, via Wikimedia Commons", ...o });
const it = (o = {}) => ({ id: "A1", item: "Eddystone lighthouse", from: "script", words: ["eddystone lighthouse"], where: "Clip 02", picks: [], chosen: null, handedOver: false, refused: false, ...o });

test("openWebLink hands the URL to rundll32 as one untouched argument and ignores exit code 1", async () => {
  const h = fakeSpawn();
  const url = "https://commons.wikimedia.org/w/index.php?search=coal%20tar,works&x=1&title=Special:MediaSearch";
  await openWebLink(h, url);
  assert.deepEqual(h.calls, [["rundll32", ["url.dll,FileProtocolHandler", url]]]);
});

test("openWebLink refuses other hosts, http and junk", async () => {
  const h = fakeSpawn();
  for (const u of ["https://evil.example/x", "http://commons.wikimedia.org/x", "javascript:alert(1)", "not a url", "https://commons.wikimedia.org.evil.com/", "file:///C:/x", "https://commons.wikimedia.org@evil.com", "https://commons.wikimedia.org/a b", "https://commons.wikimedia.org\\x", "https://commons.wikimedia.org/\u0001", " https://commons.wikimedia.org/"])
    await assert.rejects(openWebLink(h, u), /Not a link Studio opens\./);
  assert.equal(h.calls.length, 0);
});

test("linksModel: six searches per item, a pick's details and save-as path", () => {
  const archive = { items: [it({ picks: [pick()], chosen: 1, handedOver: true }), it({ id: "A2", item: "Coal", picks: [], gone: true })] };
  const film = { dir: DIR, title: "Film" };
  const m = linksModel({ film, archive, saveAs: saveAsNames(archive, film) });
  assert.equal(m.items.length, 2);
  assert.equal(m.items[0].search.length, 6);
  assert.deepEqual(m.items[0].pick, { title: "Eddystone", page: pick().page, original: pick().original, licence: "CC BY 4.0", author: "A. Hand", credit: pick().credit, saveAs: `${DIR}\\archive\\eddystone_lighthouse.jpg`, handedOver: true });
  assert.equal(m.items[1].item, "Coal (no longer in the script)");
  assert.equal(m.items[1].pick, null);
});

test("linksModel: a saved file is its own save-as; no film is noFilm", () => {
  const archive = { items: [it({ picks: [pick({ file: `${DIR}\\archive\\kept.jpg` })], chosen: 1 })] };
  assert.equal(linksModel({ film: { dir: DIR, title: "F" }, archive, saveAs: new Map() }).items[0].pick.saveAs, `${DIR}\\archive\\kept.jpg`);
  assert.deepEqual(linksModel({ film: null, archive }), { noFilm: true });
});

test("saveAsNames numbers clashes between items", () => {
  const a = { items: [it({ id: "A", handedOver: true, picks: [pick()], chosen: 1 }), it({ id: "B", handedOver: true, picks: [pick()], chosen: 1 })] };
  const m = saveAsNames(a, { dir: DIR });
  assert.notEqual(m.get("A"), m.get("B"));
  assert.match(m.get("B"), /_2\./);
});

// ---- render ----
function withDom(fn) {
  const mk = (tag) => {
    const el = { tag, attrs: {}, children: [], listeners: {}, style: {}, className: "", textContent: "", hidden: false,
      setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(k, f) { (this.listeners[k] ||= []).push(f); },
      append(...k) { this.children.push(...k); }, replaceChildren(...k) { this.children = [...k]; } };
    Object.setPrototypeOf(el, globalThis.Node.prototype);
    return el;
  };
  globalThis.Node = class {};
  globalThis.document = { createElement: mk, createTextNode: (t) => ({ t }) };
  return Promise.resolve().then(fn).finally(() => { delete globalThis.document; delete globalThis.Node; });
}
const all = (el, pred, out = []) => { if (!el || typeof el !== "object") return out; if (pred(el)) out.push(el); for (const c of el.children ?? []) all(c, pred, out); return out; };
const textOf = (el) => (el.textContent ?? "") + (el.children ?? []).map((c) => (c.t ?? textOf(c))).join("");

test("render: buttons open links; no film shows the lede", () => withDom(() => {
  const archive = { items: [it({ picks: [pick()], chosen: 1 })] };
  const film = { dir: DIR, title: "Film" };
  const el = { children: [], replaceChildren(...k) { this.children = k; } };
  const opened = [];
  render(el, linksModel({ film, archive, saveAs: saveAsNames(archive, film) }), { open: (u) => opened.push(u) });
  const bs = all(el, (x) => x.tag === "button");
  assert.deepEqual(bs.map(textOf), ["Wikimedia Commons", "Google Images", "Wellcome Collection", "Europeana", "Library of Congress", "British Library on Flickr", "File page", "Direct file"]);
  bs[6].listeners.click[0]({});
  assert.deepEqual(opened, [pick().page]);
  assert.match(textOf(el), /Save as: S:\\Films\\Film\\archive\\eddystone_lighthouse\.jpg/);
  render(el, { noFilm: true }, {});
  assert.match(textOf(el), /Open a film's review from Films\./);
}));

test("linksModel: a taken name moves the save-as to _2, as in the hand-over", () => {
  const archive = { items: [it({ handedOver: true, picks: [pick()], chosen: 1 })] };
  const film = { dir: DIR, title: "F" };
  const m = linksModel({ film, archive, saveAs: saveAsNames(archive, film, { taken: ["eddystone_lighthouse.jpg"] }) });
  assert.equal(m.items[0].pick.saveAs, `${DIR}\\archive\\eddystone_lighthouse_2.jpg`);
});

// ---- final review fixes ----

test("M7: openWebLink passes the checked, normalised URL", async () => {
  const h = fakeSpawn();
  await openWebLink(h, "https://Commons.Wikimedia.org:443/w/index.php?search=a");
  assert.deepEqual(h.calls, [["rundll32", ["url.dll,FileProtocolHandler", "https://commons.wikimedia.org/w/index.php?search=a"]]]);
});

test("M8: Links shows no film after a failed open", () => {
  const film = { dir: DIR, title: "Film" };
  assert.deepEqual(linksFilm({ film, store: {}, openError: null }), { dir: DIR, title: "Film" });
  assert.equal(linksFilm({ film, store: {}, openError: { dir: "S:\\Other", message: "x" } }), null);
  assert.equal(linksFilm({ film: null, store: null, openError: null }), null);
});
