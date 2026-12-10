// app.js needs a browser, so this reads its source: Studio opening must not wait on the server.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
const body = src.slice(src.indexOf("async function loadRoot()"), src.indexOf("function startRoot()"));

test("loadRoot starts the link after scanning films, without waiting on it, and catches a throw", () => {
  assert.ok(body.includes("app.jobs.restore(saved)"));
  assert.doesNotMatch(body, /await\s+startLink\(/);
  const scan = body.indexOf("scanFilms(");
  const link = body.indexOf("startLink(");
  assert.ok(scan > 0 && link > scan, "startLink comes after scanFilms");
  assert.ok(body.indexOf("app.jobs.restore(saved)") < link, "reconcile and tidy still follow restore");
  assert.match(body.slice(link - 200, link + 200), /try\s*\{[^}]*startLink\(/);
});

test("acceptance step 18 uses the real button label", () => {
  const doc = readFileSync(new URL("../docs/acceptance-slice1.md", import.meta.url), "utf8");
  const step = doc.split("\n").find((l) => l.startsWith("18. If a ComfyUI job fails"));
  assert.ok(step);
  assert.doesNotMatch(step, /\*\*Check\*\*/);
  assert.match(step, /\*\*Check again\*\*/);
});

const fnBody = (name) => { const i = src.indexOf(name); assert.ok(i >= 0, name); return src.slice(i, src.indexOf("\n}\n", i)); };

test("the director plans shots, music and the join through the same code as the buttons", () => {
  assert.match(fnBody("async function makeShotList()"), /await planShotsNow\(\)/);
  assert.match(fnBody("async function planMusic()"), /await planMusicNow\(\)/);
  assert.match(src, /joinVoiceover: stepAction\("VOICEOVER", async \(allowFlagged\) => \{\s*userStarted\(\);\s*await joinNow\(allowFlagged\);/);
  const open = src.slice(src.indexOf("const directors = makeDirectorSlot("), src.indexOf("function openDirector(store)"));
  for (const k of ["planShots: () => { own(); return planShotsNow(); }", "planMusic: () => { own(); return planMusicNow(); }", "join: () => { own(); return joinNow(false); }"]) assert.ok(open.includes(k), k);
});

test("every save and job change kicks the open film's director; opening another film stops it", () => {
  assert.match(src, /onSaved: \(\) => \{ render\(\); kickDirector\(\); \}/);
  assert.match(src, /app\.jobs\.onChange\(\(list\) => \{ onJobsChanged\(list\); render\(\); kickDirector\(\); \}\)/);
  assert.match(fnBody("function resetReview()"), /closeDirector\(\)/);
  assert.match(fnBody("async function openReview(dir)"), /openDirector\(store\)/);
  assert.match(fnBody("function kickDirector()"), /app\.store !== cur\.store/);
});

test("The user's choose, redo and score choice on the cards are marked as their", () => {
  assert.match(src, /choose: cardAction\(async \(id, n\) => \{ await choose\(ctx\(\), id, n\); await markJon\(id, \{ n \}\); \}\)/);
  assert.match(src, /chooseAudio: cardAction\(async \(id, n\) => \{ await chooseAudio\(ctx\(\), id, n\); await markJon\(id, \{ n \}\); \}\)/);
  const redo = src.slice(src.indexOf("  redo: cardAction("), src.indexOf("  make3d:"));
  assert.match(redo, /await startTake\(ctx\(\), id, \{ note: note\.trim\(\) \}\);\s*await markJon\(id\);/);
  assert.match(redo, /if \(!paid\(id, clipEstimate\(id\)\)\) return;/); // the press-again cost check stays
});

test("the version label is v45", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /<span class="ver"[^>]*>v45<\/span>/);
});

test("a replaced director's moves can't land on the film: own() checks this director, and the slot waits for the old one", () => {
  const slot = src.slice(src.indexOf("const directors = makeDirectorSlot("), src.indexOf("function openDirector(store)"));
  assert.match(slot, /const own = \(\) => \{ if \(!isCurrent\(\) \|\| app\.store !== store\) throw new Error\(FILM_CLOSED\); \};/);
  assert.match(fnBody("function openDirector(store)"), /directors\.open\(store\)/);
  assert.match(fnBody("function closeDirector()"), /directors\.close\(\)/);
  assert.match(fnBody("function directorAction(fn)"), /await cur\.started;/);
});

test("marking the user's pick never fails the card's own press", () => {
  assert.match(fnBody("async function markJon(id, opts)"), /try \{[^}]*ops\.markJon\(id, opts\);\s*\}\s*catch \(e\) \{ console\.error\(e\); \}/);
});

test("the panel's redo is priced against the ceiling before the card's redo, and refunded when no take started", () => {
  const redo = src.slice(src.indexOf("  redo: directorAction("), src.indexOf("  useLibrary: directorAction("));
  const charge = redo.indexOf("await ops.chargeRedo(id)"), card = redo.indexOf("reviewActions.redo(id, note)");
  assert.ok(charge > 0 && card > charge);
  assert.match(redo, /const \{ ops, store \} = cur;/); // the film the press was made on, once
  assert.match(redo, /if \(!charge\.go\) throw new Error\(charge\.why\);/); // said plainly, never dropped
  assert.match(redo, /if \(app\.store !== store \|\| app\.director !== cur\) throw new Error\(FILM_CLOSED\);\s*ok = await reviewActions\.redo/);
  assert.match(redo, /if \(takes\(\) === before\) await charge\.refund\(\)\.catch\(\(e\) => console\.error\(e\)\);/);
  assert.match(src, /computer: app\.computer,\n  \}\);\n  const d = makeDirector\(/);
});
