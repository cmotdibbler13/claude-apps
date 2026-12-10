import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createPreviews } from "../preview.mjs";
import { safeJoin, notesName, timecode, frameTimecode, notesMarkdown, listVideos, createServer, PROBE_OPTIONS } from "../server.mjs";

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
  let applied = 0;
  const server = createServer(root, { updater: { check: async () => ({ local: "1.3.0" }), apply: async () => { applied++; return { updated: true, version: "9.9.9" }; } } });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const body = JSON.stringify({ video: "a.mp4", notes: [] });
    assert.equal((await fetch(base + "/api/notes", { method: "POST", body, headers: { Origin: "https://evil.example" } })).status, 403);
    assert.equal((await fetch(base + "/api/update", { method: "POST", headers: { Origin: "https://evil.example" } })).status, 403);
    assert.equal(applied, 0);
    assert.equal((await fetch(base + "/api/notes", { method: "POST", body, headers: { Origin: base } })).status, 200);
  } finally { server.close(); await fs.rm(root, { recursive: true, force: true }); }
});

test("update check and install go through the updater it is given", async () => {
  let applied = 0;
  const updater = { check: async () => ({ local: "1.3.0", remote: "1.4.0", newer: true }), apply: async () => { applied++; return { updated: true, version: "1.4.0" }; } };
  const server = createServer(null, { updater, app: true });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const info = await (await fetch(base + "/api/info")).json();
    assert.equal(info.updates, true);
    assert.equal(info.app, true);
    assert.deepEqual(await (await fetch(base + "/api/version")).json(), { local: "1.3.0", remote: "1.4.0", newer: true });
    assert.deepEqual(await (await fetch(base + "/api/update", { method: "POST" })).json(), { updated: true, version: "1.4.0" });
    assert.equal(applied, 1);
  } finally { server.close(); }
});

test("with no updater there is nothing to update", async () => {
  const server = createServer(null);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const info = await (await fetch(base + "/api/info")).json();
    assert.equal(info.updates, false);
    assert.equal(info.app, false);
    const local = (await fs.readFile(new URL("../VERSION", import.meta.url), "utf8")).trim();
    assert.deepEqual(await (await fetch(base + "/api/version")).json(), { local });
    assert.equal((await fetch(base + "/api/update", { method: "POST" })).status, 404);
  } finally { server.close(); }
});

test("starts with no folder and opens the one chosen in the picker", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fn-"));
  await fs.writeFile(path.join(dir, "clip.mp4"), Buffer.alloc(10));
  let chosen = null;
  const server = createServer(null, { pickFolder: async () => dir, onFolder: (r) => { chosen = r; } });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await (await fetch(base + "/api/info")).json()).root, null);
    assert.equal((await fetch(base + "/api/videos")).status, 409);
    const r = await (await fetch(base + "/api/open-folder", { method: "POST" })).json();
    assert.equal(r.changed, true);
    assert.equal(chosen, path.resolve(dir));
    assert.deepEqual((await (await fetch(base + "/api/videos")).json()).map((v) => v.path), ["clip.mp4"]);
  } finally { server.close(); await fs.rm(dir, { recursive: true, force: true }); }
});

test("setRoot switches an open app to another folder", async () => {
  const a = await fs.mkdtemp(path.join(os.tmpdir(), "fn-")), b = await fs.mkdtemp(path.join(os.tmpdir(), "fn-"));
  await fs.writeFile(path.join(a, "one.mp4"), Buffer.alloc(10));
  await fs.writeFile(path.join(b, "two.mp4"), Buffer.alloc(10));
  const server = createServer(a);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal(server.getRoot(), path.resolve(a));
    server.setRoot(b);
    assert.equal(server.getRoot(), path.resolve(b));
    assert.deepEqual((await (await fetch(base + "/api/videos")).json()).map((v) => v.path), ["two.mp4"]);
    assert.equal((await (await fetch(base + "/api/info")).json()).root, path.resolve(b));
  } finally { server.close(); await fs.rm(a, { recursive: true, force: true }); await fs.rm(b, { recursive: true, force: true }); }
});

test("reading a video's frame rate never opens a console window", () => {
  // The Windows app has no console of its own, so without this ffprobe flashes one up for every video.
  assert.equal(PROBE_OPTIONS.windowsHide, true);
});

test("timecode names the frame a time falls in, so it always agrees with the frame number", () => {
  // Stepping to frame 1 at 25 fps seeks to the middle of that frame (0.06 s): that is still frame 1, not frame 2.
  assert.equal(timecode((1 + 0.5) / 25, 25), "0:00:01");
  assert.equal(timecode((49 + 0.5) / 25, 25), "0:01:24");
  assert.equal(timecode(2, 25), "0:02:00");
  assert.equal(timecode(0.1 + 0.2, 10), "0:00:03");
});

const withServer = async (root, opts, fn) => {
  const server = createServer(root, opts);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try { return await fn(`http://127.0.0.1:${server.address().port}`, server); } finally { server.close(); }
};

test("frameTimecode turns a frame number into min:sec:frame", () => {
  assert.equal(frameTimecode(1, 25), "0:00:01");
  assert.equal(frameTimecode(49, 25), "0:01:24");
  assert.equal(frameTimecode(30 * 3725, 30), "1:02:05:00");
});

test("saving corrects a stale timecode from the note's frame number, in the file and in NOTES.md", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "fn-"));
  await fs.writeFile(path.join(root, "a.mp4"), Buffer.alloc(10));
  try {
    await withServer(root, {}, async (base) => {
      const doc = { video: "a.mp4", fps: 25, notes: [
        { id: "n1", time: 0.06, frame: 1, timecode: "0:00:02", x: null, y: null, text: "one ahead", status: "open" },
        { id: "n2", time: 3, timecode: "kept", x: null, y: null, text: "no frame number", status: "open" }] };
      assert.equal((await fetch(base + "/api/notes", { method: "POST", body: JSON.stringify(doc) })).status, 200);
      const back = await (await fetch(base + "/api/notes?video=a.mp4")).json();
      assert.equal(back.notes[0].timecode, "0:00:01");
      assert.equal(back.notes[1].timecode, "kept");
      assert.match(await fs.readFile(path.join(root, "review_notes", "NOTES.md"), "utf8"), /\*\*0:00:01\*\* \(frame 1,/);
    });
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("NOTES.md shows the right timecode for other videos' older notes too", () => {
  const md = notesMarkdown([{ video: "old.mp4", fps: 25, notes: [{ time: 0.06, frame: 1, timecode: "0:00:02", x: null, y: null, text: "stale", status: "open" }] }]);
  assert.match(md, /\*\*0:00:01\*\* \(frame 1, whole frame\): stale/);
});

test("a folder picked in the dialog is dropped if another folder was opened meanwhile", async () => {
  const a = await fs.mkdtemp(path.join(os.tmpdir(), "fn-")), b = await fs.mkdtemp(path.join(os.tmpdir(), "fn-")), c = await fs.mkdtemp(path.join(os.tmpdir(), "fn-"));
  try {
    let server, chosen = null;
    await withServer(a, { pickFolder: async () => { server.setRoot(b); return c; }, onFolder: (r) => { chosen = r; } }, async (base, s) => {
      server = s;
      const r = await (await fetch(base + "/api/open-folder", { method: "POST" })).json();
      assert.equal(r.changed, false);
      assert.equal(s.getRoot(), path.resolve(b));
      assert.equal(chosen, null);
    });
  } finally { for (const d of [a, b, c]) await fs.rm(d, { recursive: true, force: true }); }
});

test("the engine only answers requests addressed to itself", async () => {
  const ask = (port, host) => new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port, path: "/api/info", headers: { Host: host } }, (res) => { res.resume(); resolve(res.statusCode); }).on("error", reject);
  });
  await withServer(null, {}, async (base, s) => {
    const port = s.address().port;
    assert.equal(await ask(port, `evil.example:${port}`), 403);
    assert.equal(await ask(port, "evil.example"), 403);
    assert.equal(await ask(port, `127.0.0.1:${port}`), 200);
    assert.equal(await ask(port, `localhost:${port}`), 200);
  });
});

test("volume and mute are remembered between runs, and rubbish is ignored", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fn-"));
  const settingsFile = path.join(dir, "store", "settings.json");
  const post = (base, body) => fetch(base + "/api/settings", { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());
  try {
    await withServer(null, { settingsFile }, async (base) => {
      assert.deepEqual(await (await fetch(base + "/api/settings")).json(), { volume: 1, muted: false });
      assert.deepEqual(await post(base, { volume: 0.4, muted: true }), { volume: 0.4, muted: true });
      assert.deepEqual(await post(base, { volume: 7, muted: "yes", other: 1 }), { volume: 1, muted: true });
      assert.deepEqual(await post(base, { volume: "loud" }), { volume: 1, muted: true });
      assert.deepEqual(await post(base, { volume: 0.25 }), { volume: 0.25, muted: true });
    });
    await withServer(null, { settingsFile }, async (base) => {
      assert.deepEqual(await (await fetch(base + "/api/settings")).json(), { volume: 0.25, muted: true });
    });
    await fs.writeFile(settingsFile, "not json");
    await withServer(null, { settingsFile }, async (base) => {
      assert.deepEqual(await (await fetch(base + "/api/settings")).json(), { volume: 1, muted: false });
    });
    await withServer(null, {}, async (base) => {  // nowhere to keep them: still works for this run
      assert.deepEqual(await post(base, { volume: 0.5 }), { volume: 0.5, muted: false });
    });
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("a preview copy is made on request and then played in place of the file", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "fn-"));
  await fs.writeFile(path.join(root, "layer.mov"), "prores bytes");
  const previews = createPreviews({ cacheDir: path.join(root, ".cache"), transcode: async ({ output }) => { await fs.writeFile(output, "mp4 copy"); }, available: async () => true });
  try {
    await withServer(root, { previews }, async (base) => {
      const q = "?video=layer.mov";
      assert.deepEqual(await (await fetch(base + "/api/preview" + q)).json(), { state: "none" });
      assert.equal((await fetch(base + "/media?path=layer.mov&preview=1")).status, 404);
      assert.equal((await (await fetch(base + "/api/preview" + q, { method: "POST" })).json()).state, "working");
      await new Promise((r) => setTimeout(r, 50));
      assert.deepEqual(await (await fetch(base + "/api/preview" + q)).json(), { state: "ready" });
      const r = await fetch(base + "/media?path=layer.mov&preview=1");
      assert.equal(r.headers.get("content-type"), "video/mp4");
      assert.equal(await r.text(), "mp4 copy");
      assert.equal(await (await fetch(base + "/media?path=layer.mov")).text(), "prores bytes");
      assert.equal((await fetch(base + "/api/preview?video=../x.mov", { method: "POST" })).status, 403);
      assert.equal((await fetch(base + "/api/preview" + q, { method: "POST", headers: { Origin: "https://evil.example" } })).status, 403);
    });
    await withServer(root, {}, async (base) => {  // no preview maker given (no ffmpeg)
      assert.deepEqual(await (await fetch(base + "/api/preview?video=layer.mov")).json(), { state: "unavailable" });
      assert.deepEqual(await (await fetch(base + "/api/preview?video=layer.mov", { method: "POST" })).json(), { state: "unavailable" });
    });
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("a folder picked in the dialog is dropped even if the same folder was reopened meanwhile", async () => {
  const a = await fs.mkdtemp(path.join(os.tmpdir(), "fn-")), c = await fs.mkdtemp(path.join(os.tmpdir(), "fn-"));
  try {
    let server;
    await withServer(a, { pickFolder: async () => { server.setRoot(a); return c; } }, async (base, s) => {
      server = s;
      const r = await (await fetch(base + "/api/open-folder", { method: "POST" })).json();
      assert.equal(r.changed, false);
      assert.equal(s.getRoot(), path.resolve(a));
    });
  } finally { for (const d of [a, c]) await fs.rm(d, { recursive: true, force: true }); }
});

test("preview copies are only made for video files", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "fn-"));
  await fs.writeFile(path.join(root, "notes.txt"), "not a video");
  let started = 0;
  const previews = { status: async () => ({ state: "none" }), start: async () => { started++; return { state: "working", percent: 0 }; }, file: async () => null };
  try {
    await withServer(root, { previews }, async (base) => {
      assert.equal((await fetch(base + "/api/preview?video=notes.txt", { method: "POST" })).status, 400);
      assert.equal((await fetch(base + "/api/preview?video=notes.txt")).status, 400);
      assert.equal(started, 0);
    });
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("a video that has been deleted or moved is reported as missing, not offered a preview copy", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "fn-"));
  let started = 0;
  const previews = { status: async () => ({ state: "none" }), start: async () => { started++; return { state: "none" }; }, file: async () => null };
  try {
    await withServer(root, { previews }, async (base) => {
      assert.deepEqual(await (await fetch(base + "/api/preview?video=gone.mov")).json(), { state: "missing" });
      assert.deepEqual(await (await fetch(base + "/api/preview?video=gone.mov", { method: "POST" })).json(), { state: "missing" });
      assert.equal(started, 0);
    });
    await withServer(root, {}, async (base) => {  // the same answer when no previews can be made at all
      assert.deepEqual(await (await fetch(base + "/api/preview?video=gone.mov")).json(), { state: "missing" });
    });
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
