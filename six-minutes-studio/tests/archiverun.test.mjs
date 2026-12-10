import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FakeHost } from "./fake-host.mjs";
import { openFilm } from "../js/store.js";
import { API } from "../js/commons.js";
import { WORDS_INSTRUCTIONS } from "../js/archiveclaude.js";
import { loadItems, findPictures, usePicture, addPicture, sourceOf } from "../js/archiverun.js";
import { writeArchiveFiles } from "../js/archive.js";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/commons_search.json", import.meta.url), "utf8"));
const DIR = "S:\\Youtube video ideas\\Orkney";
const ARCH = `${DIR}\\archive`;
const THUMBS = `${DIR}\\studio\\tmp\\archive_thumbs`;
const txt = (h, p) => String(h.files.get(p));

// A second search reply with one new file (2001) and one duplicate (1001).
const second = () => {
  const f = structuredClone(fixture);
  const extra = structuredClone(f.query.pages["1001"]);
  extra.pageid = 2001; extra.index = 9; extra.title = "File:Smeaton_tower.jpg";
  extra.imageinfo[0].url = "https://upload.wikimedia.org/wikipedia/commons/c/cd/Smeaton_tower.jpg";
  extra.imageinfo[0].thumburl = "https://upload.wikimedia.org/wikipedia/commons/thumb/c/cd/Smeaton_tower.jpg/400px-Smeaton_tower.jpg";
  f.query.pages = { 1001: f.query.pages["1001"], 2001: extra };
  return f;
};

// Scripted curl: route(url, n) -> { status, body, code, write }. Writes `-o` files on success.
function curl(host, route) {
  host.calls = [];
  host.spawnScript((cmd, args, o, p) => {
    const url = args.at(-1);
    const oi = args.indexOf("-o");
    const out = oi >= 0 ? args[oi + 1] : null;
    host.calls.push({ cmd, url, out });
    const r = { status: 200, body: "", code: 0, write: true, ...route(url, host.calls.length) };
    // Real curl: with -o the body goes to the file and stdout carries only the -w status.
    if (out && r.write) host.files.set(out, r.body || "BYTES");
    p.out(out ? `\n${r.status}` : `${r.body}\n${r.status}`);
    p.exit(r.code);
  });
}
const api = (h) => h.calls.filter((c) => c.url.startsWith(API));

async function setup({ approved = true, archive = [{ item: "Smeaton's 1759 Eddystone lighthouse", licence: "PD", credit: "" }], words = ["eddystone engraving", "smeaton lighthouse"] } = {}) {
  const host = new FakeHost();
  await host.fs.mkdir(DIR);
  host.claudeSeen = [];
  host.claudeScript((kind, input) => {
    host.claudeSeen.push(input);
    if (input.startsWith(WORDS_INSTRUCTIONS)) return { words, where: "clip 1" };
    throw new Error("unexpected");
  });
  const store = await openFilm(host, DIR);
  await store.update((s) => {
    s.part1 = { approvedAt: approved ? 5 : null, drafts: [{ n: 1, script: { sections: [{ name: "Open", clips: [{ narration: "Smeaton built it." }] }], archive } }] };
  });
  return { host, store, ctx: { host, store, film: { dir: DIR, title: "Orkney" } } };
}

test("loadItems from an approved draft", async () => {
  const { ctx, store } = await setup();
  await loadItems(ctx);
  assert.deepEqual(store.state.archive.items.map((i) => [i.id, i.item, i.from]), [["A1", "Smeaton's 1759 Eddystone lighthouse", "script"]]);
  assert.equal(store.state.archive.noList, undefined);
});

test("loadItems from a legacy Orkney_script.md", async () => {
  const { ctx, store, host } = await setup({ approved: false });
  await host.fs.write(`${DIR}\\notes.md`, "## Archive and rights\n\n| Item | Licence | Credit |\n|---|---|---|\n| wrong | x | y |\n");
  await host.fs.write(`${DIR}\\Orkney_script.md`, "# Orkney\n\n## Archive and rights\n\n| Item | Licence | Credit |\n|---|---|---|\n| Skara Brae photograph | PD | NMS |\n| Old map | CC0 | |\n");
  await loadItems(ctx);
  assert.deepEqual(store.state.archive.items.map((i) => i.item), ["Skara Brae photograph", "Old map"]);
  assert.equal(store.state.archive.noList, undefined);
});

test("loadItems with no list sets noList, keeps the user's items, and clears it when a list appears", async () => {
  const { ctx, store, host } = await setup({ approved: false });
  await loadItems(ctx);
  assert.deepEqual(store.state.archive.items, []);
  assert.equal(store.state.archive.noList, true);
  const id = await addPicture(ctx, { item: "My photo", words: ["a", "b"], where: "clip 2" });
  assert.equal(id, "A1");
  await loadItems(ctx);
  assert.equal(store.state.archive.items[0].from, "jon");
  await host.fs.write(`${DIR}\\Orkney_script.md`, "## Archive and rights\n\n| Item | Licence | Credit |\n|---|---|---|\n| Map | PD | |\n");
  await loadItems(ctx);
  assert.equal(store.state.archive.noList, undefined);
  assert.deepEqual(store.state.archive.items.map((i) => i.item), ["My photo", "Map"]);
});

test("Review Focus 2: a 429 on the second search keeps the first's results, refuses, makes no third request", async () => {
  const { ctx, store, host } = await setup();
  await loadItems(ctx);
  curl(host, (url, n) => (n === 1 ? { body: JSON.stringify(fixture) } : { status: 429, body: "slow down" }));
  const results = new Map();
  const out = await findPictures(ctx, "A1", results, {});
  assert.equal(host.claudeSeen.length, 1);
  assert.equal(host.calls.length, 2);
  assert.equal(api(host).length, 2);
  assert.ok(host.calls[0].url.includes("gsrsearch=eddystone%20engraving"));
  assert.ok(host.calls[1].url.includes("gsrsearch=smeaton%20lighthouse"));
  assert.equal(out.refused, true);
  assert.equal(out.empty, false);
  assert.deepEqual(out.results.map((r) => r.pageid), [1002, 1001, 1007]);
  assert.equal(results.get("A1"), out.results);
  const it = store.state.archive.items[0];
  assert.equal(it.refused, true);
  assert.deepEqual(it.words, ["eddystone engraving", "smeaton lighthouse"]);
  assert.equal(it.where, "clip 1");
  const hand = txt(host, `${ARCH}\\images_to_download.md`);
  assert.ok(hand.includes("## Smeaton's 1759 Eddystone lighthouse"));
  assert.ok(hand.includes("Nothing chosen yet"));
  const logs = (await store.readLog()).map((l) => l.text);
  assert.ok(logs.includes("Archive: A1 refused by Wikimedia"));
});

test("a refusal on the first search makes one request only", async () => {
  const { ctx, store, host } = await setup();
  await loadItems(ctx);
  curl(host, () => ({ status: 403 }));
  const out = await findPictures(ctx, "A1", new Map(), {});
  assert.equal(host.calls.length, 1);
  assert.deepEqual([out.refused, out.empty, out.results.length], [true, false, 0]);
  assert.equal(store.state.archive.items[0].refused, true);
});

test("two answering searches merge by pageid, download thumbs, clear refused; failed thumbs ignored", async () => {
  const { ctx, store, host } = await setup();
  await loadItems(ctx);
  await store.update((s) => { s.archive.items[0].refused = true; });
  curl(host, (url, n) => {
    if (n === 1) return { body: JSON.stringify(fixture) };
    if (n === 2) return { body: JSON.stringify(second()) };
    if (url.includes("Smeaton_tower")) return { status: 404, body: "" };
    return {};
  });
  const out = await findPictures(ctx, "A1", new Map(), { words: ["given one", "given two"] });
  assert.equal(host.claudeSeen.length, 0);
  assert.deepEqual(out.results.map((r) => r.pageid), [1002, 1001, 1007, 2001]);
  assert.deepEqual([out.refused, out.empty], [false, false]);
  const thumbs = host.calls.filter((c) => !c.url.startsWith(API));
  assert.equal(thumbs.length, 4);
  assert.equal(out.results[0].thumbFile, `${THUMBS}\\1002.jpg`);
  assert.ok(host.files.has(`${THUMBS}\\1002.jpg`));
  assert.equal(out.results[3].thumbFile, undefined);
  assert.ok(![...host.files.keys()].some((k) => k.endsWith(".part")));
  const it = store.state.archive.items[0];
  assert.equal(it.refused, false);
  assert.deepEqual(it.words, ["given one", "given two"]);
  assert.ok(!txt(host, `${ARCH}\\images_to_download.md`).includes("## Smeaton"));
});

test("saved words are reused without asking Claude; empty results are not refused", async () => {
  const { ctx, store, host } = await setup();
  await loadItems(ctx);
  await store.update((s) => { s.archive.items[0].words = ["saved a", "saved b"]; });
  curl(host, () => ({ body: '{"batchcomplete":""}' }));
  const out = await findPictures(ctx, "A1", new Map(), {});
  assert.equal(host.claudeSeen.length, 0);
  assert.ok(host.calls[0].url.includes("gsrsearch=saved%20a"));
  assert.equal(host.calls.length, 2);
  assert.deepEqual([out.refused, out.empty, out.results.length], [false, true, 0]);
  assert.equal(store.state.archive.items[0].refused, false);
  const logs = (await store.readLog()).map((l) => l.text);
  assert.ok(logs.includes("Archive: A1 searched (0 pictures)"));
});

const resultOf = (pageid) => (async () => {
  const { parseSearch } = await import("../js/commons.js");
  return parseSearch(fixture).results.find((r) => r.pageid === pageid);
})();

test("usePicture saves archive\\<slug>.jpg via a .part file and writes the credits row", async () => {
  const { ctx, store, host } = await setup();
  await loadItems(ctx);
  const r = await resultOf(1001);
  curl(host, () => ({}));
  const out = await usePicture(ctx, "A1", r);
  const file = `${ARCH}\\smeatons_1759_eddystone_lighthouse.jpg`;
  assert.deepEqual(out, { file });
  assert.equal(host.calls.length, 1);
  assert.equal(host.calls[0].url, r.original);
  assert.equal(host.calls[0].out, `${file}.part`);
  assert.ok(host.files.has(file));
  assert.ok(!host.files.has(`${file}.part`));
  const it = store.state.archive.items[0];
  assert.equal(it.chosen, 1);
  assert.equal(it.handedOver, false);
  assert.deepEqual(it.picks[0], { n: 1, file, pageid: 1001, title: r.title, author: r.author, licence: r.licence, licenceUrl: r.licenceUrl, page: r.page, original: r.original, credit: r.credit, width: r.width, height: r.height, bySa: r.bySa });
  const credits = txt(host, `${ARCH}\\archive_credits.md`);
  assert.ok(credits.includes(`| smeatons_1759_eddystone_lighthouse.jpg | Smeaton's 1759 Eddystone lighthouse |  | ${r.title} |`));
  assert.ok(credits.includes(r.credit));
  const logs = (await store.readLog()).map((l) => l.text);
  assert.ok(logs.includes("Archive: A1 saved smeatons_1759_eddystone_lighthouse.jpg"));

  // A second pick never overwrites the first.
  const r2 = await resultOf(1002);
  const out2 = await usePicture(ctx, "A1", r2);
  assert.equal(out2.file, `${ARCH}\\smeatons_1759_eddystone_lighthouse_2.jpg`);
  assert.equal(host.files.get(file), "BYTES");
  assert.deepEqual(store.state.archive.items[0].picks.map((p) => p.n), [1, 2]);
  assert.equal(store.state.archive.items[0].chosen, 2);
});

test("a TIFF downloads big as .jpg; an over-40 MB file too; .jpeg becomes .jpg", async () => {
  const { ctx, store, host } = await setup();
  await loadItems(ctx);
  curl(host, () => ({}));
  const tif = await resultOf(1007);
  const a = await usePicture(ctx, "A1", tif);
  assert.equal(host.calls[0].url, tif.big);
  assert.equal(a.file, `${ARCH}\\smeatons_1759_eddystone_lighthouse.jpg`);
  assert.equal(store.state.archive.items[0].picks[0].original, tif.original);
  const huge = { ...(await resultOf(1001)), pageid: 5, size: 40_000_001 };
  await usePicture(ctx, "A1", huge);
  assert.equal(host.calls[1].url, huge.big);
  const jpeg = { ...(await resultOf(1001)), pageid: 6, original: "https://upload.wikimedia.org/x/Y.JPEG" };
  const c = await usePicture(ctx, "A1", jpeg);
  assert.ok(c.file.endsWith("_3.jpg"));
  const png = { ...(await resultOf(1001)), pageid: 8, original: "https://upload.wikimedia.org/x/Y.png" };
  assert.ok((await usePicture(ctx, "A1", png)).file.endsWith("lighthouse.png"));
  const noBig = { ...tif, pageid: 9, big: null };
  await usePicture(ctx, "A1", noBig);
  assert.equal(host.calls.at(-1).url, tif.original);
  assert.ok(host.calls.at(-1).out.endsWith("lighthouse.tif.part"));
});

test("a download 403 hands over with the page and original links; nothing else deleted", async () => {
  const { ctx, store, host } = await setup();
  await loadItems(ctx);
  await host.fs.mkdir(ARCH);
  await host.fs.write(`${ARCH}\\smeatons_1759_eddystone_lighthouse.jpg`, "MY OWN");
  const before = new Map(host.files);
  const trashed = [];
  const realTrash = host.fs.trash;
  host.fs.trash = async (p) => { trashed.push(p); return realTrash(p); };
  const r = await resultOf(1001);
  curl(host, () => ({ status: 403, body: "" }));
  const out = await usePicture(ctx, "A1", r);
  assert.deepEqual(out, { handedOver: true });
  assert.deepEqual(trashed, [`${ARCH}\\smeatons_1759_eddystone_lighthouse_2.jpg.part`]);
  for (const [k, v] of before) if (!k.endsWith("images_to_download.md") && !k.endsWith("archive_credits.md") && !k.endsWith("state.json") && !k.endsWith("log.jsonl")) assert.equal(host.files.get(k), v, k);
  assert.equal(host.files.get(`${ARCH}\\smeatons_1759_eddystone_lighthouse.jpg`), "MY OWN");
  const it = store.state.archive.items[0];
  assert.deepEqual([it.chosen, it.handedOver, it.picks[0].file], [1, true, null]);
  const hand = txt(host, `${ARCH}\\images_to_download.md`);
  assert.ok(hand.includes(`- Commons page: ${r.page}`));
  assert.ok(hand.includes(`- Original: ${r.original}`));
  const logs = (await store.readLog()).map((l) => l.text);
  assert.ok(logs.includes("Archive: A1 handed over"));
});

test("a curl failure (exit 28) also hands over", async () => {
  const { ctx, store, host } = await setup();
  await loadItems(ctx);
  curl(host, () => ({ code: 28, write: false }));
  assert.deepEqual(await usePicture(ctx, "A1", await resultOf(1002)), { handedOver: true });
  assert.equal(store.state.archive.items[0].handedOver, true);
});

test("addPicture adds the user's item with words and where", async () => {
  const { ctx, store } = await setup();
  await loadItems(ctx);
  const id = await addPicture(ctx, { item: "Harbour 1900", words: ["harbour photograph 1900", "kirkwall harbour"], where: "clip 4" });
  assert.equal(id, "A2");
  const it = store.state.archive.items.find((i) => i.id === id);
  assert.deepEqual([it.from, it.words, it.where], ["jon", ["harbour photograph 1900", "kirkwall harbour"], "clip 4"]);
});

test("unknown item ids throw", async () => {
  const { ctx } = await setup();
  await loadItems(ctx);
  await assert.rejects(findPictures(ctx, "A9", new Map(), {}), /A9/);
  await assert.rejects(usePicture(ctx, "A9", {}), /A9/);
});

// ---- final review fixes ----

test("F1a: a refused item that then gets a picture is no longer refused or handed over", async () => {
  const { ctx, store, host } = await setup();
  await loadItems(ctx);
  curl(host, (url, n) => (n === 1 ? { body: JSON.stringify(fixture) } : { status: 429, body: "slow down" }));
  const out = await findPictures(ctx, "A1", new Map(), {});
  assert.equal(out.refused, true);
  curl(host, () => ({}));
  const got = await usePicture(ctx, "A1", out.results[0]);
  assert.ok(got.file);
  assert.equal(store.state.archive.items[0].refused, false);
  assert.ok(!txt(host, `${ARCH}\\images_to_download.md`).includes("## Smeaton"));
});

test("F2: the search reply is read from a file in studio\\tmp, not from stdout", async () => {
  const { ctx, host } = await setup();
  await loadItems(ctx);
  curl(host, (url) => (url.startsWith(API) ? { body: JSON.stringify(fixture) } : {}));
  const out = await findPictures(ctx, "A1", new Map(), { words: ["only one"] });
  assert.match(String(api(host)[0].out), /^S:\\Youtube video ideas\\Orkney\\studio\\tmp\\commons_search_\d+\.json$/);
  assert.deepEqual(out.results.map((r) => r.pageid), [1002, 1001, 1007]);
  assert.equal(out.refused, false);
});

test("F3: a refused thumbnail stops the thumbnails; the item is not refused", async () => {
  const { ctx, store, host } = await setup();
  await loadItems(ctx);
  curl(host, (url) => (url.startsWith(API) ? { body: JSON.stringify(fixture) } : { status: 429, body: "" }));
  const out = await findPictures(ctx, "A1", new Map(), { words: ["only one"] });
  assert.equal(host.calls.length, 2);
  assert.equal(out.refused, false);
  assert.ok(out.results.every((r) => r.thumbFile === undefined));
  assert.equal(store.state.archive.items[0].refused, false);
});

test("M1: a handed-over pick records its Save as name; it stays put once the user saves it", async () => {
  const { ctx, store, host } = await setup();
  await loadItems(ctx);
  await host.fs.mkdir(ARCH);
  await host.fs.write(`${ARCH}\\smeatons_1759_eddystone_lighthouse.jpg`, "MY OWN");
  curl(host, () => ({ status: 403, body: "" }));
  await usePicture(ctx, "A1", await resultOf(1001));
  const p = store.state.archive.items[0].picks[0];
  assert.equal(p.saveAs, "smeatons_1759_eddystone_lighthouse_2.jpg");
  assert.ok(txt(host, `${ARCH}\\images_to_download.md`).includes(`- Save as: ${ARCH}\\smeatons_1759_eddystone_lighthouse_2.jpg`));
  await host.fs.write(`${ARCH}\\smeatons_1759_eddystone_lighthouse_2.jpg`, "I SAVED IT");
  await writeArchiveFiles(host, DIR, store.state.archive, ctx.film);
  assert.ok(txt(host, `${ARCH}\\images_to_download.md`).includes(`- Save as: ${ARCH}\\smeatons_1759_eddystone_lighthouse_2.jpg`));
  assert.ok(txt(host, `${ARCH}\\archive_credits.md`).includes("| smeatons_1759_eddystone_lighthouse_2.jpg |"));
});

test("M2: a PNG over 40 MB saved from big keeps .png; a TIFF's big is .jpg", async () => {
  const png = { ...(await resultOf(1001)), mime: "image/png", size: 41_000_000, original: "https://upload.wikimedia.org/x/Y.png", big: "https://upload.wikimedia.org/thumb/x/Y.png/4000px-Y.png" };
  assert.deepEqual(sourceOf(png), { url: png.big, ext: ".png" });
  const tif = await resultOf(1007);
  assert.deepEqual(sourceOf(tif), { url: tif.big, ext: ".jpg" });
});

test("M-T4: a legacy script that can't be read is logged, not swallowed", async () => {
  const { ctx, host } = await setup({ approved: false });
  await host.fs.write(`${DIR}\\Orkney_script.md`, "x");
  const realRead = host.fs.read;
  host.fs.read = async (p, e) => { if (String(p).endsWith("_script.md")) throw new Error("locked"); return realRead.call(host.fs, p, e); };
  const seen = [];
  const realErr = console.error;
  console.error = (...a) => seen.push(a.map(String).join(" "));
  try { await loadItems(ctx); } finally { console.error = realErr; host.fs.read = realRead; }
  assert.ok(seen.some((s) => /locked/.test(s)), JSON.stringify(seen));
});

test("a download never takes a name recorded as another item's Save as", async () => {
  const { ctx, store, host } = await setup({ archive: [{ item: "map", licence: "PD", credit: "" }] });
  await loadItems(ctx);
  curl(host, () => ({ status: 403, body: "" }));
  await usePicture(ctx, "A1", await resultOf(1001));
  assert.equal(store.state.archive.items[0].picks[0].saveAs, "map.jpg");
  const b = await addPicture(ctx, { item: "Map" });
  curl(host, () => ({}));
  const got = await usePicture(ctx, b, await resultOf(1002));
  assert.equal(got.file, `${ARCH}\\map_2.jpg`);
  assert.equal(store.state.archive.items[0].picks[0].saveAs, "map.jpg");
  assert.ok(txt(host, `${ARCH}\\images_to_download.md`).includes(`- Save as: ${ARCH}\\map.jpg`));
  const credits = txt(host, `${ARCH}\\archive_credits.md`);
  assert.ok(credits.includes("| map.jpg | map |"), credits);
  assert.ok(credits.includes("| map_2.jpg | Map |"), credits);
});
