// Wikimedia Commons: search for archive pictures, judge their licences, build credit lines.
// Every request is curl through runProcess (argument list, no shell). Nothing is retried.
import { runProcess } from "./proc.js";

export const UA = "SixMinutesStudio/1.0 (documentary tool; Wikimedia API)";
export const API = "https://commons.wikimedia.org/w/api.php";
const BITMAPS = ["image/jpeg", "image/png", "image/tiff", "image/gif"];

export function searchUrl(words) {
  return `${API}?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=8&gsrsearch=${encodeURIComponent(words)}` +
    "&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=400";
}

const val = (ext, k) => {
  const v = ext?.[k]?.value;
  return v == null ? "" : String(v).trim();
};

export function licenceOf(ext) {
  const name = val(ext, "LicenseShortName");
  const restrictions = val(ext, "Restrictions");
  const s = name.toLowerCase();
  const tokens = s.split(/[\s-]+/);
  let kind = null;
  if (/^(public domain|pd)/.test(s) || /^cc0/.test(s) || /^cc[ -]?zero/.test(s)) kind = "pd";
  else if (tokens[0] === "cc" && tokens[1] === "by" && !tokens.includes("nc") && !tokens.includes("nd")) kind = tokens.includes("sa") ? "bysa" : "by";
  return { free: kind !== null, kind, name, restrictions };
}

const stripHtml = (s) => String(s ?? "").replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

const titleOf = (t) => String(t ?? "").replace(/^File:/i, "").replace(/\.[A-Za-z0-9]+$/, "").replace(/_/g, " ").trim();

export function creditLine(r) {
  const t = titleOf(r.title);
  if (r.kind === "pd") return `${t}, public domain, via Wikimedia Commons`;
  return `${t}, ${r.author || "unknown author"}, ${r.licence}, via Wikimedia Commons`;
}

export function parseSearch(json) {
  const pages = Object.values(json?.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const results = [];
  for (const p of pages) {
    const ii = p.imageinfo?.[0];
    if (!ii || !BITMAPS.includes(ii.mime)) continue;
    const l = licenceOf(ii.extmetadata);
    if (!l.free) continue;
    const r = {
      pageid: p.pageid, title: p.title, page: ii.descriptionurl, original: ii.url, thumb: ii.thumburl ?? null,
      big: ii.thumburl ? ii.thumburl.replace(/\/\d+px-([^/]*)$/, "/4000px-$1") : null,
      width: ii.width, height: ii.height, size: ii.size, mime: ii.mime,
      author: stripHtml(val(ii.extmetadata, "Artist")), licence: l.name, licenceUrl: val(ii.extmetadata, "LicenseUrl"),
      kind: l.kind, bySa: l.kind === "bysa", small: Number(ii.width) < 1000,
      check: l.restrictions ? `Check: ${l.restrictions}` : null,
    };
    r.credit = creditLine(r);
    results.push(r);
  }
  return { results };
}

export async function curlGet(host, url, { timeout, out } = {}) {
  const args = ["-sS", "-L", "-A", UA, "-w", "\n%{http_code}"];
  if (out) args.push("-o", out);
  args.push(url);
  let r;
  try { r = await runProcess(host, "curl", args, { timeout }); }
  catch (e) { return { ok: false, status: 0, body: "", refused: true, why: e.message }; }
  const i = r.stdout.lastIndexOf("\n");
  const status = Number(r.stdout.slice(i + 1)) || 0;
  const body = i < 0 ? "" : r.stdout.slice(0, i);
  if (r.code !== 0) {
    const why = r.stderr.trim().split(/\r?\n/).slice(-1)[0] || "";
    return { ok: false, status, body, refused: true, why: `curl exit ${r.code}${why ? `: ${why}` : ""}` };
  }
  const refused = status === 429 || status === 403 || status >= 500;
  return { ok: status >= 200 && status < 300, status, body, refused, why: refused ? `HTTP ${status}` : "" };
}

const refusal = (why) => Object.assign(new Error(why), { refused: true });

export async function commonsSearch(host, words) {
  const r = await curlGet(host, searchUrl(words), { timeout: 30000 });
  if (r.refused || !r.ok) throw refusal(r.why || `HTTP ${r.status}`);
  let json;
  try { json = JSON.parse(r.body); } catch { throw refusal("Wikimedia's reply wasn't JSON"); }
  if (!json || typeof json !== "object" || (!json.query && json.batchcomplete === undefined)) throw refusal("Wikimedia's reply wasn't a search result (JSON without query)");
  return parseSearch(json);
}
