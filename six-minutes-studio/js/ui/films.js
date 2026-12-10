// Films view: one row per film with the four-step tracker and what is waiting on the user.
import { h, btn } from "./dom.js";
import { filmKey } from "../paths.js";

const STEPS = [[1, "1 Script"], [2, "2 Assets"], [3, "3 Build"], ["shorts", "Shorts"]];
const active = (j) => j.status === "queued" || j.status === "running";

export const UNREACHABLE = "Can't reach S:\\Youtube video ideas or the server copy. Check the drive is connected.";

export function filmRow(film, jobs = []) {
  const running = jobs.filter((j) => filmKey(j.film) === filmKey(film.dir) && active(j)).length;
  let wait = null;
  if (film.waiting) wait = { you: true, live: false, label: "Waiting on you:", text: film.waiting };
  else if (running) wait = { you: false, live: true, label: "Running:", text: `${running} job${running === 1 ? "" : "s"}` };
  const reviewable = film.parts?.[2] === "now";
  const scriptable = film.parts?.[1] === "now" && film.part1 != null;
  return {
    dir: film.dir,
    title: film.title,
    meta: film.number ? `No. ${film.number}` : null,
    dot: film.series?.colour ?? null, // series is not in the data yet: no dot
    parts: STEPS.map(([k, label]) => ({ label, state: film.parts?.[k] ?? "none" })),
    wait,
    button: scriptable ? { label: "Open script", primary: true } : reviewable ? { label: "Open review", primary: !!wait?.you } : null,
  };
}

export const chosenMissingMessage = (path) => `Can't reach the project folder you chose (${path}). Choose another in Probe.`;

export const NEW_COMPUTER = "New computer: open Probe to set it up.";

export function filmsModel({ root, films = [], jobs = [], error = null, tools = null, chosenMissing = null, roleNeeded = false }) {
  if (error) return { failed: true, unreachable: false, message: `Couldn't load your films: ${error}`, rows: [], empty: false };
  if (!root) return { unreachable: true, message: chosenMissing ? chosenMissingMessage(chosenMissing) : UNREACHABLE, rows: [], empty: false };
  const rows = films.map((f) => filmRow(f, jobs));
  return { unreachable: false, message: null, rows, empty: rows.length === 0, tools: tools || null, note: roleNeeded ? NEW_COMPUTER : null };
}

const MARK = { done: "\u2713 ", now: "\u25CF ", none: "" };

function row(r, actions) {
  return h("article", { class: "film" },
    h("div", {},
      r.meta || r.dot ? h("div", { class: "m" }, r.dot ? h("span", { class: "dot", style: { background: r.dot } }) : null, r.meta) : null,
      h("div", { class: "t", text: r.title })),
    h("div", { class: "parts" }, r.parts.map((p) => h("div", { class: `part ${p.state}` }, MARK[p.state] ?? "", p.label))),
    h("div", {}, r.button ? btn(r.button.label, () => (r.button.label === "Open script" ? actions.openScript?.(r.dir) : actions.openReview(r.dir)), { ghost: !r.button.primary }) : null),
    r.wait ? h("div", { class: `wait${r.wait.you ? " you" : ""}` },
      h("span", {}, r.wait.live ? h("span", { class: "dot live" }) : null, r.wait.label, " ", r.wait.text)) : null,
  );
}

export function render(el, model, actions) {
  const head = [
    h("div", { class: "head fhead" }, h("h1", { text: "Your films" }), btn("New film", () => actions.newFilm?.())),
    h("p", { class: "lede", text: "Each film shows where it is in your three parts, and anything waiting on you is in brass." }),
    model.tools ? h("p", { class: "hist tools", text: model.tools }) : null,
    model.note ? h("p", { class: "hist note", text: model.note }) : null,
  ].filter(Boolean);
  if (model.unreachable || model.failed) {
    el.replaceChildren(...head, h("div", { class: "panel warn" },
      h("p", { text: model.message }), btn("Try again", () => actions.retryRoot())));
    return;
  }
  if (model.empty) {
    el.replaceChildren(...head, h("p", { class: "lede", text: "No films found. A film folder needs a handover or studio folder." }));
    return;
  }
  el.replaceChildren(...head, h("div", { class: "films" }, model.rows.map((r) => row(r, actions))));
}
