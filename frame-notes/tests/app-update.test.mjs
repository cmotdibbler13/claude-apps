import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pickRelease, downloadInstaller, installerUpdater, cleanDownloads } from "../app-update.mjs";

const BASE = "https://github.com/cmotdibbler13/claude-apps/releases/download";
const rel = (v, extra = {}, asset = {}) => ({
  tag_name: `frame-notes-v${v}`, draft: false, prerelease: false,
  assets: [{ name: `Frame-Notes-Setup-${v}.exe`, size: 5, browser_download_url: `${BASE}/frame-notes-v${v}/Frame-Notes-Setup-${v}.exe`, digest: null, ...asset }],
  ...extra,
});
const bytes = Buffer.from("hello");
const sha = crypto.createHash("sha256").update(bytes).digest("hex");
const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), "fn-upd-"));

test("VERSION and package.json agree", async () => {
  const v = (await fs.readFile(new URL("../VERSION", import.meta.url), "utf8")).trim();
  const pkg = JSON.parse(await fs.readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.version, v);
});

test("pickRelease takes the newest Frame Notes installer, whatever order GitHub lists them in", () => {
  const r = pickRelease([rel("1.3.1"), rel("1.10.0", {}, { digest: "sha256:" + sha }), rel("1.4.0")], "1.3.0");
  assert.deepEqual(r, { version: "1.10.0", url: `${BASE}/frame-notes-v1.10.0/Frame-Notes-Setup-1.10.0.exe`, size: 5, sha256: sha });
  assert.equal(pickRelease([rel("1.3.1")], "1.3.0").sha256, null);
});

test("pickRelease ignores other apps, drafts, pre-releases and releases with no installer", () => {
  const others = [
    { tag_name: "stem-remixer-v9.0.0", draft: false, prerelease: false, assets: [{ name: "Stem-Remixer-Setup-9.0.0.exe", size: 5, browser_download_url: "x" }] },
    rel("2.0.0", { draft: true }), rel("2.1.0", { prerelease: true }),
    { ...rel("2.2.0"), assets: [{ name: "notes.txt", size: 1, browser_download_url: "x" }] },
    { tag_name: "frame-notes-vnext", draft: false, prerelease: false, assets: [] },
  ];
  assert.equal(pickRelease(others, "1.3.0"), null);
  assert.equal(pickRelease([...others, rel("1.3.1")], "1.3.0").version, "1.3.1");
});

test("pickRelease offers nothing when this copy is already the newest", () => {
  assert.equal(pickRelease([rel("1.3.0"), rel("1.2.0")], "1.3.0"), null);
  assert.equal(pickRelease([], "1.3.0"), null);
  assert.equal(pickRelease({ message: "API rate limit exceeded" }, "1.3.0"), null);
});

test("downloadInstaller saves the installer when its size and checksum are right", async () => {
  const dir = await tmp();
  try {
    const r = pickRelease([rel("1.4.0", {}, { digest: "sha256:" + sha })], "1.3.0");
    const file = await downloadInstaller(r, dir, async () => new Response(bytes));
    assert.equal(path.basename(file), "Frame-Notes-Setup-1.4.0.exe");
    assert.deepEqual(await fs.readFile(file), bytes);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("downloadInstaller keeps nothing from a download that was cut short or doesn't match its checksum", async () => {
  const dir = await tmp();
  try {
    const r = pickRelease([rel("1.4.0", {}, { digest: "sha256:" + sha })], "1.3.0");
    await assert.rejects(downloadInstaller(r, dir, async () => new Response(Buffer.from("hel"))), /incomplete/);
    await assert.rejects(downloadInstaller(r, dir, async () => new Response(Buffer.from("HELLO"))), /checksum/);
    await assert.rejects(downloadInstaller(r, dir, async () => new Response("gone", { status: 404 })), /404/);
    assert.deepEqual(await fs.readdir(dir), []);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("downloadInstaller only downloads from this app's releases", async () => {
  const dir = await tmp();
  try {
    let asked = 0;
    const bad = { version: "1.4.0", url: "https://evil.example/Frame-Notes-Setup-1.4.0.exe", size: 5, sha256: null };
    await assert.rejects(downloadInstaller(bad, dir, async () => { asked++; return new Response(bytes); }), /not from/);
    const odd = { version: "../../x", url: `${BASE}/frame-notes-v1.4.0/Frame-Notes-Setup-1.4.0.exe`, size: 5, sha256: null };
    await assert.rejects(downloadInstaller(odd, dir, async () => { asked++; return new Response(bytes); }), /version/);
    assert.equal(asked, 0);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

const api = (releases) => async (url) => {
  if (String(url).includes("api.github.com")) return new Response(JSON.stringify(releases), { headers: { "Content-Type": "application/json" } });
  return new Response(bytes);
};

test("update check says so when a newer installer is out, and when there isn't one", async () => {
  const u = (releases) => installerUpdater({ current: "1.3.0", tmpDir: os.tmpdir(), run: () => {}, quit: () => {}, fetchImpl: api(releases) });
  assert.deepEqual(await u([rel("1.4.0")]).check(), { local: "1.3.0", remote: "1.4.0", newer: true });
  assert.deepEqual(await u([rel("1.3.0")]).check(), { local: "1.3.0", remote: "1.3.0", newer: false });
  assert.deepEqual(await u([]).check(), { local: "1.3.0", remote: "1.3.0", newer: false });
});

test("update check reports an error instead of failing when GitHub can't be reached", async () => {
  const offline = installerUpdater({ current: "1.3.0", tmpDir: os.tmpdir(), run: () => {}, quit: () => {}, fetchImpl: async () => { throw new TypeError("fetch failed"); } });
  const r = await offline.check();
  assert.equal(r.local, "1.3.0");
  assert.match(r.error, /GitHub/);
  const limited = installerUpdater({ current: "1.3.0", tmpDir: os.tmpdir(), run: () => {}, quit: () => {}, fetchImpl: async () => new Response("{}", { status: 403 }) });
  assert.match((await limited.check()).error, /GitHub/);
});

test("installing an update runs the downloaded installer with its progress window, then quits", async () => {
  const dir = await tmp();
  try {
    const calls = [];
    const u = installerUpdater({ current: "1.3.0", tmpDir: dir, run: (file, args) => calls.push(["run", path.basename(file), args]), quit: () => calls.push(["quit"]), fetchImpl: api([rel("1.4.0")]) });
    assert.deepEqual(await u.apply(), { updated: true, version: "1.4.0" });
    assert.deepEqual(calls, [["run", "Frame-Notes-Setup-1.4.0.exe", ["--updated"]], ["quit"]]);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("installing does nothing when there is no newer version, or the download fails", async () => {
  const dir = await tmp();
  try {
    const calls = [];
    const mk = (fetchImpl) => installerUpdater({ current: "1.3.0", tmpDir: dir, run: () => calls.push("run"), quit: () => calls.push("quit"), fetchImpl });
    assert.deepEqual(await mk(api([rel("1.3.0")])).apply(), { updated: false, version: "1.3.0" });
    const cut = async (url) => String(url).includes("api.github.com") ? new Response(JSON.stringify([rel("1.4.0")])) : new Response(Buffer.from("he"));
    await assert.rejects(mk(cut).apply(), /incomplete/);
    assert.deepEqual(calls, []);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("a download that drops part-way leaves no file and says it was interrupted", async () => {
  const dir = await tmp();
  try {
    const r = pickRelease([rel("1.4.0")], "1.3.0");
    const dropped = async () => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array([104, 101])); c.error(new Error("socket hang up")); } }));
    await assert.rejects(downloadInstaller(r, dir, dropped), /interrupted/);
    assert.deepEqual(await fs.readdir(dir), []);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("if Windows won't start the installer, the update fails and Frame Notes stays open", async () => {
  const dir = await tmp();
  try {
    const calls = [];
    const u = installerUpdater({ current: "1.3.0", tmpDir: dir, run: async () => { throw new Error("spawn EACCES"); }, quit: () => calls.push("quit"), fetchImpl: api([rel("1.4.0")]) });
    await assert.rejects(u.apply(), /wouldn't start it.*EACCES/);
    assert.deepEqual(calls, []);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("a second click while an update is downloading joins the first instead of starting another", async () => {
  const dir = await tmp();
  try {
    let runs = 0, downloads = 0;
    const slow = async (url) => {
      if (String(url).includes("api.github.com")) return new Response(JSON.stringify([rel("1.4.0")]));
      downloads++; await new Promise((r) => setTimeout(r, 50)); return new Response(bytes);
    };
    const u = installerUpdater({ current: "1.3.0", tmpDir: dir, run: () => { runs++; }, quit: () => {}, fetchImpl: slow });
    const [a, b] = await Promise.all([u.apply(), u.apply()]);
    assert.deepEqual(a, { updated: true, version: "1.4.0" });
    assert.deepEqual(b, a);
    assert.equal(downloads, 1);
    assert.equal(runs, 1);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("a failed update can be tried again", async () => {
  const dir = await tmp();
  try {
    let fail = true;
    const flaky = async (url) => String(url).includes("api.github.com") ? new Response(JSON.stringify([rel("1.4.0")])) : new Response(fail ? Buffer.from("he") : bytes);
    const u = installerUpdater({ current: "1.3.0", tmpDir: dir, run: () => {}, quit: () => {}, fetchImpl: flaky });
    await assert.rejects(u.apply(), /incomplete/);
    fail = false;
    assert.deepEqual(await u.apply(), { updated: true, version: "1.4.0" });
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("cleanDownloads clears installers left by earlier updates and never fails", async () => {
  const dir = await tmp();
  await fs.writeFile(path.join(dir, "Frame-Notes-Setup-1.3.1.exe"), "old");
  await cleanDownloads(dir);
  assert.deepEqual(await fs.readdir(dir).catch(() => []), []);
  await cleanDownloads(path.join(dir, "never-existed"));
  await fs.rm(dir, { recursive: true, force: true });
});
