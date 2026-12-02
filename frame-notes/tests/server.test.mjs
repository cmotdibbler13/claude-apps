import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { safeJoin, notesName, timecode, notesMarkdown, listVideos, createServer } from "../server.mjs";

test("safeJoin keeps paths inside the folder", () => {
  const root = path.resolve("/films/a");
  assert.equal(safeJoin(root, "video/x.mp4"), path.join(root, "video", "x.mp4"));
  assert.throws(() => safeJoin(root, "../b/x.mp4"));
  assert.throws(() => safeJoin(root, "video/../../b"));
});

test("notesName flattens folders", () => {
  assert.equal(notesName("video/out/film v2.mp4"), "video__out__film v2.mp4.notes.json");
});

test("timecode is min:sec:frame", () => {
  assert.equal(timecode(0, 24), "0:00:00");
  assert.equal(timecode(1.5, 24), "0:01:12");
  assert.equal(timecode(3725, 30), "1:02:05:00");
});

test("markdown counts open notes and ticks done ones", () => {
  const md = notesMarkdown([{ video: "a.mp4", fps: 24, notes: [
    { time: 1, frame: 24, timecode: "0:01:00", x: 0.5, y: 0.25, text: "fix", status: "open" },
    { time: 2, frame: 48, timecode: "0:02:00", x: null, y: null, text: "ok", status: "done", reply: "done it" }] }]);
  assert.match(md, /1 open note\./);
  assert.match(md, /- \[ \] \*\*0:01:00\*\* \(frame 24, at 50% across, 25% down\): fix/);
  assert.match(md, /- \[x\] \*\*0:02:00\*\* \(frame 48, whole frame\): ok\n  - Reply: done it/);
});

test("server lists videos, saves notes and refuses outside paths", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "fn-"));
  await fs.mkdir(path.join(root, "video"));
  await fs.writeFile(path.join(root, "video", "a.mp4"), Buffer.alloc(1000));
  assert.deepEqual((await listVideos(root)).map((v) => v.path), ["video/a.mp4"]);
  const server = createServer(root);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const doc = { video: "video/a.mp4", fps: 24, notes: [{ id: "n1", time: 1, frame: 24, timecode: "0:01:00", x: 0.1, y: 0.2, text: "hello", status: "open" }] };
    assert.equal((await fetch(base + "/api/notes", { method: "POST", body: JSON.stringify(doc) })).status, 200);
    const back = await (await fetch(base + "/api/notes?video=video/a.mp4")).json();
    assert.equal(back.notes[0].text, "hello");
    assert.match(await fs.readFile(path.join(root, "review_notes", "NOTES.md"), "utf8"), /hello/);
    const r = await fetch(base + "/media?path=video/a.mp4", { headers: { Range: "bytes=10-19" } });
    assert.equal(r.status, 206); assert.equal((await r.arrayBuffer()).byteLength, 10);
    assert.equal((await fetch(base + "/media?path=../../etc/passwd")).status, 403);
    assert.equal((await fetch(base + "/api/notes", { method: "POST", body: JSON.stringify({ video: "../x.mp4", notes: [] }) })).status, 403);
  } finally { server.close(); await fs.rm(root, { recursive: true, force: true }); }
});

test("isNewer compares versions number by number", async () => {
  const { isNewer } = await import("../updater.mjs");
  assert.equal(isNewer("1.10.0", "1.9.2"), true);
  assert.equal(isNewer("1.1.0", "1.1.0"), false);
  assert.equal(isNewer("1.1", "1.1.1"), false);
  assert.equal(isNewer("2.0.0", "1.99.99"), true);
});

test("other websites can't save notes or start an update", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "fn-"));
  const server = createServer(root);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const body = JSON.stringify({ video: "a.mp4", notes: [] });
    assert.equal((await fetch(base + "/api/notes", { method: "POST", body, headers: { Origin: "https://evil.example" } })).status, 403);
    assert.equal((await fetch(base + "/api/update", { method: "POST", headers: { Origin: "https://evil.example" } })).status, 403);
    assert.equal((await fetch(base + "/api/notes", { method: "POST", body, headers: { Origin: base } })).status, 200);
  } finally { server.close(); await fs.rm(root, { recursive: true, force: true }); }
});

test("app mode: starts with no folder, opens one, and hears the window say goodbye", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fn-"));
  await fs.writeFile(path.join(dir, "clip.mp4"), Buffer.alloc(10));
  let byes = 0, seen = 0, chosen = null;
  const server = createServer(null, { pickFolder: async () => dir, onFolder: (r) => { chosen = r; }, onBye: () => byes++, onSeen: () => seen++ });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await (await fetch(base + "/api/info")).json()).root, null);
    assert.equal((await fetch(base + "/api/videos")).status, 409);
    const r = await (await fetch(base + "/api/open-folder", { method: "POST" })).json();
    assert.equal(r.changed, true);
    assert.equal(chosen, path.resolve(dir));
    assert.deepEqual((await (await fetch(base + "/api/videos")).json()).map((v) => v.path), ["clip.mp4"]);
    await fetch(base + "/api/bye", { method: "POST" });
    assert.equal(byes, 1);
    assert.ok(seen >= 4);
  } finally { server.close(); await fs.rm(dir, { recursive: true, force: true }); }
});
