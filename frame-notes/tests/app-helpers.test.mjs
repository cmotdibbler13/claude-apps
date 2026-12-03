import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { targetFromArgv, resolveTarget, visibleBounds } from "../app-helpers.mjs";

test("targetFromArgv takes the first real path and skips switches", () => {
  assert.equal(targetFromArgv([]), null);
  assert.equal(targetFromArgv(["", "  "]), null);
  assert.equal(targetFromArgv(["--allow-file-access-from-files", "--original-process-start-time=13399", "C:\\Films\\Skara Brae"]), "C:\\Films\\Skara Brae");
  assert.equal(targetFromArgv(['"C:\\Films\\a b.mp4"', "C:\\other"]), "C:\\Films\\a b.mp4");
});

test("resolveTarget opens a folder, or a video's folder with that video first", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fn-"));
  try {
    await fs.writeFile(path.join(dir, "clip one.mp4"), "x");
    assert.deepEqual(await resolveTarget(dir), { root: dir, first: "" });
    assert.deepEqual(await resolveTarget(path.join(dir, "clip one.mp4")), { root: dir, first: "clip one.mp4" });
    assert.deepEqual(await resolveTarget("clip one.mp4", dir), { root: dir, first: "clip one.mp4" });
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("resolveTarget gives nothing for a folder that has gone (unplugged drive)", async () => {
  assert.equal(await resolveTarget(path.join(os.tmpdir(), "fn-not-here-" + Date.now())), null);
  assert.equal(await resolveTarget(""), null);
  assert.equal(await resolveTarget(null), null);
});

const one = [{ x: 0, y: 0, width: 1920, height: 1040 }];
const fallback = { width: 1600, height: 960 };

test("visibleBounds keeps a saved window that is on a screen", () => {
  const saved = { x: 100, y: 50, width: 1200, height: 800 };
  assert.deepEqual(visibleBounds(saved, one, fallback), saved);
  const second = { x: 2000, y: 100, width: 1200, height: 800 };
  assert.deepEqual(visibleBounds(second, [...one, { x: 1920, y: 0, width: 1920, height: 1040 }], fallback), second);
});

test("visibleBounds drops a window saved on a screen that is no longer there", () => {
  assert.deepEqual(visibleBounds({ x: 2000, y: 100, width: 1200, height: 800 }, one, fallback), { width: 1600, height: 960 });
  // Only a sliver still on screen is not enough to grab.
  assert.deepEqual(visibleBounds({ x: 1900, y: 100, width: 1200, height: 800 }, one, fallback), { width: 1600, height: 960 });
});

test("visibleBounds copes with no saved window, rubbish, and a small screen", () => {
  assert.deepEqual(visibleBounds(null, one, fallback), { width: 1600, height: 960 });
  assert.deepEqual(visibleBounds({ x: "a", width: 0 }, one, fallback), { width: 1600, height: 960 });
  assert.deepEqual(visibleBounds(null, [{ x: 0, y: 0, width: 1366, height: 728 }], fallback), { width: 1366, height: 728 });
  assert.deepEqual(visibleBounds(null, [], fallback), { width: 1600, height: 960 });
});
