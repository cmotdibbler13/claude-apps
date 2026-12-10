// Review, Archive pictures: one row per archive item (the approved script's list plus the user's own), with Find pictures,
// the Wikimedia results and their rights badges, Use this, Change, and Add a picture. Pure model; render has no side
// effects: the actions do the work and re-render.
import { h, btn } from "./dom.js";
import { foldable } from "./fold.js";
import { join } from "../paths.js";

export const EMPTY = "Nothing on Wikimedia: try other words, or the Links tab";
export const REFUSED = "Wikimedia refused this; it's in the Links tab";
export const HANDED_OVER = "Handed over: download it yourself";
export const NO_LIST = "No archive list found in the script";
export const GONE = "no longer in the script";
export const WORKING = "Working…";
export const KEEP = "Keep this one";
const LICENCE_BADGE = { pd: "Public domain", by: "CC BY", bysa: "CC BY-SA: not on the newspaper" };
const SMALL = "Small: use as a card";

// The user's words box: the two searches joined by " / "; split back on "/".
export const splitWords = (text) => String(text ?? "").split("/").map((w) => w.trim()).filter(Boolean);

function badges(r) {
  return [LICENCE_BADGE[r.kind], r.small ? SMALL : null, r.check || null].filter(Boolean);
}

// archive: state.archive. results: this session's Map id -> Result[] (set once an item has been searched).
// busy: Set of item ids working. errors: Map id -> message ("load" and "add" for the section itself).
// ui: { thumbUrls: Map file -> blob URL, changing: Set id, words: Map id -> text, adding: { item, words, where },
//   saving: an Add a picture is being saved, thumbDir: <film>\studio\tmp\archive_thumbs,
//   missing: Set of thumbnail paths found not to exist (tmp cleared) }.
// A chosen pick previews from its small thumbnail; only when that is missing from the saved original.
export function archiveModel({ archive, results = new Map(), busy = new Set(), errors = new Map(), ui = {} } = {}) {
  const urls = ui.thumbUrls ?? new Map();
  const changing = ui.changing ?? new Set();
  const typed = ui.words ?? new Map();
  const missing = ui.missing ?? new Set();
  const files = new Set();
  const pickThumb = (pick) => {
    const t = ui.thumbDir && pick.pageid != null ? join(ui.thumbDir, `${pick.pageid}.jpg`) : null;
    return t && !missing.has(t) ? t : pick.file ?? null;
  };
  const thumbOf = (file) => {
    if (!file) return null;
    if (!urls.has(file)) files.add(file);
    return urls.get(file) ?? null;
  };
  const rows = (archive?.items ?? []).map((it) => {
    const found = results.get(it.id);
    const pick = (it.picks ?? []).find((p) => p.n === it.chosen) ?? null;
    const chosen = pick ? { title: pick.title ?? "", licence: pick.licence ?? "", credit: pick.credit ?? "", file: pick.file ?? null, thumbFile: pickThumb(pick), thumb: thumbOf(pickThumb(pick)) } : null;
    // Refused: said while the item has no saved chosen picture, or the user is changing it.
    const refusedNow = it.refused && (!pick?.file || changing.has(it.id));
    const message = refusedNow ? REFUSED : found && found.length === 0 ? EMPTY : null;
    return {
      id: it.id,
      item: it.item ?? "",
      where: it.where ?? "",
      gone: it.gone ? GONE : null,
      busy: busy.has(it.id),
      error: errors.get(it.id) ?? null,
      chosen,
      handedOver: pick && it.handedOver ? HANDED_OVER : null,
      showFind: !chosen || changing.has(it.id),
      changing: !!chosen && changing.has(it.id),
      searched: !!found || !!it.refused,
      message,
      words: typed.get(it.id) ?? (it.words ?? []).join(" / "),
      results: (found ?? []).map((r) => ({
        pageid: r.pageid,
        title: r.title ?? "",
        size: `${r.width}×${r.height}`,
        licence: r.licence ?? "",
        author: r.author ?? "",
        badges: badges(r),
        thumbFile: r.thumbFile ?? null,
        thumb: thumbOf(r.thumbFile),
      })),
    };
  });
  const adding = ui.adding ?? {};
  return {
    rows,
    noList: archive?.noList ? NO_LIST : null,
    loadError: errors.get("load") ?? null,
    addError: errors.get("add") ?? null,
    adding: { item: adding.item ?? "", words: adding.words ?? "", where: adding.where ?? "" },
    saving: !!ui.saving,
    files: [...files], // thumbnails and picked files that have no preview URL yet
  };
}

// ---- DOM ----

function textInput(id, value, label, onInput, placeholder) {
  const el = h("input", { type: "text", id, "aria-label": label, placeholder });
  el.value = value ?? "";
  el.addEventListener("input", () => onInput?.(el.value));
  return el;
}

function thumbEl(url, file, label, actions) {
  if (!url) return h("div", { class: "athumb none", "aria-label": label });
  const img = h("img", { alt: label });
  img.src = url;
  return h("button", { type: "button", class: "athumb", title: "Open the picture", onclick: () => actions.openThumb(file) }, img);
}

function resultEl(row, r, actions) {
  return h("li", { class: "ares" },
    thumbEl(r.thumb, r.thumbFile, r.title, actions),
    h("div", { class: "atitle", text: r.title }),
    h("div", { class: "ameta", text: [r.size, r.licence, r.author].filter(Boolean).join(" · ") }),
    r.badges.length ? h("div", { class: "abadges" }, r.badges.map((b) => h("span", { class: "abadge", text: b }))) : null,
    btn("Use this", () => actions.use(row.id, r.pageid), { disabled: row.busy }));
}

function findEl(row, actions) {
  if (!row.searched) return h("div", { class: "row" }, btn("Find pictures", () => actions.find(row.id), { disabled: row.busy }));
  const box = textInput(`arch-words-${row.id}`, row.words, `Search words for ${row.item}`, (v) => actions.editWords(row.id, v));
  return h("div", { class: "afind" },
    row.results.length ? h("ul", { class: "agrid" }, row.results.map((r) => resultEl(row, r, actions))) : null,
    h("div", { class: "row awords" }, box, btn("Search again", () => actions.find(row.id, splitWords(box.value)), { ghost: true, disabled: row.busy })));
}

function rowEl(row, actions) {
  const c = row.chosen;
  return h("li", { class: `arow${c ? " ok" : ""}` },
    h("div", { class: "ahead" },
      h("b", { class: "aitem", text: row.item }),
      row.where ? h("span", { class: "awhere", text: row.where }) : null,
      row.gone ? h("span", { class: "agone", text: row.gone }) : null),
    c ? h("div", { class: "achosen" },
      thumbEl(c.thumb, c.file ?? c.thumbFile, c.title, actions),
      h("div", { class: "abody" },
        h("div", { class: "atitle", text: c.title }),
        h("div", { class: "ameta", text: c.licence }),
        h("div", { class: "acredit", text: c.credit }),
        row.handedOver ? h("div", { class: "cnote", text: row.handedOver }) : null),
      btn(row.changing ? KEEP : "Change", () => actions.change(row.id), { ghost: true, disabled: row.busy })) : null,
    row.showFind ? findEl(row, actions) : null,
    row.message ? h("p", { class: "amsg", text: row.message }) : null,
    row.busy ? h("div", { class: "hist", text: WORKING }) : null,
    row.error ? h("p", { class: "err", text: row.error }) : null);
}

function addEl(m, actions) {
  const f = m.adding;
  const set = (k) => (v) => actions.addField?.(k, v);
  const what = textInput("arch-add-item", f.item, "Picture to add", set("item"), "What the picture is");
  const words = textInput("arch-add-words", f.words, "Search words for the new picture", set("words"), "Search words (a / b)");
  const where = textInput("arch-add-where", f.where, "Where it is used", set("where"), "Where it's used");
  return h("div", { class: "aadd" },
    h("div", { class: "row" }, what, words, where,
      btn("Add a picture", () => actions.add({ item: what.value.trim(), words: splitWords(words.value), where: where.value.trim() }), { ghost: true, disabled: m.saving })),
    m.addError ? h("p", { class: "err", text: m.addError }) : null);
}

export function archiveSection(m, actions) {
  return foldable(h("section", { class: "archive", "aria-label": "Archive pictures" },
    h("div", { class: "h2row" }, h("h2", { text: "Archive pictures" })),
    h("div", { class: "panel" },
      m.loadError ? h("p", { class: "err", text: m.loadError }) : null,
      m.noList ? h("p", { text: m.noList }) : null,
      m.rows.length ? h("ul", { class: "arows" }, m.rows.map((r) => rowEl(r, actions))) : null,
      addEl(m, actions))), "Archive pictures");
}
