# Archive pictures Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On a film's Review page, find archive pictures on Wikimedia Commons for each archive item, save the chosen one with its credit, hand over refusals with links, and give the user a Links tab with every search and file link ready to click.

**Architecture:** A Commons module talks to Wikimedia's API through `curl` on the user's PC and turns its replies into results with licence verdicts. An archive-state module keeps items and picks in the film's `state.archive` and writes the credits and hand-over files between markers. A run module ties them together with Claude (search words) and the film store. Two views: an Archive pictures section on Review and a new Links tab.

**Tech Stack:** Plain ES modules; `node --test` with `tests/fake-host.mjs`. Paths relative to `six-minutes-studio/` unless they start with `docs/`.

**Spec:** `docs/superpowers/specs/2026-11-28-six-minutes-studio-archive-pictures-design.md`

## Global Constraints

- Commons API endpoint `https://commons.wikimedia.org/w/api.php`; search params `action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=8&gsrsearch=<words>&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=400`. User-Agent exactly `SixMinutesStudio/1.0 (documentary tool; Wikimedia API)`. No personal details in any request.
- Every network call is `curl` through `runProcess` (argument list, no shell), with `-sS -L -A <UA> -w "\n%{http_code}"` (downloads `-o <file>`). Timeouts: search 30 000 ms, download 120 000 ms, thumbnail 30 000 ms.
- A refusal is: HTTP 429, 403 or ≥ 500; curl non-zero exit or timeout; a search reply that isn't JSON with a `query` or `batchcomplete`. Never retried automatically. An empty result (`batchcomplete` and no `query`) is not a refusal. A failed thumbnail is never a refusal.
- Free licences (case-insensitive match on `LicenseShortName`): starts with `public domain` or `pd`; `cc0`; `cc by` / `cc-by` (any version) excluding any containing `nc` or `nd`; `cc by-sa` / `cc-by-sa` (any version). Everything else hidden. `Restrictions` non-empty → badge `Check: <restrictions>`.
- Bitmaps only: mime `image/jpeg`, `image/png`, `image/tiff`, `image/gif`.
- Saved originals: `<film>\archive\<slug>.<ext>` (slug from the item, `[a-z0-9_]`, at most 40 chars), then `_2`, `_3`…; a TIFF or a file over 40 000 000 bytes is saved from the `iiurlwidth=4000` thumb URL as `.jpg`.
- Thumbnails: `<film>\studio\tmp\archive_thumbs\<pageid>.jpg`.
- Credit line: `<Title>, <Author>, <Licence>, via Wikimedia Commons`; public domain or CC0: `<Title>, public domain, via Wikimedia Commons`. Title = file name without `File:` and extension, underscores as spaces. Author = `Artist` with HTML stripped, else `unknown author`.
- Files written between markers, everything outside kept: `<film>\archive\archive_credits.md` between `<!-- studio:archive -->` and `<!-- /studio:archive -->`; `<film>\archive\images_to_download.md` between `<!-- studio:handover -->` and `<!-- /studio:handover -->`. The old file is copied aside (libraryio `copyAside`) at most once a day.
- Exact copy: buttons `Find pictures`, `Search again`, `Use this`, `Change`, `Add a picture`; badges `Public domain`, `CC BY`, `CC BY-SA: not on the newspaper`, `Small: use as a card` (width < 1000), `Check: <restrictions>`; messages `Nothing on Wikimedia: try other words, or the Links tab`, `Wikimedia refused this; it's in the Links tab`, `Handed over: download it yourself`, `No archive list found in the script`, `no longer in the script`, `Open a film's review from Films.`; nav tab `Links`.
- Search links (`q` = the item's first search words, else the item text, URI-encoded): Wikimedia Commons `https://commons.wikimedia.org/w/index.php?search=<q>&title=Special:MediaSearch&type=image`; Google Images `https://www.google.com/search?tbm=isch&q=<q>`; Wellcome Collection `https://wellcomecollection.org/search/images?query=<q>`; Europeana `https://www.europeana.eu/en/search?query=<q>`; Library of Congress `https://www.loc.gov/photos/?q=<q>`; British Library on Flickr `https://www.flickr.com/search/?user_id=12403504%40N02&text=<q>`.
- Never overwrite or delete; nothing spends credits. British English. No model identifiers in the repo.

## Review Focus

1. A Commons reply mixing public-domain, CC BY-SA 4.0, CC BY-NC 2.0, GFDL and "Fair use" files shows only the first two, with the right badges. → Task 1.
2. A 429 on the second of two searches still shows the first search's results, marks the item refused, and makes no third request. → Task 4.
3. Re-drafting Part 1 with one archive item renamed keeps the old item's pick (marked `no longer in the script`) and adds the new one. → Task 2.
4. The user's own notes above and below Studio's markers in `archive_credits.md` survive two rewrites. → Task 2.
5. Links with `&` and spaces open intact in the browser (no `cmd` parsing). → Task 6.

---

### Task 1: Wikimedia Commons

**Files:** Create `js/commons.js`; Test `tests/commons.test.mjs`

**Interfaces — Produces:**
- `UA`, `API` constants (values above).
- `searchUrl(words) -> string` (params above, `gsrsearch` URI-encoded).
- `licenceOf(ext) -> { free: bool, kind: "pd"|"by"|"bysa"|null, name, restrictions }` from an `extmetadata` object (`ext.X.value`).
- `parseSearch(json) -> { results: Result[] }`; `Result = { pageid, title, page, original, thumb, big, width, height, size, mime, author, licence, licenceUrl, kind, bySa, small, check, credit }` (`page` = `descriptionurl`, `original` = `url`, `thumb` = `thumburl`, `big` = same file's `thumburl` with the width replaced by 4000 or null). Non-free and non-bitmap files dropped; order by the search's `index`.
- `creditLine(result) -> string`.
- `curlGet(host, url, { timeout, out }) -> { ok, status, body, refused, why }` — runs curl as in Global Constraints; `refused` per the refusal rule (the JSON check is the caller's).
- `commonsSearch(host, words) -> { results } | throws Error with .refused = true` (`why` in the message).

- [ ] **Step 1: Failing tests** — `searchUrl("Eddystone lighthouse engraving")` contains `gsrsearch=Eddystone%20lighthouse%20engraving` and `gsrnamespace=6`; `licenceOf` table: `Public domain`→pd, `PD-old-70`→pd, `CC0`→pd, `CC BY 4.0`→by, `CC BY-SA 3.0`→bysa, `CC BY-NC 2.0`/`CC BY-ND 4.0`/`GFDL`/`Fair use`/missing → not free; Review Focus 1 with a fixture reply (`tests/fixtures/commons_search.json`, write it) — two results kept, badges right, a 640 px file `small`, a `Restrictions: personality` file `check`; `creditLine` both forms with HTML in `Artist` stripped; `curlGet` on a scripted spawn: status 429 → refused, 200 → ok, exit 28 → refused, args include `-A` with `UA` and no shell; `commonsSearch` with a non-JSON body throws `refused`; with `{"batchcomplete":""}` returns `{ results: [] }`.
- [ ] **Step 2: Run** `node --test tests/commons.test.mjs` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` — all pass.
- [ ] **Step 5: Commit** `feat(archive): Wikimedia Commons search and licences`.

### Task 2: Archive state and files

**Files:** Create `js/archive.js`; Test `tests/archive.test.mjs`

**Interfaces — Produces:**
- `scriptItems(state) -> {item, licence, credit}[]` from the last draft of `state.part1` when `approvedAt` is set; `[]` otherwise.
- `legacyItems(mdText) -> {item, licence, credit}[]` parsing the `## Archive and rights` table (header row `Item | Licence | Credit`, extra columns ignored; stops at the next `## ` or end).
- `syncItems(archive, items) -> archive` (pure): `archive = { items: [...] }`; matches by `norm(item)` (lower case, spaces collapsed); adds new (`id` `A<n>`, `from: "script"`, `words: []`, `where: ""`, `picks: []`, `chosen: null`, `handedOver: false`, `refused: false`); marks unmatched script items `gone: true`; the user's items (`from: "jon"`) untouched.
- `addItem(archive, { item, words, where }) -> { archive, id }`.
- `slug(item) -> string`; `freeName(host, dir, slug, ext) -> Promise<path>`.
- `creditsTable(archive) -> string` (columns File, Item, Where, Title, Author, Licence, Licence link, Commons page, Credit line, BY-SA; only chosen picks); `handoverText(archive, film) -> string` (per handed-over pick or refused item: what and where, Commons page, original link, licence and author, credit line, resolution wanted `full size`, file name and folder; a refused item with no pick lists its search links from Task 6's `searchLinks`—import it from `js/archivelinks.js`, which this task creates with `searchLinks(words) -> {label, url}[]` for Wikimedia Commons, Google Images, Wellcome Collection, Europeana, Library of Congress, British Library on Flickr).
- `writeBetween(host, path, start, end, body, { now }) -> Promise` (copy aside once a day, keep text outside markers, add the block at the end when there are none).
- `writeArchiveFiles(host, filmDir, archive, film, { now })` — both files via `writeBetween`.

- [ ] **Step 1: Failing tests** — `scriptItems` with and without `approvedAt`; `legacyItems` on a table with an extra column and a following section; Review Focus 3 with `syncItems`; `addItem` ids; `slug("Smeaton's 1759 Eddystone lighthouse, engraving")` → `smeatons_1759_eddystone_lighthouse_engr` (40 chars); `freeName` gives `_2` when taken; `creditsTable` lists only chosen picks; Review Focus 4 with `writeBetween` (notes before and after kept across two writes; one dated copy per day); `searchLinks("a & b")` URLs URI-encode `&`.
- [ ] **Step 2: Run** `node --test tests/archive.test.mjs` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` — all pass.
- [ ] **Step 5: Commit** `feat(archive): archive items, credits and hand-over files`.

### Task 3: Search words from Claude

**Files:** Create `js/archiveclaude.js`; Test `tests/archiveclaude.test.mjs`

**Interfaces:**
- Consumes: `askJson(host, {instructions, data, validate})` from `js/claude.js`; `clipList(script)` from `js/part1script.js` (clip `n` and narration text).
- Produces: `WORDS_INSTRUCTIONS` (string); `searchWords(host, { item, film, clips }) -> Promise<{ words: [string, string], where: string }>` — `clips` = `[{ n, text }]` (may be `[]`); validate: `words` two non-empty strings ≤ 80 chars each, `where` a string (e.g. `"clips 3, 7"` or `""`).

- [ ] **Step 1: Failing tests** — a scripted `host.claude.json` reply passes through; a reply with one search or a 200-char search rejects with a ClaudeError `invalid`; the data sent includes the item, film and clips.
- [ ] **Step 2–4:** run FAIL, implement (instructions: two short Wikimedia Commons searches in English for an archive picture of the item, period-appropriate words like "engraving", "photograph", "map", the year; and the clip numbers whose narration mentions it), run `npm test`.
- [ ] **Step 5: Commit** `feat(archive): search words from Claude`.

### Task 4: Finding and using pictures

**Files:** Create `js/archiverun.js`; Test `tests/archiverun.test.mjs`

**Interfaces:**
- Consumes: Tasks 1–3; the film store (`store.state`, `store.update(fn)`, `store.dir`, `store.log`).
- Produces (ctx = `{ host, store, film }`; `results` cache is a `Map` passed in by the caller, session-only):
  - `loadItems(ctx) -> Promise<void>`: `scriptItems`, else `legacyItems` from the first `*_script.md` in the film folder; `syncItems` into `state.archive`; sets `state.archive.noList = true` when neither found.
  - `findPictures(ctx, id, results, { words }) -> Promise<{ results, refused, empty }>`: words = given, else the item's saved `words`, else `searchWords` (saved with `where`); runs `commonsSearch` for each of the two searches in turn, stops at the first refusal (no further request), merges by `pageid`, max 8; downloads each thumb with `curlGet` (`out` thumb path; failures ignored) and sets `result.thumbFile`; on refusal sets the item `refused: true`, writes the archive files; clears `refused` on a search that answers.
  - `usePicture(ctx, id, result) -> Promise<{ file } | { handedOver: true }>`: picks `big` when `mime` is TIFF or `size` > 40 000 000 (ext `.jpg`), else `original`; `freeName`; one `curlGet` with `out`; success → push pick, `chosen = n`, `handedOver = false`; refusal → push pick without `file`, `chosen = n`, `handedOver = true`; then `writeArchiveFiles` and a log line.
  - `addPicture(ctx, { item, words, where }) -> Promise<id>`.

- [ ] **Step 1: Failing tests** — `loadItems` from an approved draft, from a legacy `Orkney_script.md`, and none (`noList`); Review Focus 2 (two searches, second 429: first's results returned, `refused`, exactly two curl calls, hand-over file lists the item); empty results not refused; `usePicture` saves `archive\<slug>.jpg`, writes the credits row, a TIFF downloads `big` as `.jpg`; a download 403 → `handedOver`, the hand-over file has the page and original links; nothing deleted.
- [ ] **Step 2–4:** run FAIL, implement, `npm test`.
- [ ] **Step 5: Commit** `feat(archive): find and use pictures`.

### Task 5: Archive pictures on Review

**Files:** Create `js/ui/archive.js`; Modify `js/ui/review.js`, `js/app.js`, `css/studio.css`; Test `tests/archiveui.test.mjs`

**Interfaces:**
- Produces: `archiveModel({ archive, results, busy, errors, ui }) -> model` and `archiveSection(model, actions) -> Element` (foldable like other sections, name `Archive pictures`); actions `find(id, words?)`, `use(id, pageid)`, `change(id)`, `add({ item, words, where })`, `editWords(id, text)`, `openThumb(path)` (preview via `toBlobUrl`).
- Row: item, `where`, `no longer in the script` tag when `gone`; chosen pick (thumb, title, licence, credit) with `Change`; else `Find pictures` / results grid (thumb, size `W×H`, licence, author, badges, `Use this`), the editable words and `Search again`; messages per Global Constraints; `Handed over: download it yourself` when `handedOver`. `No archive list found in the script` when `noList`.
- `reviewModel` gains `archive` (from `archiveModel`) and Review shows the section after Part 2's sections (both the full review and before the b-roll on films with no shot list); `app.js` calls `loadItems` when a film opens and wires the actions to Task 4 (results Map per film, cleared on close).

- [ ] **Step 1: Failing tests** — model for: no list; an item with results (badges, `Small: use as a card` at 640 px, `CC BY-SA: not on the newspaper`); a chosen pick shows `Change`; a refused item shows the refused message; a gone item shows its tag; render puts `Use this` per result and calls `use(id, pageid)`.
- [ ] **Step 2–4:** run FAIL, implement, `npm test`.
- [ ] **Step 5: Commit** `feat(archive): Archive pictures on Review`.

### Task 6: The Links tab

**Files:** Create `js/ui/links.js`; Modify `js/archivelinks.js` (add `openWebLink`), `index.html`, `js/app.js`; Test `tests/links.test.mjs`

**Interfaces:**
- Produces: `openWebLink(host, url)` — only `https://` URLs whose host is one of `commons.wikimedia.org`, `upload.wikimedia.org`, `www.google.com`, `wellcomecollection.org`, `www.europeana.eu`, `www.loc.gov`, `www.flickr.com`; runs `runProcess(host, "explorer", [url])` (explorer.exe, so `&` and spaces are never parsed by cmd; its exit code 1 is normal and ignored); anything else throws `Not a link Studio opens.`
- `linksModel({ film, archive }) -> { noFilm } | { title, items: [{ item, where, search: [{label, url}], pick: null | { title, page, original, licence, author, credit, saveAs, handedOver } }] }`; `render(el, model, actions)` with `actions.open(url)`.
- Nav button `<button type="button" data-view="links" aria-selected="false">Links</button>` after Review; section `<section id="view-links" data-view="links" hidden>`; painted in `renderNow` from the open film's `state.archive` (no film: `Open a film's review from Films.`).

- [ ] **Step 1: Failing tests** — Review Focus 5 (`openWebLink` spawns `explorer` with the URL as one argument, untouched); a non-allowlisted host and an `http://` URL throw; `linksModel` lists each item's six searches and a pick's page, original, credit and `saveAs` (`<film>\archive\<file>`); no film → `noFilm`.
- [ ] **Step 2–4:** run FAIL, implement, `npm test`.
- [ ] **Step 5: Commit** `feat(archive): Links tab`.

### Task 7: Acceptance notes

**Files:** Modify `docs/acceptance-slice1.md` (new section "Archive pictures (version 42)")

- [ ] **Step 1: Write** numbered steps for the user: open a film with an approved script → Archive pictures lists its items; Find pictures shows thumbnails with licences; a BY-SA badge; Use this saves into `archive\` and the credits file; Search again with other words; Change keeps the earlier file; Add a picture; the Links tab opens each search in the browser; a hand-over (how to recognise it, and that `images_to_download.md` has the links); a film from before Studio (legacy table); notes in the credits file survive.
- [ ] **Step 2: Run** `npm test` — all pass.
- [ ] **Step 3: Commit** `docs(archive): acceptance steps`.
