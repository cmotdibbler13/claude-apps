// Animate with ComfyUI, set up from Probe: read the image-to-video workflow Jon exported from ComfyUI
// (Workflow > Export (API)), work out which boxes take the picture, prompt, size, length and output,
// and save that map as comfy.i2v in .studio-settings.json. Nothing else in the file changes.
import { join } from "./paths.js";
import { readSettingsFile, writeSettings, echo } from "./computer.js";

export const MSG_UI_FORMAT = "This is ComfyUI's ordinary save, not the API export. In ComfyUI use Workflow → Export (API) and save that file instead.";

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const isLink = (v) => Array.isArray(v) && v.length === 2 && (typeof v[0] === "string" || typeof v[0] === "number");
const num = (v) => typeof v === "number" && Number.isFinite(v);
const VIDEO_SAVER = /video|webm|webp|gif|animat/i;

// Pure: the API-format workflow → { nodes, lengthUnit? }. Throws a plain message when a needed box is missing or unclear.
export function mapI2v(wf) {
  if (isObj(wf) && Array.isArray(wf.nodes) && Array.isArray(wf.links)) throw new Error(MSG_UI_FORMAT);
  const all = isObj(wf) ? Object.entries(wf).filter(([, n]) => isObj(n) && typeof n.class_type === "string" && isObj(n.inputs)) : [];
  if (!all.length) throw new Error("This file isn't a ComfyUI workflow.");
  const ins = (n) => n.inputs;

  // The picture: one Load Image box.
  const loaders = all.filter(([, n]) => /LoadImage/i.test(n.class_type) && typeof ins(n).image === "string");
  if (!loaders.length) throw new Error("The workflow has no Load Image box for the drawing. Use an image-to-video (i2v) template.");
  if (loaders.length > 1) throw new Error("The workflow has more than one Load Image box, so Studio can't tell which one takes the drawing.");

  // The prompt: the text box wired into a "positive" input (or the only text box there is).
  // Most templates type the prompt into a text encoder's "text"; some (an LTX prompt enhancer) take it as "prompt".
  let key = "text";
  let texts = all.filter(([, n]) => typeof ins(n).text === "string");
  if (!texts.length) { key = "prompt"; texts = all.filter(([, n]) => typeof ins(n).prompt === "string"); }
  const feeds = (id, name) => all.some(([, n]) => isLink(ins(n)[name]) && String(ins(n)[name][0]) === String(id));
  let prompts = texts.filter(([id]) => feeds(id, "positive"));
  if (!prompts.length) prompts = texts.filter(([id]) => !feeds(id, "negative"));
  if (!prompts.length) throw new Error("The workflow has no prompt box.");
  if (prompts.length > 1) throw new Error("Studio can't tell which prompt box describes the motion: the workflow has more than one.");

  // The output: the box that saves the video (a still-image saver only when nothing else saves).
  const savers = all.filter(([, n]) => typeof ins(n).filename_prefix === "string");
  const video = savers.filter(([, n]) => VIDEO_SAVER.test(n.class_type));
  const outs = video.length ? video : savers;
  if (!outs.length) throw new Error("The workflow has no box that saves the video.");
  if (outs.length > 1) throw new Error("The workflow saves in more than one place, so Studio can't tell which file is the clip.");

  const nodes = { image: [loaders[0][0], "image"], prompt: [prompts[0][0], key], output: [outs[0][0], "filename_prefix"] };
  const first = (names) => {
    for (const k of names) for (const [id, n] of all) if (num(ins(n)[k])) return [id, k];
    return null;
  };
  const seed = first(["noise_seed", "seed"]);
  if (seed) nodes.seed = seed;
  // Size and length: the box that has width and height (with length when it has one).
  const sized = all.filter(([, n]) => num(ins(n).width) && num(ins(n).height));
  const box = sized.find(([, n]) => num(ins(n).length)) ?? sized[0];
  let lengthUnit;
  if (box) {
    nodes.width = [box[0], "width"];
    nodes.height = [box[0], "height"];
    const len = num(ins(box[1]).length) ? [box[0], "length"] : first(["length"]);
    if (len) { nodes.length = len; lengthUnit = "frames"; } // video models count length in frames
  }
  const fps = first(["frame_rate", "fps"]);
  if (fps) nodes.fps = fps;
  return lengthUnit ? { nodes, lengthUnit } : { nodes };
}

const NAMES = { image: "picture", prompt: "prompt", output: "output", seed: "seed", width: "size", length: "length", fps: "frame rate" };

// Reads the export at path, maps it and saves comfy.i2v; returns a line saying what it found.
export async function setupAnimate(host, root, path, { now } = {}) {
  let text;
  try { text = await host.fs.read(path, "utf8"); }
  catch { throw new Error(`There's no workflow at ${path} yet. In ComfyUI open the image-to-video template, run it once, then use Workflow → Export (API) and save it there.`); }
  let wf;
  try { wf = JSON.parse(text); } catch { throw new Error(`${path} isn't a ComfyUI workflow.`); }
  const { nodes, lengthUnit } = mapI2v(wf);
  const raw = await readSettingsFile(host, root);
  const comfy = isObj(raw.comfy) ? raw.comfy : {};
  const old = isObj(comfy.i2v) ? comfy.i2v : {};
  const i2v = { ...old, nodes };
  if (lengthUnit) i2v.lengthUnit = lengthUnit; else delete i2v.lengthUnit;
  const usual = join(root, "ComfyUI workflows", "animate_i2v.json");
  if (path.toLowerCase() !== usual.toLowerCase()) i2v.workflow = path; else delete i2v.workflow;
  await writeSettings(host, root, { ...raw, comfy: { ...comfy, i2v } }, now);
  const found = Object.entries(NAMES).filter(([k]) => nodes[k]).map(([k, label]) => `${label}: box ${nodes[k][0]}`);
  return `Set up. Found ${found.join(", ")}.`;
}

// Image-to-video exports Jon may have saved: .json files in these folders that are API exports with a
// Load Image box, newest first (at most five). ComfyUI Desktop saves Export (API) into Downloads.
export async function findExports(host, dirs) {
  const out = [];
  for (const dir of dirs) {
    let names = [];
    try { names = (await host.fs.list(dir)).filter((e) => e.isFile !== false && /\.json$/i.test(e.name)).map((e) => e.name); }
    catch { continue; }
    for (const name of names) {
      const path = join(dir, name);
      try {
        const st = await host.fs.stat(path);
        if (st.size > 2_000_000) continue;
        mapI2v(JSON.parse(await host.fs.read(path, "utf8")));
        out.push({ path, at: st.mtimeMs ?? 0 });
      } catch { /* not an image-to-video API export */ }
    }
  }
  return out.sort((a, b) => b.at - a.at).slice(0, 5).map((x) => x.path);
}

// Where to look: this computer's Downloads folder and the project's ComfyUI workflows folder.
export async function exportFolders(host, root) {
  const dirs = [join(root, "ComfyUI workflows")];
  try { dirs.unshift(join(await echo(host, "USERPROFILE"), "Downloads")); } catch { /* no profile: the project folder only */ }
  return dirs;
}
