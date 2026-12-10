# Six Minutes Studio: finding archive pictures

Status: draft for the user's approval. Date: 2026-11-28.

## Why
Archive pictures are slow to find. The user looks on Wikimedia Commons first, then Google Images, following each picture
to its site for the rights; he screenshots the rights box so Claude can write the credit. When Claude searched for
him, a bot check stopped it and it looped without telling him, so his rule is: if a bot check stops a search, stop
and hand over. When he takes over he wants the search links ready to click.

Archive pictures stay as original as possible with a slow pan, or go onto the period newspaper graphic. The video
skill already sets the rules (documentary-explainer-video: rights check; archive downloads one try then hand over):
CC BY and CC BY-SA need author and licence named; BY-SA is used as is, never composited (so never on the
newspaper); museum and press photos need permission; a refused download goes to `<film>\archive\images_to_download.md`.

## What the user gets (approach A, the user's pick, plus a links tab)
1. **Archive pictures on the film's Review page** (Part 2). One row per archive item from the approved Part 1
   script's "Archive and rights" list, plus **Add a picture** for his own. Each row has **Find pictures**.
2. **Find pictures**: Claude turns the item into search words (editable); Studio searches Wikimedia Commons from
   The user's PC through its official search service (no web pages, so no bot check) and shows up to 8 thumbnails, each
   with size, licence and author. Badges: **Public domain** / **CC BY** / **CC BY-SA: not on the newspaper** /
   **Small: use as a card** (under 1,000 px wide). Pictures with no free licence are not shown.
3. **Use this**: Studio saves the full picture into `<film>\archive\`, writes its row in
   `<film>\archive\archive_credits.md` (credit line from Wikimedia's own licence data, so no screenshots), and the
   row shows the chosen picture. **Search again** with other words; **Change** to pick another (the earlier file is
   kept).
4. **One try, then hand over** (the user's rule): if Wikimedia refuses a search or a download (rate limit, blocked,
   error), Studio does not retry. The row says so, and the picture (or the item) goes into
   `images_to_download.md` with every link the user needs.
5. **A Links tab** (new tab beside Review): for the open film, every archive item with ready-to-click searches —
   Wikimedia Commons, Google Images, Wellcome Collection, Europeana, Library of Congress, British Library on
   Flickr — and, for pictures picked or handed over, the Commons file page, the direct file link, the licence and
   the credit, plus the folder and file name to save to. Links open in the user's browser.

## Goals
- The user chooses from a page of pictures whose rights are already sorted.
- Studio never gets stuck: one refusal and it hands over with links.
- Credits are written from the source's own data, ready for the end card and description.

## Non-goals
- Searching Google Images or other sites automatically (no official service; links only).
- Editing pictures, or placing them in the edit (the video build does that).
- Archives that need logins or purchase.

## Anti-goals
- Retrying or working round a refusal.
- A BY-SA picture marked fit for the newspaper; a picture with no free licence offered at all.
- Overwriting or deleting any file in the film folder.

## Approaches
- **A. Pictures step in Studio (picked)** with a separate Links tab (the user's addition).
- B. Links only, the user pastes back a Commons page: quicker to build, the user still does all the looking.
- C. Improve the chat skill instead: searches come from Claude's servers, where the bot checks and refusals happened.

## Details (my calls unless marked)
- **Archive items:** from the approved Part 1 draft's `script.archive` (`{item, licence, credit}`); for a film
  written before Studio's Part 1, from the "## Archive and rights" table in `<prefix>_script.md`. Items the user adds and
  every pick are kept in the film's state (`state.archive`), never in the script.
- **Search words:** one Claude call per item (Studio's existing Claude access), given the item and its film title;
  returns two short searches. The user can edit and search again. Nothing paid.
- **Commons search:** `https://commons.wikimedia.org/w/api.php` with `action=query&generator=search&gsrnamespace=6`
  (files) and `prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=400`, run with `curl` on the user's PC with a
  plain User-Agent naming the tool (no personal details). Bitmaps only (JPEG, PNG, TIFF, GIF).
- **Licence from `extmetadata`:** `LicenseShortName`, `Artist` (HTML stripped), `Credit`, `AttributionRequired`,
  `UsageTerms`, `LicenseUrl`. Free = public domain, CC0, CC BY, CC BY-SA (any version). Anything else is hidden.
- **Thumbnails:** downloaded by curl into `<film>\studio\tmp\archive_thumbs\` and shown from there (the page can't
  load pictures straight from the web).
- **Saved file:** `<film>\archive\<item-slug>.<ext>`, `_2`, `_3` if taken. An original over 40 MB, or a TIFF, is
  saved as Wikimedia's 4,000 px JPEG instead (the row says so).
- **Credits file** `<film>\archive\archive_credits.md`: one table row per picked picture: file, item, title, author,
  licence, licence link, Commons page, credit line (`<Title>, <Author>, <Licence>, via Wikimedia Commons`;
  public domain: `<Title>, public domain, via Wikimedia Commons`), BY-SA flag. Rewritten from state each time
  (old copy moved aside first).
- **Hand-over file** `<film>\archive\images_to_download.md`: the skill's format — what it is and where it's used,
  Commons file page and direct original link, licence and author, credit line, resolution wanted, file name and
  folder. An item whose search was refused is listed with its search links instead.
- **When a refusal counts:** HTTP 429 or 403, curl failure, or a response that isn't the expected JSON. One per
  request; Studio then shows "Wikimedia refused this; it's in the Links tab" and stops searching for that item until
  The user presses Search again.
- **Links tab** reads the same state; it works on the laptop and the desktop (searching is light work).

## Settled after the builder check (my calls)
- **Items for a film started outside Studio:** Studio looks for `*_script.md` in the film folder and reads its
  "## Archive and rights" table (columns Item, Licence, Credit; extra columns ignored). No file or no table: the
  section shows only **Add a picture**, with a line saying no archive list was found. Never an error.
- **`state.archive`:** `{ items: [{ id: "A1", item, from: "script"|"jon", where, words: [two searches],
  picks: [{ n, file, title, author, licence, licenceUrl, page, original, credit, width, height, bySa }],
  chosen: n|null, handedOver: bool }] }`. Script items are matched by their text (case and spacing ignored); after
  Part 1 is re-drafted, new items are added and an item no longer in the script stays, marked "no longer in the
  script", so no pick is lost. Search results are kept for the session only.
- **Where it's used:** the search-words Claude call also names the clip numbers whose narration mentions the item
  (`where`), from the approved script; the user can edit it. The user's own pictures: a name, the words, and where.
- **Two searches:** both run (one request each), results merged, duplicates dropped, up to 8 shown.
- **curl:** Windows 10 and 11 ship `curl.exe`, and Studio already uses it for ComfyUI; no new Probe row. If it's
  missing, the row says so.
- **A refusal is:** HTTP 429, 403 or 5xx, a timeout (search 30 s, download 120 s), a network error, or a reply that
  isn't the expected JSON. A search with no results is not a refusal ("Nothing on Wikimedia: try other words, or
  the Links tab"). A thumbnail that fails shows a grey box and doesn't count. A full download that fails after
  **Use this** marks the row **Handed over: download it yourself** and lists it with its links.
- **Licences:** an allowlist matched on `LicenseShortName` (public domain / PD-*, CC0, CC BY *, CC BY-SA *);
  anything else hidden, including GFDL-only, NC, ND and fair use. A free picture whose `Restrictions` field is set
  (personality rights, trademark) is shown with a "Check: <restriction>" badge. The BY-SA flag is information for
  The user and the credits file; nothing reads it automatically.
- **Credits file:** lists only the chosen picture of each item. Columns: File, Item, Where, Title, Author, Licence,
  Licence link, Commons page, Credit line, BY-SA. Studio writes its table between `<!-- studio:archive -->` markers
  and keeps anything else in the file; the old file is copied aside at most once a day.
- **Hand-over file:** the same: Studio's section between markers, rewritten from state; anything the user or Claude
  wrote outside the markers is kept.
- **Links tab with no film open:** "Open a film's review from Films." Links open in the user's browser the way Probe's
  Get it links do; it needs no network to show.

## Constraints
- Studio stays the existing artifact; no new capabilities. No credits spent.
- Never overwrite or delete; earlier files moved aside.
- No personal details in requests to Wikimedia.

## Calls I made (the user to check)
- Up to 8 results per search; small pictures shown with a "use as a card" badge rather than hidden.
- Pictures without a free licence are not shown at all.
- Huge originals and TIFFs saved as a 4,000 px JPEG.
- The Links tab sits in the top bar beside Review and follows the open film.

## Left to the builder
- Layout of the rows, thumbnails and the Links tab, within Studio's look.
