// Animate with ComfyUI, set up from Probe: read the image-to-video workflow the user exported from ComfyUI
// (Workflow > Export (API)), work out which boxes take the picture, prompt, size, length and output,
// and save that map as comfy.i2v in .studio-settings.json. Nothing else in the file changes.
import { join } from "./paths.js";
import { readSettingsFile, writeSettings, echo } from "./computer.js";

export const MSG_UI_FORMAT = "This is ComfyUI's ordinary save, not the API export. In ComfyUI use Workflow → Export (API) and save that file instead.";

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const isLink = (v) => Array.isArray(v) && v.length === 2 && (typeof v[0] === "string" || typeof v[0] === "number");
const num = (v) => typeof v === "number" && Number.isFinite(v);
const VIDEO_SAVER = /video|webm|webp|gif|animat/i;
// String inputs that are never the prompt: names of files, models and settings.
const NOT_PROMPT = new Set(["filename_prefix", "image", "format", "codec", "type", "device", "weight_dtype", "sampler_name", "scheduler", "aspect_ratio"]);
const FILE_LIKE = /\.(safetensors|ckpt|pt|pth|bin|gguf|sft|onnx|png|jpe?g|webp|json|mp4)$/i;
export const MSG_WHICH_PROMPT = "Studio can't tell which box holds the prompt. Pick the one with your motion description:";

// The workflow's boxes as [id, node]; refuses ComfyUI's ordinary save and anything that isn't a workflow.
function boxesOf(wf) {
  if (isObj(wf) && Array.isArray(wf.nodes) && Array.isArray(wf.links)) throw new Error(MSG_UI_FORMAT);
  const all = isObj(wf) ? Object.entries(wf).filter(([, n]) => isObj(n) && typeof n.class_type === "string" && isObj(n.inputs)) : [];
  if (!all.length) throw new Error("This file isn't a ComfyUI workflow.");
  return all;
}

// The first mapped input holding a number, trying each name in turn.
const firstNum = (all, names) => {
  for (const k of names) for (const [id, n] of all) if (num(n.inputs[k])) return [id, k];
  return null;
};

// Shared by the animate and drawing set-ups. all: the workflow's boxes as [id, node]; pick: the user's chosen [id, input].
function findPrompt(all, pick) {
  // The prompt: a box holding typed text (a "text" or "prompt" input, or any input holding a sentence),
  // picked by where it leads: the one that reaches a "positive" input first, else the one that doesn't reach
  // a "negative" one. A template that hides its parts in a group box can wire it through several boxes.
  // pick (the user's choice from the choices) wins.
  const texts = [];
  for (const [id, n] of all) {
    for (const [k, v] of Object.entries(n.inputs)) {
      if (typeof v !== "string" || NOT_PROMPT.has(k) || FILE_LIKE.test(v.trim())) continue;
      if (k === "text" || k === "prompt" || (/\s/.test(v.trim()) && v.trim().length >= 8)) texts.push({ ref: [id, k], text: v });
    }
  }
  const side = (id) => {
    let level = [String(id)];
    const seen = new Set(level);
    for (let depth = 0; depth < 6 && level.length; depth++) {
      const names = [], next = [];
      for (const [cid, n] of all) {
        for (const [k, v] of Object.entries(n.inputs)) {
          if (!isLink(v) || !level.includes(String(v[0]))) continue;
          names.push(k);
          if (!seen.has(String(cid))) { seen.add(String(cid)); next.push(String(cid)); }
        }
      }
      if (names.includes("positive")) return "positive";
      if (names.includes("negative")) return "negative";
      level = next;
    }
    return null;
  };
  let prompt = null;
  const chosen = pick && texts.find((t) => t.ref[0] === String(pick[0]) && t.ref[1] === pick[1]);
  if (chosen) prompt = chosen.ref;
  else {
    const sides = texts.map((t) => ({ ...t, side: side(t.ref[0]) }));
    const pos = sides.filter((t) => t.side === "positive");
    const notNeg = sides.filter((t) => t.side !== "negative");
    if (pos.length === 1) prompt = pos[0].ref;
    else if (!pos.length && notNeg.length === 1) prompt = notNeg[0].ref;
    else {
      const choices = (pos.length ? pos : notNeg.length ? notNeg : sides).map(({ ref, text }) => ({ ref, text }));
      throw Object.assign(new Error(choices.length ? MSG_WHICH_PROMPT : "The workflow has no prompt box."), choices.length ? { choices } : {});
    }
  }
  return prompt;
}

// Pure: the API-format workflow → { nodes, lengthUnit? }. Throws a plain message when a needed box is missing or unclear.
export function mapI2v(wf, opts = {}) {
  const all = boxesOf(wf);
  const ins = (n) => n.inputs;

  // The picture: one Load Image box.
  const loaders = all.filter(([, n]) => /LoadImage/i.test(n.class_type) && typeof ins(n).image === "string");
  if (!loaders.length) throw new Error("The workflow has no Load Image box for the drawing. Use an image-to-video (i2v) template.");
  if (loaders.length > 1) throw new Error("The workflow has more than one Load Image box, so Studio can't tell which one takes the drawing.");

  const prompt = findPrompt(all, opts.prompt);

  // The output: the box that saves the video (a still-image saver only when nothing else saves).
  const savers = all.filter(([, n]) => typeof ins(n).filename_prefix === "string");
  const video = savers.filter(([, n]) => VIDEO_SAVER.test(n.class_type));
  const outs = video.length ? video : savers;
  if (!outs.length) throw new Error("The workflow has no box that saves the video.");
  if (outs.length > 1) throw new Error("The workflow saves in more than one place, so Studio can't tell which file is the clip.");

  const nodes = { image: [loaders[0][0], "image"], prompt, output: [outs[0][0], "filename_prefix"] };
  const first = (names) => firstNum(all, names);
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

// Pure: a text-to-image workflow → { nodes } for the drawings: prompt, the box that saves a still image,
// seed and size. A Load Image box means it is the wrong kind of template.
export function mapT2i(wf, opts = {}) {
  const all = boxesOf(wf);
  if (all.some(([, n]) => /LoadImage/i.test(n.class_type) && typeof n.inputs.image === "string")) {
    throw new Error("This workflow takes a picture in. Use a text-to-image template for drawings.");
  }
  const prompt = findPrompt(all, opts.prompt);
  const savers = all.filter(([, n]) => typeof n.inputs.filename_prefix === "string" && /image/i.test(n.class_type) && !VIDEO_SAVER.test(n.class_type));
  if (!savers.length) throw new Error("The workflow has no box that saves a picture.");
  if (savers.length > 1) throw new Error("The workflow saves in more than one place, so Studio can't tell which file is the drawing.");
  const nodes = { prompt, output: [savers[0][0], "filename_prefix"] };
  const seed = firstNum(all, ["noise_seed", "seed"]);
  if (seed) nodes.seed = seed;
  const sized = all.filter(([, n]) => num(n.inputs.width) && num(n.inputs.height));
  const box = sized.find(([, n]) => /Latent/i.test(n.class_type)) ?? sized[0];
  if (box) { nodes.width = [box[0], "width"]; nodes.height = [box[0], "height"]; }
  return { nodes };
}

const NAMES = { image: "picture", prompt: "prompt", output: "output", seed: "seed", width: "size", length: "length", fps: "frame rate" };

const described = (nodes) => `Set up. Found ${Object.entries(NAMES).filter(([k]) => nodes[k]).map(([k, label]) => `${label}: box ${nodes[k][0]}`).join(", ")}.`;

// Reads the export at path, maps it and saves the result as comfy[key]; returns a line saying what it found.
async function setupWorkflow(host, root, path, now, { key, usual, template, map, extra }) {
  let text;
  try { text = await host.fs.read(path, "utf8"); }
  catch { throw new Error(`There's no workflow at ${path} yet. In ComfyUI open the ${template} template, run it once, then use Workflow \u2192 Export (API) and save it there.`); }
  let wf;
  try { wf = JSON.parse(text); } catch { throw new Error(`${path} isn't a ComfyUI workflow.`); }
  const mapped = map(wf);
  const raw = await readSettingsFile(host, root);
  const comfy = isObj(raw.comfy) ? raw.comfy : {};
  const section = { ...(isObj(comfy[key]) ? comfy[key] : {}), nodes: mapped.nodes };
  extra?.(section, mapped);
  if (path.toLowerCase() !== join(root, "ComfyUI workflows", usual).toLowerCase()) section.workflow = path; else delete section.workflow;
  await writeSettings(host, root, { ...raw, comfy: { ...comfy, [key]: section } }, now);
  return described(mapped.nodes);
}

// Animate: the image-to-video export, saved as comfy.i2v.
export const setupAnimate = (host, root, path, { now, prompt } = {}) => setupWorkflow(host, root, path, now, {
  key: "i2v", usual: "animate_i2v.json", template: "image-to-video", map: (wf) => mapI2v(wf, { prompt }),
  extra: (i2v, { lengthUnit }) => { if (lengthUnit) i2v.lengthUnit = lengthUnit; else delete i2v.lengthUnit; },
});

// Drawings: the text-to-image export, saved as comfy.t2i.
export const setupDrawing = (host, root, path, { now, prompt } = {}) => setupWorkflow(host, root, path, now, {
  key: "t2i", usual: "drawing_t2i.json", template: "text-to-image", map: (wf) => mapT2i(wf, { prompt }),
});

// Exports the user may have saved: .json files in these folders that are API exports map accepts (image-to-video
// by default; pass mapT2i for drawings), newest first (at most five). ComfyUI Desktop saves Export (API) into Downloads.
export async function findExports(host, dirs, map = mapI2v) {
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
        try { map(JSON.parse(await host.fs.read(path, "utf8"))); }
        catch (e) { if (!e.choices) throw e; } // the prompt is picked by hand: still a matching export
        out.push({ path, at: st.mtimeMs ?? 0 });
      } catch { /* not a matching API export */ }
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
