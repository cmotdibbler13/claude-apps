import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeHost } from "./fake-host.mjs";
import { mapI2v, setupAnimate, findExports, MSG_UI_FORMAT, MSG_WHICH_PROMPT } from "../js/i2vmap.js";
import { loadSettings } from "../js/settings.js";
import { i2vReady } from "../js/tools/comfyui.js";

// An LTX image-to-video workflow as ComfyUI's Export (API) writes it.
const ltx = () => ({
  "6": { class_type: "CLIPTextEncode", inputs: { text: "a calm sea", clip: ["38", 0] } },
  "7": { class_type: "CLIPTextEncode", inputs: { text: "blurry, low quality", clip: ["38", 0] } },
  "38": { class_type: "CLIPLoader", inputs: { clip_name: "t5xxl.safetensors", type: "ltxv" } },
  "44": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: "ltx-video.safetensors" } },
  "69": { class_type: "LTXVConditioning", inputs: { positive: ["6", 0], negative: ["7", 0], frame_rate: 24 } },
  "77": { class_type: "LTXVImgToVideo", inputs: { positive: ["69", 0], negative: ["69", 1], vae: ["44", 2], image: ["78", 0], width: 768, height: 512, length: 97, batch_size: 1 } },
  "78": { class_type: "LoadImage", inputs: { image: "example.png" } },
  "72": { class_type: "SamplerCustom", inputs: { noise_seed: 42, cfg: 3, model: ["44", 0], positive: ["77", 0], negative: ["77", 1] } },
  "8": { class_type: "VAEDecode", inputs: { samples: ["72", 0], vae: ["44", 2] } },
  "41": { class_type: "SaveAnimatedWEBP", inputs: { filename_prefix: "ComfyUI", fps: 24, images: ["8", 0] } },
});

test("mapI2v: an LTX image-to-video export maps picture, prompt, output, seed, size, length and fps", () => {
  const r = mapI2v(ltx());
  assert.deepEqual(r.nodes, {
    image: ["78", "image"], prompt: ["6", "text"], output: ["41", "filename_prefix"], seed: ["72", "noise_seed"],
    width: ["77", "width"], height: ["77", "height"], length: ["77", "length"], fps: ["69", "frame_rate"],
  });
  assert.equal(r.lengthUnit, "frames");
});

test("mapI2v: a video saver wins over a stray still-image saver; a lone prompt needs no positive link", () => {
  const wf = {
    "1": { class_type: "LoadImage", inputs: { image: "x.png" } },
    "2": { class_type: "CLIPTextEncode", inputs: { text: "go", clip: ["9", 0] } },
    "3": { class_type: "SaveImage", inputs: { filename_prefix: "still", images: ["1", 0] } },
    "4": { class_type: "SaveVideo", inputs: { filename_prefix: "video/ComfyUI", video: ["5", 0] } },
    "5": { class_type: "CreateVideo", inputs: { fps: 16, images: ["1", 0] } },
  };
  const r = mapI2v(wf);
  assert.deepEqual(r.nodes, { image: ["1", "image"], prompt: ["2", "text"], output: ["4", "filename_prefix"], fps: ["5", "fps"] });
  assert.equal(r.lengthUnit, undefined);
});

test("mapI2v: the ordinary save (not Export (API)) gets a plain message", () => {
  assert.throws(() => mapI2v({ nodes: [], links: [], version: 0.4 }), { message: MSG_UI_FORMAT });
});

test("mapI2v: says what it couldn't find", () => {
  const noImage = ltx(); delete noImage["78"];
  assert.throws(() => mapI2v(noImage), /no Load Image box/);
  const twoPos = ltx(); twoPos["9"] = { class_type: "CLIPTextEncode", inputs: { text: "b" } }; twoPos["70"] = { class_type: "X", inputs: { positive: ["9", 0] } };
  assert.throws(() => mapI2v(twoPos), (e) => e.message === MSG_WHICH_PROMPT && e.choices.map((c) => c.ref[0]).sort().join() === "6,9");
  assert.equal(mapI2v(twoPos, { prompt: ["9", "text"] }).nodes.prompt.join(), "9,text");
  const noSave = ltx(); delete noSave["41"];
  assert.throws(() => mapI2v(noSave), /no box that saves the video/);
  const twoImages = ltx(); twoImages["79"] = { class_type: "LoadImage", inputs: { image: "b.png" } };
  assert.throws(() => mapI2v(twoImages), /more than one Load Image/);
});

const R = "S:\\Youtube video ideas";
const WF = R + "\\ComfyUI workflows\\animate_i2v.json";

test("setupAnimate: reads the export, saves only comfy.i2v, keeps everything else, and the row turns ready", async () => {
  const host = new FakeHost();
  const before = { mixMusicDb: -24, comfy: { url: "http://x:8188", i2v: { seconds: 4 } }, computers: { DESK: { role: "desktop" } } };
  await host.fs.mkdir(R + "\\ComfyUI workflows");
  await host.fs.write(R + "\\.studio-settings.json", JSON.stringify(before));
  await host.fs.write(WF, JSON.stringify(ltx()));
  const s0 = await loadSettings(host, R);
  assert.equal((await i2vReady(host, s0.comfy)).ok, false);
  const text = await setupAnimate(host, R, WF);
  assert.match(text, /picture: box 78/);
  const raw = JSON.parse(await host.fs.read(R + "\\.studio-settings.json", "utf8"));
  assert.equal(raw.mixMusicDb, -24);
  assert.equal(raw.comfy.url, "http://x:8188");
  assert.deepEqual(raw.computers, before.computers);
  assert.equal(raw.comfy.i2v.seconds, 4);
  assert.equal(raw.comfy.i2v.lengthUnit, "frames");
  assert.deepEqual(raw.comfy.i2v.nodes.image, ["78", "image"]);
  assert.equal(raw.comfy.i2v.workflow, undefined, "the default place isn't written down");
  const s1 = await loadSettings(host, R);
  assert.equal((await i2vReady(host, s1.comfy)).ok, true);
});

test("setupAnimate: a file somewhere else is remembered; a missing file says how to export it", async () => {
  const host = new FakeHost();
  await host.fs.mkdir("D:\\exports");
  await host.fs.mkdir(R);
  await host.fs.write("D:\\exports\\ltx i2v.json", JSON.stringify(ltx()));
  await setupAnimate(host, R, "D:\\exports\\ltx i2v.json");
  const raw = JSON.parse(await host.fs.read(R + "\\.studio-settings.json", "utf8"));
  assert.equal(raw.comfy.i2v.workflow, "D:\\exports\\ltx i2v.json");
  await assert.rejects(setupAnimate(host, R, WF), /Export \(API\)/);
});

test("setupAnimate: an unreadable export leaves the settings file alone", async () => {
  const host = new FakeHost();
  await host.fs.mkdir(R + "\\ComfyUI workflows");
  await host.fs.write(R + "\\.studio-settings.json", "{}");
  await host.fs.write(WF, "not json");
  await assert.rejects(setupAnimate(host, R, WF), /isn't a ComfyUI workflow/);
  assert.equal(await host.fs.read(R + "\\.studio-settings.json", "utf8"), "{}");
});

test("findExports: only image-to-video API exports, newest first, from each folder that exists", async () => {
  const host = new FakeHost();
  const D = "C:\\Users\\pat\\Downloads";
  await host.fs.mkdir(D);
  await host.fs.write(D + "\\old i2v.json", JSON.stringify(ltx()));
  host.t += 1000;
  await host.fs.write(D + "\\new i2v.json", JSON.stringify(ltx()));
  await host.fs.write(D + "\\ui save.json", JSON.stringify({ nodes: [], links: [] }));
  await host.fs.write(D + "\\t2v.json", JSON.stringify({ "1": { class_type: "CLIPTextEncode", inputs: { text: "x" } } }));
  await host.fs.write(D + "\\notes.txt", "x");
  const st = host.fs.stat;
  host.fs.stat = async (p) => ({ ...(await st(p)), mtimeMs: /new/.test(p) ? 2 : 1 });
  assert.deepEqual(await findExports(host, [D, "Z:\\missing"]), [D + "\\new i2v.json", D + "\\old i2v.json"]);
});

test("mapI2v: a prompt typed into a \"prompt\" box (no text encoder takes typed text) is used; subgraph ids are kept", () => {
  const wf = {
    "10": { class_type: "LoadImage", inputs: { image: "a.png" } },
    "45:3": { class_type: "LTXVPromptEnhancer", inputs: { prompt: "rotate it", enhance: false } },
    "45:4": { class_type: "CLIPTextEncode", inputs: { text: ["45:3", 0], clip: ["45:1", 0] } },
    "45:9": { class_type: "Guider", inputs: { positive: ["45:4", 0] } },
    "20": { class_type: "SaveVideo", inputs: { filename_prefix: "video/ComfyUI", video: ["45:9", 0] } },
  };
  assert.deepEqual(mapI2v(wf).nodes, { image: ["10", "image"], prompt: ["45:3", "prompt"], output: ["20", "filename_prefix"] });
});

// LTX-2.5's template keeps its parts in a group box: Export (API) flattens it, and the typed prompt sits in
// a text primitive ("value") wired through a prompt enhancer and an encoder before it reaches "positive".
const grouped = () => ({
  "75": { class_type: "LoadImage", inputs: { image: "HF-02_t1.png" } },
  "92": { class_type: "ResolutionSelector", inputs: { aspect_ratio: "16:9 (Widescreen)", megapixels: 2.1, multiple: 32 } },
  "90:11": { class_type: "PrimitiveStringMultiline", inputs: { value: "Use the provided start image as the first frame. rotate the image about its centre" } },
  "90:12": { class_type: "TextGenerateLTX2Prompt", inputs: { prompt: ["90:11", 0], enhance: false, model: ["90:5", 0] } },
  "90:5": { class_type: "CLIPLoader", inputs: { clip_name: "gemma4-12b-with-proj-ltx-2.5-comfy-int8-convrot.safetensors", type: "ltxv" } },
  "90:13": { class_type: "CLIPTextEncode", inputs: { text: ["90:12", 0], clip: ["90:5", 0] } },
  "90:14": { class_type: "CLIPTextEncode", inputs: { text: "pc game, console game, video game, cartoon, childish, ugly", clip: ["90:5", 0] } },
  "90:20": { class_type: "LTXVConditioning", inputs: { positive: ["90:13", 0], negative: ["90:14", 0], frame_rate: 24 } },
  "90:21": { class_type: "EmptyLTXVLatentVideo", inputs: { width: ["92", 0], height: ["92", 1], length: 193, batch_size: 1 } },
  "90:22": { class_type: "RandomNoise", inputs: { noise_seed: 594589108 } },
  "90:30": { class_type: "CFGGuider", inputs: { positive: ["90:20", 0], negative: ["90:20", 1], cfg: 1 } },
  "88": { class_type: "SaveVideo", inputs: { filename_prefix: "video/LTX_2.5", format: "auto", codec: "auto", video: ["90:40", 0] } },
});

test("mapI2v: a template in a group box: the prompt is found through the boxes it passes on its way to positive", () => {
  const r = mapI2v(grouped());
  assert.deepEqual(r.nodes.prompt, ["90:11", "value"]);
  assert.deepEqual(r.nodes.image, ["75", "image"]);
  assert.deepEqual(r.nodes.output, ["88", "filename_prefix"]);
  assert.deepEqual(r.nodes.seed, ["90:22", "noise_seed"]);
  assert.equal(r.nodes.length, undefined, "with size left to the template, its length (the user's 8 seconds) is left too");
  assert.deepEqual(r.nodes.fps, ["90:20", "frame_rate"]);
  assert.equal(r.nodes.width, undefined, "width and height come from the Resolution Selector, so they're left as set there");
});

test("setupAnimate: the user's pick of prompt box is saved", async () => {
  const host = new FakeHost();
  await host.fs.mkdir(R + "\\ComfyUI workflows");
  const wf = grouped(); wf["90:11"].inputs.value = ["90:97", 0]; wf["90:99"] = { class_type: "Note", inputs: { text: "rotate it slowly" } }; wf["90:98"] = { class_type: "Note", inputs: { text: "another note here" } };
  await host.fs.write(WF, JSON.stringify(wf));
  await assert.rejects(setupAnimate(host, R, WF), (e) => !!e.choices);
  await setupAnimate(host, R, WF, { prompt: ["90:99", "text"] });
  const raw = JSON.parse(await host.fs.read(R + "\\.studio-settings.json", "utf8"));
  assert.deepEqual(raw.comfy.i2v.nodes.prompt, ["90:99", "text"]);
});

// ---- drawings (text-to-image) ----
import { readFileSync } from "node:fs";
import { mapT2i, setupDrawing } from "../js/i2vmap.js";
import { t2iReady } from "../js/tools/comfyui.js";
const t2i = () => JSON.parse(readFileSync(new URL("./fixtures/comfy_t2i_api.json", import.meta.url), "utf8"));
const T2I = R + "\\ComfyUI workflows\\drawing_t2i.json";

test("mapT2i finds prompt, output and seed in a Flux-style export", () => {
  assert.deepEqual(mapT2i(t2i()).nodes, {
    prompt: ["6", "text"], output: ["9", "filename_prefix"], seed: ["31", "seed"], width: ["27", "width"], height: ["27", "height"],
  });
});

test("mapT2i refuses a workflow with Load Image", () => {
  assert.throws(() => mapT2i(ltx()), { message: "This workflow takes a picture in. Use a text-to-image template for drawings." });
});

test("mapT2i: a video saver isn't a drawing saver; the prompt box can be picked by hand like Animate", () => {
  const noPic = t2i(); noPic["9"] = { class_type: "SaveVideo", inputs: { filename_prefix: "v", video: ["8", 0] } };
  assert.throws(() => mapT2i(noPic), /no box that saves a picture/);
  assert.throws(() => mapT2i({ nodes: [], links: [] }), { message: MSG_UI_FORMAT });
  const two = t2i(); two["40"] = { class_type: "CLIPTextEncode", inputs: { text: "another note here", clip: ["11", 0] } }; two["41"] = { class_type: "X", inputs: { positive: ["40", 0] } };
  assert.throws(() => mapT2i(two), (e) => e.message === MSG_WHICH_PROMPT && e.choices.length === 2);
  assert.equal(mapT2i(two, { prompt: ["40", "text"] }).nodes.prompt.join(), "40,text");
});

test("setupDrawing saves only comfy.t2i, and the drawing row turns ready", async () => {
  const host = new FakeHost();
  await host.fs.mkdir(R + "\\ComfyUI workflows");
  await host.fs.write(R + "\\.studio-settings.json", JSON.stringify({ comfy: { i2v: { seconds: 4 } }, mixMusicDb: -24 }));
  await host.fs.write(T2I, JSON.stringify(t2i()));
  assert.equal((await t2iReady(host, (await loadSettings(host, R)).comfy)).ok, false);
  assert.match(await setupDrawing(host, R, T2I), /prompt: box 6, output: box 9/);
  const raw = JSON.parse(await host.fs.read(R + "\\.studio-settings.json", "utf8"));
  assert.deepEqual(raw.comfy.i2v, { seconds: 4 });
  assert.equal(raw.mixMusicDb, -24);
  assert.equal(raw.comfy.t2i.workflow, undefined);
  assert.equal((await t2iReady(host, (await loadSettings(host, R)).comfy)).ok, true);
  await assert.rejects(setupDrawing(host, R, R + "\\nope.json"), /text-to-image template/);
});

test("findExports with mapT2i offers only text-to-image exports", async () => {
  const host = new FakeHost();
  const D = "C:\\Users\\pat\\Downloads";
  await host.fs.mkdir(D);
  await host.fs.write(D + "\\flux.json", JSON.stringify(t2i()));
  await host.fs.write(D + "\\ltx i2v.json", JSON.stringify(ltx()));
  assert.deepEqual(await findExports(host, [D], mapT2i), [D + "\\flux.json"]);
  assert.deepEqual(await findExports(host, [D]), [D + "\\ltx i2v.json"]);
});

test("mapT2i: the size comes from the latent box, not another box with width and height", () => {
  const wf = t2i();
  const first = { "1": { class_type: "ImageScale", inputs: { width: 512, height: 512, image: ["8", 0] } } };
  assert.deepEqual(mapT2i({ ...first, ...wf }).nodes.width, ["27", "width"]);
  const noLatent = { ...wf }; noLatent["27"] = { class_type: "SizePicker", inputs: { width: 1024, height: 1024 } };
  assert.deepEqual(mapT2i(noLatent).nodes.width, ["27", "width"], "falls back to the first sized box");
});
