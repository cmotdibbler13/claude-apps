// Links tab: for each archive item the six search links, and for a chosen picture its page, original file, credit and
// the path to save it as. Pure model; render has no side effects: actions.open(url) opens a link.
import { h, btn } from "./dom.js";
import { searchLinks } from "../archivelinks.js";
import { chosenPick } from "../archive.js";

export const NO_FILM = "Open a film's review from Films.";

// The film Links shows: none until a review is open, and none after a failed open (the old store is not this film).
export const linksFilm = ({ film, store, openError } = {}) => (film && store && !openError ? { dir: film.dir, title: film.title ?? "" } : null);

// film: { dir, title } | null. archive: state.archive. saveAs: Map item id -> path (from saveAsNames).
export function linksModel({ film, archive, saveAs = new Map(), error = null } = {}) {
  if (!film) return { noFilm: true };
  const items = (archive?.items ?? []).map((it) => {
    const p = chosenPick(it);
    return {
      item: it.gone ? `${it.item} (no longer in the script)` : it.item,
      where: it.where ?? "",
      search: searchLinks(it.words, it.item),
      pick: p ? { title: p.title, page: p.page, original: p.original, licence: p.licence, author: p.author, credit: p.credit, saveAs: p.file ?? saveAs.get(it.id) ?? null, handedOver: !!it.handedOver } : null,
    };
  });
  return { noFilm: false, title: film.title, items, error };
}

export function render(el, model, actions) {
  if (model.noFilm) { el.replaceChildren(h("h1", {}, "Links"), h("p", { class: "lede" }, NO_FILM)); return; }
  const kids = [h("h1", {}, "Links"), h("p", { class: "lede" }, `Search the archives yourself for ${model.title}, then save pictures into the film's archive folder.`)];
  if (model.error) kids.push(h("p", { class: "err", role: "alert" }, model.error));
  for (const it of model.items) {
    const p = it.pick;
    kids.push(h("div", { class: "link-item" },
      h("h2", {}, it.item),
      it.where ? h("p", { class: "lede" }, it.where) : null,
      h("div", { class: "row" }, it.search.map((l) => btn(l.label, () => actions.open(l.url), { ghost: true }))),
      p ? h("div", { class: "pick" },
        h("p", {}, h("b", {}, p.title), ` · ${p.licence}`),
        h("p", {}, `Author: ${p.author}`),
        h("p", {}, `Credit: ${p.credit}`),
        h("div", { class: "row" }, btn("File page", () => actions.open(p.page), { ghost: true }), btn("Direct file", () => actions.open(p.original), { ghost: true })),
        p.saveAs ? h("p", {}, `Save as: ${p.saveAs}`) : null) : null));
  }
  el.replaceChildren(...kids);
}
