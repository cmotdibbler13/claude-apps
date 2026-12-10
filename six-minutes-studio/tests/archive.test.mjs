import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeHost } from "./fake-host.mjs";
import { scriptItems, legacyItems, syncItems, addItem, slug, freeName, creditsTable, handoverText, saveAsNames, writeBetween, writeArchiveFiles } from "../js/archive.js";
import { searchLinks } from "../js/archivelinks.js";

const NOW = new Date(2026, 10, 28, 9, 5).getTime();
const DIR = "S:\\Youtube video ideas\\Film";
const txt = (h, p) => String(h.files.get(p));
const pick = (o = {}) => ({ n: 1, file: null, pageid: 7, title: "Eddystone", author: "A. Hand", licence: "CC BY-SA 4.0", licenceUrl: "https://x/l", page: "https://commons/p", original: "https://up/x/Eddystone.JPG", credit: "Eddystone, A. Hand, CC BY-SA 4.0, via Wikimedia Commons", width: 800, height: 600, bySa: true, ...o });

test("scriptItems reads the last draft only when approved", () => {
  const mk = (approvedAt) => ({ part1: { approvedAt, drafts: [{ n: 1, script: { archive: [{ item: "old", licence: "", credit: "" }] } }, { n: 2, script: { archive: [{ item: "Map", licence: "PD", credit: "BL" }] } }] } });
  assert.deepEqual(scriptItems(mk(5)), [{ item: "Map", licence: "PD", credit: "BL" }]);
  assert.deepEqual(scriptItems(mk(null)), []);
  assert.deepEqual(scriptItems({}), []);
});

test("legacyItems parses the table, ignores extra columns, stops at the next section", () => {
  const md = "# T\n\n## Archive and rights\n\n| Item | Licence | Credit | Extra |\n|---|---|---|---|\n| A \\| B | PD | BL | x |\n| Map | CC0 | | y |\n\n## Notes\n\n| Item | Licence | Credit |\n|---|---|---|\n| no | no | no |\n";
  assert.deepEqual(legacyItems(md), [{ item: "A | B", licence: "PD", credit: "BL" }, { item: "Map", licence: "CC0", credit: "" }]);
  assert.deepEqual(legacyItems("# nothing"), []);
});

test("syncItems keeps a renamed item's pick as gone and adds the new one, without mutating", () => {
  const a0 = { items: [{ id: "A1", item: "Old  Map", from: "script", words: [], where: "", picks: [pick()], chosen: 1, handedOver: false, refused: false }, { id: "A4", item: "Mine", from: "jon", words: [], where: "", picks: [], chosen: null, handedOver: false, refused: false }] };
  const frozen = JSON.stringify(a0);
  const a1 = syncItems(a0, [{ item: "new map", licence: "", credit: "" }]);
  assert.equal(JSON.stringify(a0), frozen);
  assert.equal(a1.items.length, 3);
  assert.equal(a1.items[0].gone, true);
  assert.equal(a1.items[0].chosen, 1);
  assert.equal(a1.items[1].gone, undefined);
  assert.equal(a1.items[2].id, "A5");
  assert.equal(a1.items[2].from, "script");
  const a2 = syncItems(a1, [{ item: "OLD map", licence: "", credit: "" }, { item: "new map", licence: "", credit: "" }]);
  assert.equal(a2.items.length, 3);
  assert.equal(a2.items[0].gone, undefined);
  assert.equal(a2.items[2].id, "A5");
});

test("addItem makes the user's item with continuing ids", () => {
  const r = addItem({ items: [{ id: "A2" }] }, { item: "Plan", words: ["plan"], where: "intro" });
  assert.equal(r.id, "A3");
  assert.deepEqual(r.archive.items[1], { id: "A3", item: "Plan", from: "jon", words: ["plan"], where: "intro", picks: [], chosen: null, handedOver: false, refused: false });
  assert.equal(addItem({}, { item: "x" }).id, "A1");
});

test("slug follows the rule", () => {
  assert.equal(slug("Smeaton's 1759 Eddystone lighthouse, engraving"), "smeatons_1759_eddystone_lighthouse_engra");
  assert.equal(slug("Smeaton's 1759 Eddystone lighthouse, engraving").length, 40);
  assert.equal(slug("!!!"), "picture");
  assert.equal(slug("ab cd ".repeat(10)).endsWith("_"), false);
});

test("freeName adds _2, _3 when taken", async () => {
  const h = new FakeHost();
  await h.fs.mkdir(`${DIR}\\archive`);
  assert.equal(await freeName(h, `${DIR}\\archive`, "map", ".jpg"), `${DIR}\\archive\\map.jpg`);
  await h.fs.write(`${DIR}\\archive\\map.jpg`, "x");
  assert.equal(await freeName(h, `${DIR}\\archive`, "map", ".jpg"), `${DIR}\\archive\\map_2.jpg`);
  await h.fs.write(`${DIR}\\archive\\map_2.jpg`, "x");
  assert.equal(await freeName(h, `${DIR}\\archive`, "map", ".jpg"), `${DIR}\\archive\\map_3.jpg`);
});

test("creditsTable lists only chosen picks and escapes pipes", () => {
  const archive = { items: [
    { id: "A1", item: "Lamp | light", where: "intro", picks: [pick({ n: 1, file: `${DIR}\\archive\\lamp.jpg`, title: "T|x" }), pick({ n: 2, title: "Other" })], chosen: 1 },
    { id: "A2", item: "None", picks: [pick()], chosen: null },
  ] };
  const t = creditsTable(archive);
  const lines = t.split("\n");
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^\| File \| Item \| Where \| Title \| Author \| Licence \| Licence link \| Commons page \| Credit line \| BY-SA \|$/);
  assert.match(lines[2], /lamp\.jpg/);
  assert.match(lines[2], /Lamp \\\| light/);
  assert.match(lines[2], /T\\\|x/);
  assert.ok(!t.includes("Other"));
  assert.match(lines[2], /yes \|$/);
});

test("handoverText covers handed-over picks and refused items with links", () => {
  const archive = { items: [
    { id: "A1", item: "Lighthouse", where: "intro", words: ["eddystone"], picks: [pick()], chosen: 1, handedOver: true },
    { id: "A2", item: "Map & plan", where: "end", words: ["map & plan"], picks: [], chosen: null, refused: true },
    { id: "A3", item: "Done", picks: [pick()], chosen: 1, handedOver: false },
  ] };
  const t = handoverText(archive, { dir: DIR, title: "Film" });
  assert.match(t, /Lighthouse/);
  assert.match(t, /https:\/\/commons\/p/);
  assert.match(t, /https:\/\/up\/x\/Eddystone\.JPG/);
  assert.match(t, /full size/);
  assert.ok(t.includes(`${DIR}\\archive\\lighthouse.jpg`));
  assert.match(t, /Map & plan/);
  assert.ok(t.includes("q=map%20%26%20plan") || t.includes("search=map%20%26%20plan"));
  assert.ok(!t.includes("Done"));
});

test("searchLinks encodes the words", () => {
  const l = searchLinks("a & b");
  assert.equal(l.length, 6);
  assert.deepEqual(l.map((x) => x.label), ["Wikimedia Commons", "Google Images", "Wellcome Collection", "Europeana", "Library of Congress", "British Library on Flickr"]);
  assert.equal(l[0].url, "https://commons.wikimedia.org/w/index.php?search=a%20%26%20b&title=Special:MediaSearch&type=image");
  assert.equal(l[1].url, "https://www.google.com/search?tbm=isch&q=a%20%26%20b");
  assert.equal(l[5].url, "https://www.flickr.com/search/?user_id=12403504%40N02&text=a%20%26%20b");
  assert.equal(searchLinks(["x y", "z"])[3].url, "https://www.europeana.eu/en/search?query=x%20y");
});

test("writeBetween keeps notes above and below across two writes, one copy a day", async () => {
  const h = new FakeHost();
  await h.fs.mkdir(`${DIR}\\archive`);
  const p = `${DIR}\\archive\\archive_credits.md`;
  await writeBetween(h, p, "<!-- s -->", "<!-- /s -->", "one", { now: NOW });
  assert.equal(txt(h, p), "<!-- s -->\none\n<!-- /s -->\n");
  await h.fs.write(p, `above\n\n${txt(h, p)}\nbelow\n`);
  await writeBetween(h, p, "<!-- s -->", "<!-- /s -->", "two", { now: NOW });
  await writeBetween(h, p, "<!-- s -->", "<!-- /s -->", "three", { now: NOW + 60000 });
  const t = txt(h, p);
  assert.ok(t.startsWith("above\n\n<!-- s -->\nthree\n<!-- /s -->"));
  assert.ok(t.endsWith("\nbelow\n"));
  assert.equal(t.includes("two"), false);
  const copies = (await h.fs.list(`${DIR}\\archive`)).filter((f) => /^archive_credits_2026-11-28-/.test(f.name));
  assert.equal(copies.length, 1);
  assert.equal(await h.fs.exists(p + ".tmp"), false);
});

test("writeBetween adds the block at the end of a file with no markers", async () => {
  const h = new FakeHost();
  await h.fs.mkdir(`${DIR}\\archive`);
  const p = `${DIR}\\archive\\x.md`;
  await h.fs.write(p, "my notes\n");
  await writeBetween(h, p, "<!-- s -->", "<!-- /s -->", "body", { now: NOW });
  assert.equal(txt(h, p), "my notes\n\n<!-- s -->\nbody\n<!-- /s -->\n");
});

test("writeArchiveFiles writes both files", async () => {
  const h = new FakeHost();
  const archive = { items: [{ id: "A1", item: "L", picks: [pick()], chosen: 1, handedOver: true }] };
  await writeArchiveFiles(h, DIR, archive, { dir: DIR, title: "Film" }, { now: NOW });
  assert.match(txt(h, `${DIR}\\archive\\archive_credits.md`), /<!-- studio:archive -->[\s\S]*Eddystone[\s\S]*<!-- \/studio:archive -->/);
  assert.match(txt(h, `${DIR}\\archive\\images_to_download.md`), /<!-- studio:handover -->[\s\S]*full size[\s\S]*<!-- \/studio:handover -->/);
});

test("writeBetween with an orphaned start marker keeps the user's text across writes", async () => {
  const h = new FakeHost();
  await h.fs.mkdir(`${DIR}\\archive`);
  const p = `${DIR}\\archive\\o.md`;
  await h.fs.write(p, "top\n<!-- s -->\nold\nMY NOTES\n");
  await writeBetween(h, p, "<!-- s -->", "<!-- /s -->", "b1", { now: NOW });
  await writeBetween(h, p, "<!-- s -->", "<!-- /s -->", "b2", { now: NOW });
  const t = txt(h, p);
  assert.ok(t.includes("MY NOTES") && t.includes("old"));
  assert.ok(t.includes("b2") && !t.includes("b1"));
});

test("a new day makes a second dated copy", async () => {
  const h = new FakeHost();
  await h.fs.mkdir(`${DIR}\\archive`);
  const p = `${DIR}\\archive\\d.md`;
  await writeBetween(h, p, "<!-- s -->", "<!-- /s -->", "a", { now: NOW });
  await writeBetween(h, p, "<!-- s -->", "<!-- /s -->", "b", { now: NOW });
  await writeBetween(h, p, "<!-- s -->", "<!-- /s -->", "c", { now: NOW + 86400000 });
  const copies = (await h.fs.list(`${DIR}\\archive`)).filter((f) => /^d_2026-11-\d\d-/.test(f.name));
  assert.equal(copies.length, 2);
});

test("hand-over names never collide with each other, picks' files or existing files", async () => {
  const archive = { items: [
    { id: "A1", item: "Lighthouse", handedOver: true, picks: [pick()], chosen: 1 },
    { id: "A2", item: "Lighthouse!", handedOver: true, picks: [pick()], chosen: 1 },
    { id: "A3", item: "Map", refused: true, words: [], picks: [] },
    { id: "A4", item: "Saved", picks: [pick({ n: 1, file: `${DIR}\\archive\\lighthouse_2.jpg` })], chosen: 1 },
  ] };
  const t = handoverText(archive, { dir: DIR }, { taken: ["map.jpg"] });
  assert.ok(t.includes(`${DIR}\\archive\\lighthouse.jpg`));
  assert.ok(t.includes(`${DIR}\\archive\\lighthouse_3.jpg`));
  assert.ok(t.includes(`${DIR}\\archive\\map_2.jpg`));
  assert.ok(!t.includes(`lighthouse_2.jpg`));
  const h = new FakeHost();
  await h.fs.mkdir(`${DIR}\\archive`);
  await h.fs.write(`${DIR}\\archive\\lighthouse.jpg`, "x");
  await writeArchiveFiles(h, DIR, { items: [archive.items[0]] }, { dir: DIR }, { now: NOW });
  assert.ok(txt(h, `${DIR}\\archive\\images_to_download.md`).includes("lighthouse_2.jpg"));
});

test("refused item with unchosen picks lists links; gone items are labelled; TIFF note", () => {
  const archive = { items: [
    { id: "A1", item: "Old", gone: true, refused: true, words: [" "], picks: [pick()], chosen: null },
    { id: "A2", item: "Scan", handedOver: true, picks: [pick({ original: "https://up/x/Scan.TIF" })], chosen: 1 },
  ] };
  const t = handoverText(archive, { dir: DIR });
  assert.match(t, /## Old \(no longer in the script\)/);
  assert.ok(t.includes("search=Old&title") || t.includes("search=Old"));
  assert.ok(!t.includes("https://up/x/Eddystone.JPG"));
  assert.ok(t.includes("scan.tif"));
  assert.ok(t.includes("Studio would save a TIFF as a 4,000 px JPEG; the full TIFF is fine to download."));
  assert.equal((t.match(/4,000 px/g) ?? []).length, 1);
  const c = creditsTable({ items: [{ id: "A", item: "Gone", gone: true, picks: [pick()], chosen: 1 }] });
  assert.match(c, /Gone \(no longer in the script\)/);
});

test("a script item matching one of the user's items is added as its own item", () => {
  const a = syncItems({ items: [{ id: "A1", item: "Map", from: "jon", picks: [] }] }, [{ item: "map", licence: "", credit: "" }]);
  assert.equal(a.items.length, 2);
  assert.equal(a.items[1].from, "script");
});

test("searchLinks falls back to the item text when words are blank", () => {
  assert.equal(searchLinks([" ", ""], "Old map")[1].url, "https://www.google.com/search?tbm=isch&q=Old%20map");
});

// ---- final review fixes ----
const ritem = (o = {}) => ({ id: "A1", item: "Eddystone lighthouse", from: "script", words: ["eddystone"], where: "", picks: [], chosen: null, handedOver: false, refused: false, ...o });

test("F1b: a refused item whose chosen pick is saved gets search links, not the saved file", () => {
  const a = { items: [ritem({ refused: true, picks: [pick({ file: `${DIR}\\archive\\eddystone_lighthouse.jpg` })], chosen: 1 })] };
  const t = handoverText(a, { dir: DIR });
  assert.ok(t.includes("Nothing chosen yet. Search here:"), t);
  assert.ok(!t.includes("- Original:"), t);
  assert.ok(!t.includes("Save as: S:\\Youtube video ideas\\Film\\archive\\eddystone_lighthouse.jpg"), t);
});

test("F1b: a refused item whose chosen pick is handed over still lists that pick", () => {
  const a = { items: [ritem({ refused: true, handedOver: true, picks: [pick()], chosen: 1 })] };
  const t = handoverText(a, { dir: DIR });
  assert.ok(t.includes("- Original: https://up/x/Eddystone.JPG"), t);
});

test("M1: a recorded saveAs is used everywhere and does not move once the user saves the file", () => {
  const p = pick({ saveAs: "eddystone_lighthouse_3.jpg" });
  const a = { items: [ritem({ handedOver: true, picks: [p], chosen: 1 }), ritem({ id: "A2", handedOver: true, picks: [pick({ original: "https://up/x/Other.jpg" })], chosen: 1 })] };
  const before = saveAsNames(a, { dir: DIR });
  assert.equal(before.get("A1"), `${DIR}\\archive\\eddystone_lighthouse_3.jpg`);
  const after = saveAsNames(a, { dir: DIR }, { taken: ["eddystone_lighthouse_3.jpg"] });
  assert.equal(after.get("A1"), `${DIR}\\archive\\eddystone_lighthouse_3.jpg`);
  assert.equal(after.get("A2"), `${DIR}\\archive\\eddystone_lighthouse.jpg`);
  assert.ok(handoverText(a, { dir: DIR }, { taken: ["eddystone_lighthouse_3.jpg"] }).includes(`- Save as: ${DIR}\\archive\\eddystone_lighthouse_3.jpg`));
  assert.ok(creditsTable(a).includes("| eddystone_lighthouse_3.jpg |"));
});
