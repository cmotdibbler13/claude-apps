// Per-project tool settings from <root>\.studio-settings.json merged over defaults.
import { join } from "./paths.js";
import { applyComputer, expandEnv } from "./computer.js";

// %USERPROFILE% and %LOCALAPPDATA% in these defaults are filled from this computer when settings load.
export const DEFAULT_SETTINGS = {
  autocueRecordings: "%USERPROFILE%\\desktop autocue\\Recordings", autocueDir: "%USERPROFILE%\\desktop autocue",
  // The name in the end card's "A film by …" credit; null leaves the credit line out.
  creditName: null,
  // The project folder's network spelling (e.g. "\\\\server\\share\\Youtube video ideas"), used when no drive letter has it.
  networkRoot: null,
  autocuePython: "python", stemRemixerDir: null, endCardS: 12, titleHoldS: 6, mixMusicDb: -26, mixSfxDb: -18,
  videoModel: "kling3_0", imageModel: "gpt_image_2", blenderPath: "blender", ffmpegPath: "ffmpeg",
  comfy: {
    url: "http://127.0.0.1:8188",
    outputDir: "%LOCALAPPDATA%\\Comfy-Desktop\\ComfyUI-Shared\\output",
    workflow: null,
    nodes: {
      prompt: ["364", "text"], width: ["372", "value"], height: ["360", "value"], length: ["362", "value"],
      fps: ["361", "value"], seed: ["339", "noise_seed"], output: ["9999", "filename_prefix"],
    },
    // Image-to-video (animate a drawing): its own workflow and node map. seconds/fps/lengthUnit fall back to the above.
    i2v: { workflow: null, nodes: {} },
    // Text-to-image (line drawings): its own workflow and node map. width/height fall back to the above.
    t2i: { workflow: null, nodes: {} },
    lengthUnit: "seconds", width: 1920, height: 1088, seconds: 5, fps: 24, expectedSeconds: 240,
  },
  // Started when Studio opens (each can be turned off).
  autostart: { comfy: true, stableAudio: true },
  stableAudio: {
    url: "http://127.0.0.1:7860", pterm: "C:\\pinokio\\bin\\npm\\pterm.cmd",
    app: "C:\\pinokio\\api\\stable-audio-3-small.pinokio.git", steps: 8, cfg: 1.0,
    // Pinokio itself: opened first when it isn't running (Stable Audio starts through it).
    pinokioExe: "%LOCALAPPDATA%\\Programs\\Pinokio\\Pinokio.exe", pinokioUrl: "http://127.0.0.1:42000",
  },
  // Photos of the presenter (paths) used to make the presenter portrait.
  presenter: { photos: [] },
  // Finished scripts the Part 1 writer reads for voice and structure; pronunciations null = <root>\pronunciations.md.
  referenceScripts: [
    "S:\\Youtube video ideas\\Shipping Forecast\\shipping_forecast_script.md",
    "S:\\Youtube video ideas\\London Sewers\\london_sewers_script.md",
  ],
  pronunciationsFile: null,
};

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

function withDefaults(root, v = {}) {
  const d = structuredClone(DEFAULT_SETTINGS);
  const c = isObj(v.comfy) ? v.comfy : {};
  const comfy = { ...d.comfy, ...c, nodes: { ...d.comfy.nodes, ...(isObj(c.nodes) ? c.nodes : {}) } };
  if (!comfy.workflow) comfy.workflow = join(root, "ComfyUI workflows", "broll_ltx.json");
  const ci = isObj(c.i2v) ? c.i2v : {};
  comfy.i2v = { ...d.comfy.i2v, ...ci, nodes: { ...d.comfy.i2v.nodes, ...(isObj(ci.nodes) ? ci.nodes : {}) } };
  if (!comfy.i2v.workflow) comfy.i2v.workflow = join(root, "ComfyUI workflows", "animate_i2v.json");
  const ct = isObj(c.t2i) ? c.t2i : {};
  comfy.t2i = { ...d.comfy.t2i, ...ct, nodes: { ...d.comfy.t2i.nodes, ...(isObj(ct.nodes) ? ct.nodes : {}) } };
  if (!comfy.t2i.workflow) comfy.t2i.workflow = join(root, "ComfyUI workflows", "drawing_t2i.json");
  const stableAudio = { ...d.stableAudio, ...(isObj(v.stableAudio) ? v.stableAudio : {}) };
  const presenter = { ...d.presenter, ...(isObj(v.presenter) ? v.presenter : {}) };
  if (!Array.isArray(presenter.photos)) presenter.photos = [];
  // "autostart": false (or true) switches both; an object sets each.
  const autostart = typeof v.autostart === "boolean" ? { comfy: v.autostart, stableAudio: v.autostart }
    : { ...d.autostart, ...(isObj(v.autostart) ? v.autostart : {}) };
  // referenceScripts: a single path becomes a list; anything else that isn't a list falls back to the default.
  const referenceScripts = Array.isArray(v.referenceScripts) ? v.referenceScripts
    : typeof v.referenceScripts === "string" ? [v.referenceScripts] : d.referenceScripts;
  const out = { ...d, ...v, comfy, stableAudio, presenter, autostart, referenceScripts };
  if (!out.pronunciationsFile) out.pronunciationsFile = join(root, "pronunciations.md");
  return out;
}

export async function loadSettings(host, root, { computer } = {}) {
  let v = {};
  try {
    const parsed = JSON.parse(await host.fs.read(join(root, ".studio-settings.json"), "utf8"));
    if (isObj(parsed)) v = parsed;
  } catch { /* missing or unreadable: defaults */ }
  const out = applyComputer(withDefaults(root, v), isObj(v.computers) ? v.computers[computer] : null, computer ?? null);
  out.autocueDir = await expandEnv(host, out.autocueDir);
  out.autocueRecordings = await expandEnv(host, out.autocueRecordings);
  out.comfy.outputDir = await expandEnv(host, out.comfy.outputDir);
  out.stableAudio.pinokioExe = await expandEnv(host, out.stableAudio.pinokioExe);
  return out;
}
