import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SERVER = fileURLToPath(new URL("../server.mjs", import.meta.url));

test("running from the command line clears preview copies nobody has played for a month", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fn-cli-"));
  const films = path.join(dir, "films"), store = path.join(dir, "appdata"), previews = path.join(store, "FrameNotes", "previews");
  await fs.mkdir(films); await fs.mkdir(previews, { recursive: true });
  const old = path.join(previews, "old-0000000000000000.mp4"), recent = path.join(previews, "new-1111111111111111.mp4");
  await fs.writeFile(old, "x"); await fs.writeFile(recent, "x");
  const longAgo = new Date(Date.now() - 40 * 24 * 3600 * 1000); await fs.utimes(old, longAgo, longAgo);
  // LOCALAPPDATA points at a temp folder, so the real Frame Notes settings and remembered folder are not touched.
  const child = spawn(process.execPath, [SERVER, films, "--no-open", "--port", "4960"], { env: { ...process.env, LOCALAPPDATA: store }, stdio: ["ignore", "pipe", "pipe"] });
  try {
    await new Promise((resolve, reject) => {
      child.stdout.on("data", (d) => { if (String(d).includes("Page:")) resolve(); });
      child.once("exit", (code) => reject(new Error("the engine stopped early, code " + code)));
      setTimeout(() => reject(new Error("the engine did not start")), 10000);
    });
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && (await fs.readdir(previews)).length > 1) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(await fs.readdir(previews), ["new-1111111111111111.mp4"]);
  } finally { child.kill(); await new Promise((r) => setTimeout(r, 100)); await fs.rm(dir, { recursive: true, force: true }); }
});
