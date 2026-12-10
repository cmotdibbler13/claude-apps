// Wikimedia Commons: search for archive pictures, judge their licences, build credit lines.
// Every request is curl through runProcess (argument list, no shell). Nothing is retried.
import { runProcess } from "./proc.js";
import { join } from "./paths.js";

export const UA = "SixMinutesStudio/1.0 (documentary tool; Wikimedia API)";
export const API = "https://commons.wikimedia.org/w/api.php";
const BITMAPS = ["image/jpeg", "image/png", "image/tiff", "image/gif"];

export function searchUrl(words) {
  return `${API}?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=8&gsrsearch=${encodeURIComponent(words)}` +
    "&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=400" +
    "&iiextmetadatafilter=LicenseShortName|Artist|Credit|Restrictions|LicenseUrl|UsageTerms|AttributionRequired&iiextmetadatalanguage=en";
}

const val = (ext, k) => {
  const v = ext?.[k]?.value;
  return v == null ? "" : String(v).trim();
};

export function licenceOf(ext) {
  const name = val(ext, "LicenseShortName");
  const restrictions = val(ext, "Restrictions");
  const s = name.toLowerCase();
  const tokens = s.split(/[^a-z0-9.]+/).filter(Boolean);
  let kind = null;
  if (tokens[0] === "pd" || (tokens[0] === "public" && tokens[1] === "domain") || tokens[0] === "cc0" || (tokens[0] === "cc" && tokens[1] === "zero")) kind = "pd";
  else if (tokens[0] === "cc" && tokens[1] === "by" && !tokens.includes("nc") && !tokens.includes("nd")) kind = tokens.includes("sa") ? "bysa" : "by";
  return { free: kind !== null, kind, name, restrictions };
}

const cp = (n, keep) => { try { return String.fromCodePoint(n); } catch { return keep; } };
const stripHtml = (s) => String(s ?? "").replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"')
  .replace(/&#x([0-9a-f]+);/gi, (m, h) => cp(parseInt(h, 16), m)).replace(/&#(\d+);/g, (m, d) => cp(Number(d), m)).replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

const titleOf = (t) => String(t ?? "").replace(/^File:/i, "").replace(/\.[A-Za-z0-9]+$/, "").replace(/_/g, " ").trim();

export function creditLine(r) {
  const t = titleOf(r.title);
  if (r.kind === "pd") return `${t}, public domain, via Wikimedia Commons`;
  return `${t}, ${r.author || "unknown author"}, ${r.licence}, via Wikimedia Commons`;
}

// Same file's thumb at min(width, 4000) px (Commons may refuse a thumb wider than the file).
// TIFF thumbs carry a prefix: .../File.tif/lossy-page1-400px-File.tif.jpg
function bigOf(u, width) {
  const re = /\/((?:lossy-|lossless-)?(?:page\d+-)?)\d+px-([^/]*)$/;
  const w = Math.min(Math.floor(Number(width)) || 4000, 4000);
  return re.test(u) ? u.replace(re, `/$1${w}px-$2`) : null;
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
      big: ii.thumburl ? bigOf(ii.thumburl, ii.width) : null,
      width: ii.width, height: ii.height, size: ii.size, mime: ii.mime,
      author: stripHtml(val(ii.extmetadata, "Artist")), licence: l.name, licenceUrl: val(ii.extmetadata, "LicenseUrl"),
      kind: l.kind, bySa: l.kind === "bysa", small: Number(ii.width) < 1000,
      check: l.restrictions ? `Check: ${l.restrictions.split("|").map((x) => x.trim()).filter(Boolean).join(", ")}` : null,
    };
    r.credit = creditLine(r);
    results.push(r);
  }
  return { results };
}

export async function curlGet(host, url, { timeout, out } = {}) {
  const args = ["-sS", "-g", "-L", "-A", UA, "-w", "\n%{http_code}"];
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

// With tmpDir the reply is written by curl to <tmpDir>\commons_search_<n>.json and read back, so a long reply can't be
// cut short on stdout (the process can end before stdout is fully read); stdout then carries only the status.
// The file is Studio's own: emptied first, so a reply from an earlier search is never read as this one.
let seq = 0;
export async function commonsSearch(host, words, { tmpDir } = {}) {
  let out = null;
  if (tmpDir) {
    seq = (seq % 16) + 1;
    out = join(tmpDir, `commons_search_${seq}.json`);
    await host.fs.mkdir(tmpDir);
    await host.fs.write(out, "");
  }
  const r = await curlGet(host, searchUrl(words), { timeout: 30000, out });
  if (r.refused || !r.ok) throw refusal(r.why || `HTTP ${r.status}`);
  let body = r.body;
  if (out) body = String(await host.fs.read(out, "utf8"));
  let json;
  try { json = JSON.parse(body); } catch { throw refusal("Wikimedia's reply wasn't JSON"); }
  if (!json || typeof json !== "object" || (!json.query && json.batchcomplete === undefined)) throw refusal("Wikimedia's reply wasn't a search result (JSON without query)");
  return parseSearch(json);
}
