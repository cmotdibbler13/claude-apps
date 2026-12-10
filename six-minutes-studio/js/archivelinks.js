// Search links for archive pictures. `words` is a string or the item's list of search words (the first is used).
import { runProcess } from "./proc.js";
const first = (w) => (Array.isArray(w) ? w.find((x) => String(x ?? "").trim()) : w) ?? "";

export function searchLinks(words, fallback = "") {
  const q = encodeURIComponent(String(first(words)).trim() || String(fallback ?? "").trim());
  return [
    { label: "Wikimedia Commons", url: `https://commons.wikimedia.org/w/index.php?search=${q}&title=Special:MediaSearch&type=image` },
    { label: "Google Images", url: `https://www.google.com/search?tbm=isch&q=${q}` },
    { label: "Wellcome Collection", url: `https://wellcomecollection.org/search/images?query=${q}` },
    { label: "Europeana", url: `https://www.europeana.eu/en/search?query=${q}` },
    { label: "Library of Congress", url: `https://www.loc.gov/photos/?q=${q}` },
    { label: "British Library on Flickr", url: `https://www.flickr.com/search/?user_id=12403504%40N02&text=${q}` },
  ];
}

// Open a web link in the user's browser. Only https links on the sites Studio searches. rundll32 hands the URL to the
// default browser as one argument (the parsed URL's href; no shell, so & and commas survive); its exit code is ignored.
const HOSTS = new Set(["commons.wikimedia.org", "upload.wikimedia.org", "www.google.com", "wellcomecollection.org", "www.europeana.eu", "www.loc.gov", "www.flickr.com"]);
export const NOT_A_LINK = "Not a link Studio opens.";

export async function openWebLink(host, url) {
  const s = String(url);
  if (!s.startsWith("https://") || /[\s\\\x00-\x1f]/.test(s)) throw new Error(NOT_A_LINK);
  let u;
  try { u = new URL(s); } catch { throw new Error(NOT_A_LINK); }
  if (u.protocol !== "https:" || !HOSTS.has(u.hostname)) throw new Error(NOT_A_LINK);
  await runProcess(host, "rundll32", ["url.dll,FileProtocolHandler", u.href]); // the checked, normalised URL
}
