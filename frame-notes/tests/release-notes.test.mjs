import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { notesFor } from "../build/release-notes.mjs";

const log = "# Changes\n\nIntro.\n\n## 1.4.0\n\n- New thing\n- Another\n\n## 1.3.2\n\n- Older thing\n\n## 1.3\n\n- Oldest\n";

test("notesFor gives one version's section and how to get it", () => {
  const n = notesFor(log, "1.4.0");
  assert.match(n, /^- New thing\n- Another\n\n/);
  assert.doesNotMatch(n, /Older thing|Intro/);
  assert.match(n, /Frame-Notes-Setup-1\.4\.0\.exe/);
  assert.match(n, /click \*\*Update\*\*/i);
  assert.match(notesFor(log, "1.3.2"), /^- Older thing\n\n/);
  assert.doesNotMatch(notesFor(log, "1.3"), /Older thing/);
});

test("notesFor refuses a version with nothing written about it", () => {
  assert.throws(() => notesFor(log, "9.9.9"), /CHANGELOG/);
  assert.throws(() => notesFor("## 1.4.0\n\n\n## 1.3.0\n\n- x\n", "1.4.0"), /CHANGELOG/);
});

test("the changelog says what is in this version, so a release can be published", async () => {
  const v = (await fs.readFile(new URL("../VERSION", import.meta.url), "utf8")).trim();
  const n = notesFor(await fs.readFile(new URL("../CHANGELOG.md", import.meta.url), "utf8"), v);
  assert.ok(n.length > 40);
});
