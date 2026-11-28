// Archive pictures for one film: load the list, find pictures on Wikimedia Commons, use one, add Jon's own.
// ctx = { host, store, film: { dir, title } }. Network work never runs inside store.update.
// One try per request: a refusal is never retried; the item is handed over with its links instead.
import { join } from "./paths.js";
import { commonsSearch, curlGet } from "./commons.js";
import { scriptItems, legacyItems, syncItems, addItem, slug, freeName, writeArchiveFiles } from "./archive.js";
import { searchWords, clipsForWords } from "./archiveclaude.js";

const MAX = 8;
const BIG_BYTES = 40_000_000;
const T_DOWNLOAD = 120_000;
const T_THUMB = 30_000;

const archiveOf = (s) => s.archive ?? { items: [] };
const itemOf = (state, id) => {
  const it = (state.archive?.items ?? []).find((i) => i.id === id);
  if (!it) throw new Error(`No archive item ${id}.`);
  return it;
};
const withItem = (store, id, fn) => store.update((s) => { s.archive = archiveOf(s); fn(itemOf(s, id), s); });
const writeFiles = (ctx) => writeArchiveFiles(ctx.host, ctx.store.dir, ctx.store.state.archive, ctx.film, { now: ctx.host.now?.() ?? Date.now() });
const baseName = (p) => String(p).split(/[\\/]/).pop();

async function legacyList(host, dir) {
  let names = [];
  try { names = (await host.fs.list(dir)).filter((f) => f.isFile && /_script\.md$/i.test(f.name)).map((f) => f.name).sort(); } catch { return []; }
  if (!names.length) return [];
  try { return legacyItems(await host.fs.read(join(dir, names[0]), "utf8")); } catch { return []; }
}

export async function loadItems(ctx) {
  const { host, store } = ctx;
  let items = scriptItems(store.state);
  if (!items.length) items = await legacyList(host, store.dir);
  await store.update((s) => {
    const a = syncItems(archiveOf(s), items);
    if (items.length) delete a.noList; else a.noList = true;
    s.archive = a;
  });
}

const approvedScript = (state) => (state.part1?.approvedAt ? state.part1.drafts?.at(-1)?.script ?? null : null);
const cleanWords = (w) => (Array.isArray(w) ? w : [w]).map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, 2);

export async function findPictures(ctx, id, results, { words } = {}) {
  const { host, store, film } = ctx;
  const it = itemOf(store.state, id);
  let searches = cleanWords(words ?? []);
  if (searches.length) {
    await withItem(store, id, (x) => { x.words = searches; });
  } else if (cleanWords(it.words ?? []).length) {
    searches = cleanWords(it.words);
  } else {
    const got = await searchWords(host, { item: it.item, film: film?.title ?? "", clips: clipsForWords(approvedScript(store.state)) });
    searches = cleanWords(got.words);
    await withItem(store, id, (x) => { x.words = searches; if (!x.where) x.where = got.where; });
  }

  const merged = [];
  const seen = new Set();
  let refused = false;
  for (const w of searches) {
    try {
      const r = await commonsSearch(host, w);
      for (const x of r.results) {
        if (merged.length >= MAX || seen.has(x.pageid)) continue;
        seen.add(x.pageid);
        merged.push({ ...x });
      }
    } catch (e) {
      if (!e?.refused) throw e;
      refused = true;
      break; // one try: no further request for this item
    }
  }

  // Thumbnails: not after a refusal (no more requests then); a failed one is ignored.
  const thumbDir = join(store.dir, "studio", "tmp", "archive_thumbs");
  await host.fs.mkdir(thumbDir);
  for (const r of merged) {
    const p = join(thumbDir, `${r.pageid}.jpg`);
    if (await host.fs.exists(p)) { r.thumbFile = p; continue; }
    if (refused || !r.thumb) continue;
    if (await download(host, r.thumb, p, T_THUMB)) r.thumbFile = p;
  }

  const was = !!store.state.archive.items.find((i) => i.id === id)?.refused;
  await withItem(store, id, (x) => { x.refused = refused; });
  if (refused || was) await writeFiles(ctx);
  await store.log(refused ? `Archive: ${id} refused by Wikimedia` : `Archive: ${id} searched (${merged.length} pictures)`);
  results?.set(id, merged);
  return { results: merged, refused, empty: !refused && merged.length === 0 };
}

// curl into <target>.part, renamed on success. Studio's own failed .part is moved to the recycle bin.
async function download(host, url, target, timeout) {
  const part = `${target}.part`;
  const r = await curlGet(host, url, { timeout, out: part });
  if (r.ok) {
    try { await host.fs.rename(part, target); return true; } catch { /* treated as a failure */ }
  }
  try { if (await host.fs.exists(part)) await host.fs.trash(part); } catch { /* best effort */ }
  return false;
}

const urlExt = (u) => {
  const m = /\.([a-z0-9]{2,5})$/i.exec(String(u ?? "").split(/[?#]/)[0]);
  const e = m ? `.${m[1].toLowerCase()}` : ".jpg";
  return e === ".jpeg" ? ".jpg" : e;
};

export function sourceOf(result) {
  const large = result.mime === "image/tiff" || Number(result.size) > BIG_BYTES;
  if (large && result.big) return { url: result.big, ext: ".jpg" };
  return { url: result.original, ext: urlExt(result.original) };
}

export async function usePicture(ctx, id, result) {
  const { host, store } = ctx;
  const it = itemOf(store.state, id);
  const { url, ext } = sourceOf(result);
  const dir = join(store.dir, "archive");
  await host.fs.mkdir(dir);
  const target = await freeName(host, dir, slug(it.item), ext);
  const ok = await download(host, url, target, T_DOWNLOAD);
  const file = ok ? target : null;
  await withItem(store, id, (x) => {
    const n = (x.picks ?? []).reduce((m, p) => Math.max(m, Number(p.n) || 0), 0) + 1;
    x.picks = [...(x.picks ?? []), {
      n, file, pageid: result.pageid, title: result.title, author: result.author, licence: result.licence, licenceUrl: result.licenceUrl,
      page: result.page, original: result.original, credit: result.credit, width: result.width, height: result.height, bySa: !!result.bySa,
    }];
    x.chosen = n;
    x.handedOver = !ok;
  });
  await writeFiles(ctx);
  await store.log(ok ? `Archive: ${id} saved ${baseName(target)}` : `Archive: ${id} handed over`);
  return ok ? { file } : { handedOver: true };
}

export async function addPicture(ctx, { item, words = [], where = "" }) {
  let id;
  await ctx.store.update((s) => {
    const r = addItem(archiveOf(s), { item, words: cleanWords(words), where });
    s.archive = r.archive;
    id = r.id;
  });
  await ctx.store.log(`Archive: ${id} added`);
  return id;
}
