// This computer: its name, a small local record of which project folder it uses, and the settings
// that belong to one computer only (everything else in .studio-settings.json is shared).
import { runProcess } from "./proc.js";
import { join, isHomeRoot } from "./paths.js";
import { copyAsideOnceADay, writeSafely } from "./libraryio.js";
import { DESKTOP_TOOLS } from "./labels.js";

export const PER_COMPUTER = ["role", "autocueDir", "autocueRecordings", "autocuePython", "blenderPath", "stemRemixerDir", "ffmpegPath", "autostart", "laptopJobs"];
export const COMFY_KEYS = ["url", "outputDir", "exe"];
const STORE_KEY = "sms.computer";
// The name used when Windows' COMPUTERNAME can't be read: nothing is saved under it.
export const UNNAMED = "THIS-PC";
export const MSG_UNNAMED = "Studio couldn't read this computer's name, so it can't save settings for it.";

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

export async function echo(host, name) {
  const r = await runProcess(host, "cmd", ["/c", `echo %${name}%`], { timeout: 10000 });
  const v = r.stdout.trim();
  if (r.code !== 0 || !v || v === `%${name}%`) throw new Error(`no ${name}`);
  return v;
}

// Fills %NAME% (e.g. %USERPROFILE%, %LOCALAPPDATA%) in a default path from this computer's environment,
// so no one's home folder is written into the code. A name that can't be read is left as it is.
const envCache = new WeakMap();
export async function expandEnv(host, s) {
  if (typeof s !== "string" || !/%[A-Za-z_][A-Za-z0-9_]*%/.test(s)) return s;
  let cache = envCache.get(host);
  if (!cache) { cache = new Map(); envCache.set(host, cache); }
  let out = s;
  for (const [token, name] of [...s.matchAll(/%([A-Za-z_][A-Za-z0-9_]*)%/g)]) {
    const key = name.toUpperCase();
    if (!cache.has(key)) cache.set(key, echo(host, name).catch(() => null));
    const v = await cache.get(key);
    if (v) out = out.split(token).join(v);
  }
  return out;
}

export async function computerName(host) {
  try { return (await echo(host, "COMPUTERNAME")).toUpperCase(); } catch { return UNNAMED; }
}

function browserStore() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export function localStore(host) {
  const file = async () => {
    const dir = join(await echo(host, "APPDATA"), "Six Minutes Studio");
    return { dir, path: join(dir, "computer.json") };
  };
  return {
    async read() {
      try {
        const v = JSON.parse(await host.fs.read((await file()).path, "utf8"));
        if (isObj(v)) return v;
      } catch { /* fall back */ }
      try {
        const v = JSON.parse(browserStore()?.getItem(STORE_KEY) ?? "{}");
        return isObj(v) ? v : {};
      } catch { return {}; }
    },
    async write(obj) {
      let why;
      try {
        const { dir, path } = await file();
        await host.fs.mkdir(dir);
        await writeSafely(host, path, JSON.stringify(obj, null, 2));
        return;
      } catch (e) { why = e; /* fall back */ }
      const store = browserStore();
      if (!store) throw new Error(`Nowhere on this computer to keep it (${why?.message ?? why}).`);
      try { store.setItem(STORE_KEY, JSON.stringify(obj)); }
      catch (e) { throw new Error(`Nowhere on this computer to keep it (${e?.message ?? e}).`); }
    },
  };
}

// The graphics tools this computer's own entry sets up: it runs those itself instead of sending them to the desktop.
export function localTools(entry) {
  const e = isObj(entry) ? entry : {};
  const out = [];
  if (e.blenderPath) out.push("blender");
  if (isObj(e.comfy) && COMFY_KEYS.some((k) => e.comfy[k] !== undefined)) out.push("comfyui");
  if (isObj(e.stableAudio) && Object.keys(e.stableAudio).length) out.push("stableaudio");
  return out;
}

export const sendsToDesktop = (settings, tool) =>
  settings?.role === "laptop" && DESKTOP_TOOLS.has(tool) && !(settings.localTools ?? []).includes(tool);

// Merge one computer's entry over loaded settings (per-computer keys only).
export function applyComputer(out, entry, computer) {
  const e = isObj(entry) ? entry : {};
  const role = e.role === "laptop" ? "laptop" : "desktop";
  out.role = role;
  out.computer = computer ?? null;
  out.laptopJobs = e.laptopJobs === "paused" ? "paused" : "on";
  out.localTools = localTools(e);
  for (const k of PER_COMPUTER) {
    if (k === "role" || k === "autostart" || k === "laptopJobs" || e[k] === undefined) continue;
    out[k] = e[k];
  }
  if (isObj(e.comfy)) for (const k of COMFY_KEYS) if (e.comfy[k] !== undefined) out.comfy[k] = e.comfy[k];
  if (isObj(e.stableAudio)) out.stableAudio = { ...out.stableAudio, ...e.stableAudio };
  if (typeof e.autostart === "boolean") out.autostart = { comfy: e.autostart, stableAudio: e.autostart };
  else if (isObj(e.autostart)) out.autostart = { ...out.autostart, ...e.autostart };
  else if (role === "laptop") out.autostart = { comfy: false, stableAudio: false };
  return out;
}

export const samePath = (a, b) => String(a ?? "").replace(/\\+$/, "").toLowerCase() === String(b ?? "").replace(/\\+$/, "").toLowerCase();

// Ask the role when this computer's entry has none and it isn't on S: or the network path (which is the desktop by default).
// A computer whose name can't be read isn't asked: its answer couldn't be saved.
export function roleNeeded(raw, computer, root) {
  if (!root || computer === UNNAMED || isHomeRoot(root)) return false;
  const e = isObj(raw?.computers) ? raw.computers[computer] : null;
  return !(isObj(e) && typeof e.role === "string" && e.role);
}


export async function saveComputerSettings(host, root, computer, patch, { now = host.now?.() ?? Date.now() } = {}) {
  if (!computer || computer === UNNAMED) throw new Error(MSG_UNNAMED);
  for (const k of Object.keys(patch ?? {})) {
    if (k === "root" || k === "comfy" || k === "stableAudio" || PER_COMPUTER.includes(k)) continue;
    throw new Error(`${k} is shared by every computer.`);
  }
  if (isObj(patch.comfy)) {
    for (const k of Object.keys(patch.comfy)) if (!COMFY_KEYS.includes(k)) throw new Error(`comfy.${k} is shared by every computer.`);
  }
  const raw = await readSettingsFile(host, root);
  const computers = isObj(raw.computers) ? { ...raw.computers } : {};
  const old = isObj(computers[computer]) ? computers[computer] : {};
  const next = { ...old, ...patch };
  for (const k of ["comfy", "stableAudio"]) {
    if (isObj(patch[k])) next[k] = { ...(isObj(old[k]) ? old[k] : {}), ...patch[k] };
  }
  computers[computer] = next;
  await writeSettings(host, root, { ...raw, computers }, now);
}

// The settings file as stored ({} when there is none); an unreadable file throws, so nothing overwrites it.
export async function readSettingsFile(host, root) {
  const path = join(root, ".studio-settings.json");
  if (!(await host.fs.exists(path))) return {};
  let v;
  try { v = JSON.parse(await host.fs.read(path, "utf8")); } catch { throw new Error(`${path} can't be read, so Studio left it alone.`); }
  if (!isObj(v)) throw new Error(`${path} isn't a settings file, so Studio left it alone.`);
  return v;
}

// Writes the whole settings file: a dated copy of the old one first (once a day), then .tmp and rename.
export async function writeSettings(host, root, raw, now = host.now?.() ?? Date.now()) {
  const path = join(root, ".studio-settings.json");
  await copyAsideOnceADay(host, path, now);
  await writeSafely(host, path, JSON.stringify(raw, null, 2) + "\n");
}
