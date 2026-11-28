import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FakeHost } from "./fake-host.mjs";
import { UA, API, searchUrl, licenceOf, parseSearch, creditLine, curlGet, commonsSearch } from "../js/commons.js";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/commons_search.json", import.meta.url), "utf8"));
const lic = (name, extra = {}) => licenceOf({ LicenseShortName: { value: name }, ...extra });

test("searchUrl encodes the words and asks for files", () => {
  const u = searchUrl("Eddystone lighthouse engraving");
  assert.ok(u.startsWith(API + "?"));
  assert.ok(u.includes("gsrsearch=Eddystone%20lighthouse%20engraving"));
  assert.ok(u.includes("gsrnamespace=6"));
  assert.ok(u.includes("gsrlimit=8") && u.includes("iiurlwidth=400"));
  assert.ok(u.includes("iiextmetadatafilter=LicenseShortName|Artist|Credit|Restrictions|LicenseUrl|UsageTerms|AttributionRequired"));
  assert.ok(u.includes("iiextmetadatalanguage=en"));
});

test("licenceOf sorts free from non-free", () => {
  const kinds = { "Public domain": "pd", "PD-old-70": "pd", "CC0": "pd", "CC BY 4.0": "by", "CC BY-SA 3.0": "bysa", "CC-BY-SA-4.0": "bysa" };
  for (const [n, k] of Object.entries(kinds)) assert.deepEqual([lic(n).free, lic(n).kind], [true, k], n);
  for (const n of ["CC BY-NC 2.0", "CC BY-ND 4.0", "CC BY-NC-SA 3.0", "CC BY-NC/ND 2.0", "CC\u2011BY\u2011NC 2.0", "CC\u2010BY\u2010ND 4.0", "GFDL", "Fair use"]) assert.deepEqual([lic(n).free, lic(n).kind], [false, null], n);
  assert.equal(licenceOf({}).free, false);
  assert.equal(licenceOf(undefined).free, false);
  assert.equal(lic("CC BY 4.0", { Restrictions: { value: "personality" } }).restrictions, "personality");
});

test("parseSearch keeps free bitmaps in search order with badges", () => {
  const { results } = parseSearch(fixture);
  assert.deepEqual(results.map((r) => r.pageid), [1002, 1001, 1007]);
  const [sa, pd] = results;
  assert.equal(sa.kind, "bysa");
  assert.equal(sa.bySa, true);
  assert.equal(sa.small, false);
  assert.equal(sa.check, "Check: personality");
  assert.equal(sa.author, "Example Photographer");
  assert.equal(sa.title, "File:Eddystone_Rocks_and_lighthouse.jpg");
  assert.equal(sa.page, "https://commons.wikimedia.org/wiki/File:Eddystone_Rocks_and_lighthouse.jpg");
  assert.equal(sa.original, "https://upload.wikimedia.org/wikipedia/commons/a/ab/Eddystone_Rocks_and_lighthouse.jpg");
  assert.ok(sa.thumb.endsWith("/400px-Eddystone_Rocks_and_lighthouse.jpg"));
  assert.ok(sa.big.endsWith("/2400px-Eddystone_Rocks_and_lighthouse.jpg")); // min(width, 4000)
  assert.equal(sa.licenceUrl, "https://creativecommons.org/licenses/by-sa/4.0");
  assert.deepEqual([pd.kind, pd.bySa, pd.small, pd.check], ["pd", false, true, null]);
  assert.equal(pd.width, 640);
  assert.equal(pd.mime, "image/jpeg");
  assert.equal(pd.size, 180000);
});

test("TIFF thumbs keep their prefix when widened", () => {
  const t = parseSearch(fixture).results.find((r) => r.pageid === 1007);
  assert.equal(t.mime, "image/tiff");
  assert.equal(t.big, "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Eddystone_plan.tif/lossy-page1-3000px-Eddystone_plan.tif.jpg");
  const f = structuredClone(fixture);
  f.query.pages["1007"].imageinfo[0].thumburl = "https://x.test/odd";
  assert.equal(parseSearch(f).results.find((r) => r.pageid === 1007).big, null);
});

test("Check badge joins restrictions and HTML entities decode", () => {
  const f = structuredClone(fixture);
  const e = f.query.pages["1002"].imageinfo[0].extmetadata;
  e.Restrictions.value = "personality|trademark";
  e.Artist.value = "Ren&#233;e O&#x2019;Neil &amp; Co";
  const r = parseSearch(f).results[0];
  assert.equal(r.check, "Check: personality, trademark");
  assert.equal(r.author, "Renée O\u2019Neil & Co");
});

test("big is null without a thumburl", () => {
  const f = structuredClone(fixture);
  delete f.query.pages["1001"].imageinfo[0].thumburl;
  assert.equal(parseSearch(f).results.find((r) => r.pageid === 1001).big, null);
});

test("creditLine has both forms and strips HTML", () => {
  const [sa, pd] = parseSearch(fixture).results;
  assert.equal(creditLine(sa), "Eddystone Rocks and lighthouse, Example Photographer, CC BY-SA 4.0, via Wikimedia Commons");
  assert.equal(sa.credit, creditLine(sa));
  assert.equal(creditLine(pd), "Eddystone Lighthouse 1882 engraving, public domain, via Wikimedia Commons");
  const noArtist = { ...sa, author: "" };
  assert.ok(creditLine(noArtist).includes("unknown author"));
});

const scripted = (host, status, body = "{}", code = 0) =>
  host.spawnScript((cmd, args, o, p) => { host.seen = [cmd, args, o]; p.out(`${body}\n${status}`); p.exit(code); });

test("curlGet: 200 ok, 429 and 403 and 500 refused, argument list with UA", async () => {
  const host = new FakeHost();
  scripted(host, 200, '{"a":1}');
  const r = await curlGet(host, "https://x.test/?a=b&c=d", { timeout: 1000 });
  assert.deepEqual([r.ok, r.status, r.body, r.refused], [true, 200, '{"a":1}', false]);
  const [cmd, args] = host.seen;
  assert.equal(cmd, "curl");
  assert.equal(args[args.indexOf("-A") + 1], UA);
  assert.ok(args.includes("-sS") && args.includes("-L") && args.includes("-g"));
  assert.notEqual(host.seen[2]?.shell, true);
  assert.equal(args.at(-1), "https://x.test/?a=b&c=d");
  assert.equal(args[args.indexOf("-w") + 1], "\n%{http_code}");
  for (const s of [429, 403, 503]) { scripted(host, s); const x = await curlGet(host, "u"); assert.deepEqual([x.ok, x.refused], [false, true], String(s)); assert.ok(x.why); }
  scripted(host, 404); const n = await curlGet(host, "u"); assert.deepEqual([n.ok, n.refused], [false, false]);
});

test("curlGet: curl failure and timeout are refused; out writes a file", async () => {
  const host = new FakeHost();
  host.spawnScript((c, a, o, p) => { p.err("curl: (28) timed out"); p.exit(28); });
  const r = await curlGet(host, "u");
  assert.equal(r.refused, true);
  assert.match(r.why, /28/);
  host.spawnScript(() => {});
  const t = await curlGet(host, "u", { timeout: 20 });
  assert.equal(t.refused, true);
  assert.match(t.why, /timed out/);
  scripted(host, 200, "");
  await curlGet(host, "u", { out: "S:\\a & b\\x.jpg" });
  const args = host.seen[1];
  assert.equal(args[args.indexOf("-o") + 1], "S:\\a & b\\x.jpg");
});

test("commonsSearch returns results, empty, or throws refused", async () => {
  const host = new FakeHost();
  scripted(host, 200, JSON.stringify(fixture));
  assert.equal((await commonsSearch(host, "eddystone")).results.length, 3);
  assert.ok(host.seen[1].at(-1).includes("gsrsearch=eddystone"));
  scripted(host, 200, '{"batchcomplete":""}');
  assert.deepEqual(await commonsSearch(host, "zzz"), { results: [] });
  scripted(host, 200, "<html>Please slow down</html>");
  await assert.rejects(commonsSearch(host, "x"), (e) => e.refused === true && /JSON/.test(e.message));
  scripted(host, 200, '{"error":{"code":"x"}}');
  await assert.rejects(commonsSearch(host, "x"), (e) => e.refused === true);
  scripted(host, 429);
  await assert.rejects(commonsSearch(host, "x"), (e) => e.refused === true && /429/.test(e.message));
});

// ---- final review fixes ----

test("M3: big asks for min(width, 4000) px", () => {
  const f = structuredClone(fixture);
  f.query.pages["1007"].imageinfo[0].width = 9000;
  assert.ok(parseSearch(f).results.find((r) => r.pageid === 1007).big.includes("/lossy-page1-4000px-"));
  assert.ok(parseSearch(fixture).results.find((r) => r.pageid === 1007).big.includes("/lossy-page1-3000px-"));
});

// curl with -o: the body goes to the file, stdout carries only the status.
const toFile = (host, status, body, { write = true } = {}) => host.spawnScript((cmd, args, o, p) => {
  host.seen = [cmd, args, o];
  const oi = args.indexOf("-o");
  if (oi >= 0 && write) host.files.set(args[oi + 1], body);
  p.out(oi >= 0 ? `\n${status}` : `${body}\n${status}`);
  p.exit(0);
});

test("F2: commonsSearch with tmpDir reads the reply from <tmpDir>\\commons_search_<n>.json", async () => {
  const host = new FakeHost();
  const tmp = "S:\\F\\studio\\tmp";
  toFile(host, 200, JSON.stringify(fixture) + " ".repeat(60000));
  const r = await commonsSearch(host, "eddystone", { tmpDir: tmp });
  assert.equal(r.results.length, 3);
  const args = host.seen[1];
  const out = args[args.indexOf("-o") + 1];
  assert.match(out, /^S:\\F\\studio\\tmp\\commons_search_\d+\.json$/);
  assert.equal(args[args.indexOf("-w") + 1], "\n%{http_code}");
});

test("F2: a stale reply file is never read as this search's reply", async () => {
  const host = new FakeHost();
  const tmp = "S:\\F\\studio\\tmp";
  toFile(host, 200, JSON.stringify(fixture));
  await commonsSearch(host, "a", { tmpDir: tmp });
  const first = host.seen[1][host.seen[1].indexOf("-o") + 1];
  for (let i = 0; i < 40; i++) {
    toFile(host, 200, "", { write: false });
    const name = await commonsSearch(host, "b", { tmpDir: tmp }).then(() => "ok", (e) => e.refused);
    assert.equal(name, true);
  }
  assert.ok(first);
});
