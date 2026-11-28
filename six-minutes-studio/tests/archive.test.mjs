import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeHost } from "./fake-host.mjs";
import { scriptItems, legacyItems, syncItems, addItem, slug, freeName, creditsTable, handoverText, writeBetween, writeArchiveFiles } from "../js/archive.js";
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

test("addItem makes Jon's item with continuing ids", () => {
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
