// Search links for archive pictures. `words` is a string or the item's list of search words (the first is used).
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
