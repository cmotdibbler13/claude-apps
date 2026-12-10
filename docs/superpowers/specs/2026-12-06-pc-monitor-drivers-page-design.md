# PC Monitor — Drivers page (Stage 3) design

Date: 2026-12-06
Status: approved by the user, 2026-12-06
Builds on: `2026-12-06-pc-monitor-design.md` (Stage 1) and
`2026-12-06-pc-monitor-cores-page-design.md` (Stage 2), both installed and
working as version 1.1.0.

## Intent

The user asked, at the very start, to know "if any drivers are causing issues".
A driver is the software that lets Windows talk to one part of the PC. Asked
on 2026-12-06 what prompted it, he said: peace of mind on a new build.
Nothing is known to be wrong.

Windows already records driver trouble, but in a log that holds about 2,600
warnings a month on this PC, nearly all harmless. That is the same problem
HWiNFO had: too much to read. The page exists to answer "is any driver
giving trouble?" at a glance, to stay quiet when the answer is no, and to
keep a short history so an old problem reads as old.

## What was found on this PC (2026-12-06)

All read without administrator rights and without changing anything.

- **No device reports a problem.** Every present device has Windows problem
  code 0.
- **System log, last 30 days:** 2,659 entries at warning level or worse. The
  log itself reaches back to 12 Aug 2026.
- **Entries whose source is a kernel driver** (the source name equals the
  name of an installed driver service):

  | Source / event | Level | Count | Latest | What it is |
  |---|---|---|---|---|
  | `disk` 7 | error | 1,176 | 17 Nov 15:01 | "bad block", all within 25 minutes, on `\Device\Harddisk3\DR3`…`DR9` |
  | `nvlddmkm` 153 | error | 9 | 4 Dec 23:11 | NVIDIA graphics driver, "Error occurred on GPUID: 100" |
  | `cdrom` 7 | error | 2 | 5 Dec 22:19 | "bad block" on `\Device\CdRom0`, which today is a USB stick ("USB DISK 3.0", G:) that presents itself as a CD drive |
  | `Volsnap` 25/16/36 | error | 4 | 28 Nov | Windows' shadow-copy driver; backup housekeeping |
  | `Tcpip` 4266/4231 | warning | 23 | 6 Dec | Windows' network stack |
  | `e2fnexpress` 27 | warning | 8 | 6 Dec 07:28 | Intel network adapter "link disconnected", once per start-up |
  | `disk` 158 | warning | 1 | 19 Nov | |

- **Everything else is not from a driver:** `DistributedCOM` 10016 ×984,
  `Service Control Manager` 7000 ×101 (a backup program's service), Windows
  Firewall ×92, and so on. None of it belongs on this page.
- **Crashes:** no blue-screen record (event 1001 from
  `Microsoft-Windows-WER-SystemErrorReporting`) anywhere in the log. Three
  crash-dump files in `C:\Windows\Minidump`, dated 11 Aug 2025, 31 Mar 2026
  and 24 Jul 2026, all before the log begins. The folder can be listed
  without administrator rights.
- **Unexpected shutdowns:** `Microsoft-Windows-Kernel-Power` event 41 on
  23 Sep 2026 and 4 Dec 2026 12:19, both with `BugcheckCode` 0 (the PC went
  off without a blue screen).
- **Which driver serves which kind of device** can be read from Windows:
  each present device has a class and a driver service. On this PC, for
  example: Display → `nvlddmkm` and the AMD graphics driver; DiskDrive →
  `disk`; CDROM → `cdrom`; SCSIAdapter → `stornvme`, `spaceport`; HDC →
  `storahci`; Net → `e2fnexpress`, `rt26cx21`, `qcwlan`, plus VPN adapters;
  MEDIA → `RtkUsbAD_2433`, `NVHDA`, `usbaudio` and others; USB → `USBXHCI`,
  `USBHUB3`, `USBSTOR`.
- **Main drivers are all signed.** NVIDIA RTX 4060 Ti driver 32.0.16.2140,
  dated 21 Nov 2026; Intel I226-V 2.1.5.7; Realtek 5GbE; Qualcomm Wi-Fi;
  Realtek USB Audio.
- The NVIDIA driver's log entries carry no readable message of their own
  (Windows shows them as blank). The page must supply its own wording.
- **Drivers Windows skips at start-up.** `Service Control Manager` event
  7026 ("these boot-start or system-start drivers did not load") is logged
  at every start-up, 45 times in 30 days, always naming `dam` and `wesp`
  (and `VfpExt` once, on 17 Nov). Windows logs it at Information level, and
  `dam` (Desktop Activity Moderator) not loading on a desktop PC is normal.
  Found by the design's reviewer; the first survey looked only at warnings
  and worse.
- No `Display` 4101 entries ("display driver stopped responding and has
  recovered") exist in the log. Windows logs those at Warning level.

## Goals

1. A third page, **Drivers**, beside **Temperatures** and **Cores**.
2. A one-line verdict at the top: "No driver trouble", or what is worth a
   look.
3. **Parts** — one row each for Graphics, Drives, Network, Sound and Other
   devices. Each row says, in plain words, whether that part's drivers have
   logged trouble, and whether Windows reports any of its devices as faulty.
4. **Windows** — three rows: blue-screen crashes, unexpected shutdowns, and
   hardware errors that are not about the processor.
5. **Recent against earlier.** Trouble in the last 7 days colours the row
   and the verdict. Trouble 8–30 days old is listed in grey as "Earlier".
   Older than 30 days is not shown.
6. **A sentence of advice** on a coloured row: what it usually means and
   what to try, including when it can be ignored.
7. **Show everything** — a link, like "Show all sensors" on the
   Temperatures page, that opens the minor notes the page left out and the
   list of main drivers with their versions and dates.

## Non-goals

- No checking whether a newer driver exists. That needs the internet and
  each maker's website. The page shows each main driver's date and leaves
  the judgement to the user.
- No installing, updating, rolling back, disabling or "fixing" anything.
  The app stays read-only.
- No reading inside crash-dump files to name the driver that caused a blue
  screen. The page says a crash happened and when.
- No list of programs that crashed (the Application log). Only the System
  log is read.
- No Windows notifications and no change to the tray icon or its tooltip.
- No history beyond 30 days, no graphs, nothing written to disk.

## Anti-goals

- **A wall of entries.** If the main page ever shows more than a line or
  two per row, it has failed in the same way HWiNFO did.
- **Crying wolf.** Nothing that is not from a driver may reach this page.
  Warnings never colour anything. A fault more than 7 days old never
  colours anything.
- **Saying all is well without having looked.** If the log or the device
  list could not be read, the row says "not available" and the verdict is
  grey, never green — the rule the other two pages follow.
- **Naming the wrong drive.** Windows numbers drives afresh when one is
  plugged in, so "Harddisk3" in a three-week-old entry is not today's
  disk 3. The page never turns a logged drive number into a drive name.
- **Weighing the app down.** The checks here are slower than a sensor read.
  They must never delay the 2-second refresh.

## Constraints

- Same app, same window, same single tray icon. Windows 11, this PC only.
- Read-only.
- The page must open in `--demo` and when the app runs without
  administrator rights. What cannot be read shows "not available".
- Reinstalling needs one administrator approval at the PC, as before.

## Approaches

**A. A short watch-list.** Hand-pick the well-known trouble signs (graphics
driver resets, disk errors, blue screens) and look only for those. Quietest,
and every entry can be explained in plain words. Trade-off: anything not on
the list is invisible, on a page whose whole point is reassurance.

**B. Everything drivers log, minus known noise.** Nothing is missed.
Trade-off: long lists, an ignore-list that needs upkeep for ever, and
entries nobody can explain in plain words. HWiNFO again.

**C. By part, with the rest tucked away — chosen.** The app asks Windows
which driver serves each device, and sorts devices into five parts.
Error-level entries from those drivers count against that part. Warnings,
and entries from Windows' own background drivers that serve no device, sit
behind "Show everything". Crashes and shutdowns get rows of their own.
Trade-off: a driver that logs a harmless error-level entry will colour its
row for a week; the short ignore-list below is there for the ones that turn
up.

The user left the choice of approach to Claude, as in Stages 1 and 2. C was
picked and shown to him with the sketch below on 2026-12-06: it catches
drivers nobody thought to list, and still keeps the main page to one screen.

## The page

On this PC's readings of 2026-12-06 the page would read roughly:

```
 Temperatures    Cores    Drivers •                    ● Worth a look

 3 things worth a look

 Parts                                              last 30 days
 ● Graphics   RTX 4060 Ti · driver dated 21 Nov 2026
              Driver errors: 4, latest 4 Dec 23:11
              Usually a hiccup in a 3D program. If programs keep
              closing, reinstalling the newest NVIDIA driver is the
              first thing to try.
              Earlier: 5 driver errors between 20 and 28 Nov
 ● Drives     Bad-block errors: 2, latest 5 Dec 22:19
              Often a USB stick or card on its way out. If nothing
              was plugged in, back up and check the drives.
              Earlier: 1,176 bad-block errors on 17 Nov
 ✓ Network    No errors
 ✓ Sound      No errors
 ✓ Other      No errors · all devices working

 Windows
 ✓ Blue-screen crashes        none in 30 days · last one 24 Jul 2026
 ● Shut off unexpectedly      once, 4 Dec 12:19
                              If the power went or you held the power
                              button, ignore this.
 ✓ Other hardware errors      none

 ▸ Show everything                                  checked 12:40
```

The first draft of this sketch, shown to the user, had Drives green (the two
bad-block errors of 5 Dec turned up afterwards) and showed all nine
graphics errors on one line; by the 7-day rule four are recent and five
are "Earlier".

### Parts

Each present device is sorted into a part by its Windows device class
(Claude's grouping):

| Part | Device classes |
|---|---|
| Graphics | Display, Monitor |
| Drives | DiskDrive, CDROM, SCSIAdapter, HDC, Volume |
| Network | Net, Bluetooth |
| Sound | MEDIA, AudioEndpoint, AudioProcessingObject |
| Other | every other class |

A driver "belongs" to a part when it is the driver service of at least one
present device in that part. A log entry belongs to a part when its source
name equals, ignoring case, the service name of a driver that belongs to
it. If one driver serves devices in two parts, it belongs to the first of
them in the table's order.

One extra source is mapped by hand because it is not a driver service name:
`Display` event 4101 ("display driver stopped responding and has
recovered") belongs to Graphics. It is also the one named exception to
"warnings never colour anything": Windows logs it as a warning, but it is
the commonest sign of graphics-driver trouble, so it counts exactly as an
error-level entry does, recent and earlier alike. (Claude's call, after the
reviewer's question.)

A part's row shows:

- **Its main device and that driver's date**, where the driver comes from
  the device's maker rather than from Microsoft: "RTX 4060 Ti · driver
  dated 21 Nov 2026". Graphics names the card the Temperatures page shows
  (this PC also has the processor's built-in AMD graphics, which is listed
  under "Show everything"). For the other parts, where there are several
  maker-driven devices (three network adapters), the row names none of
  them and they are listed under "Show everything". Virtual and VPN
  adapters are never named on the main page.
- **Recent trouble** (last 7 days): the count and the time of the latest,
  per kind of entry: "Driver errors: 9, latest 4 Dec 23:11".
- **Advice**: one or two sentences, only when the row is coloured.
- **Earlier** (8–30 days ago), in grey: "Earlier: 1,176 bad-block errors on
  17 Nov". A date when they all fell on one day; "between 14 and 20 Nov"
  otherwise.
- **Device faults**: "Windows reports a problem with *device name*:
  *reason*" for each present device whose problem code is not 0. Code 22
  (switched off by the user) is shown in grey and does not count as a
  fault. Plain reasons are written for the common codes — 10 (cannot
  start), 28 (no driver installed), 31 and 43 (stopped after reporting a
  problem), 39 (driver missing or damaged), 52 (driver not signed) — and
  "problem code N" for the rest.
- When there is nothing to say: "No errors".

### Wording for known entries

Known entries get their own name and advice. Anything else from a part's
driver is shown as "Driver errors" with the generic advice. (Claude's
wording; the builder may tidy it.)

| Entry | Called | Advice |
|---|---|---|
| any error from a Graphics driver, `Display` 4101 | "Driver errors" | "Usually a hiccup in a 3D program. If programs keep closing, reinstalling the newest *maker* driver is the first thing to try." |
| `disk` or `cdrom` 7 | "Bad-block errors" | "Often a USB stick or card on its way out. If nothing was plugged in, back up and check the drives." |
| `disk` 11, 51, 153; `stornvme`/`storahci` 11, 129 | "Drive communication errors" | "Can be a loose cable or a failing drive. If it keeps happening, back up." |
| anything else | "Driver errors" | "If something is misbehaving, this driver is the first place to look. Otherwise nothing to do." |

*maker* is "NVIDIA", "AMD" or "Intel" when the driver's provider says so,
and is left out otherwise.

### Windows rows

- **Blue-screen crashes.** A crash is: a 1001 event from
  `Microsoft-Windows-WER-SystemErrorReporting`; or a `Kernel-Power` 41 event
  whose `BugcheckCode` is not 0; or a file in `C:\Windows\Minidump` (dated
  by its last-write time). Records of the same crash from more than one of
  these, within ten minutes of each other, count once. The row reads "none
  in 30 days", with "· last one 24 Jul 2026" when an older dump file
  exists, or "2 in the last 7 days, latest 4 Dec 12:19".
  Advice when coloured: "A blue screen is usually a driver or failing
  hardware. If it happens again, note what you were doing."
- **Shut off unexpectedly.** `Kernel-Power` 41 events with `BugcheckCode`
  0. Reads "none", or "once, 4 Dec 12:19" / "3 times, latest …". Advice:
  "If the power went or you held the power button, ignore this."
- **Other hardware errors.** The hardware errors Windows logs (source
  `Microsoft-Windows-WHEA-Logger`) that the Cores page does not count:
  every WHEA event that is not one of the processor events 18, 19, 20, 21,
  28, 29. Error-level ones are "serious", the rest "corrected". Reads
  "none" or "N corrected, M serious — most recent 3 Dec".
  The Cores page design left these to this page.
- **Drivers Windows did not load at start-up** (`Service Control Manager`
  event 7026) have no row here. On this PC the event fires at every
  start-up for two harmless drivers, so a row would be amber for ever. It
  is listed under "Show everything" instead and never colours anything.
  (Claude's call, after the reviewer's finding.)

### Recent and earlier

- "Recent" is the last 7 days; "earlier" is 8 to 30 days ago. (Claude's
  call: a week is long enough to notice, short enough that a one-off does
  not sit amber for a month.)
- Only recent trouble, and device faults present now, colour a row or
  count towards the verdict.
- Earlier trouble is listed in grey on its row and never colours anything.

### What is left out, and where it goes

- **Warning-level entries** from any driver never colour anything (the
  one exception is `Display` 4101, above). They are counted under "Show
  everything".
- **Entries from drivers that serve no device** (on this PC `Tcpip`,
  `Volsnap`) go under "Show everything" as "Windows' own drivers", at any
  level.
- **Entries that are not from a driver** are not on the page at all, apart
  from the named ones above: `Display` 4101, `Kernel-Power` 41,
  `WER-SystemErrorReporting` 1001, WHEA-Logger, and `Service Control
  Manager` 7026 (under "Show everything" only).
- **A short ignore-list** for error-level entries known to be harmless,
  kept in one place in Core so adding to it is a one-line change. It starts
  empty. (Claude's call: nothing seen on this PC needs it yet, and an
  ignore-list written from guesswork hides real faults.)

### Show everything

Opens in place, below the rows. Two lists:

1. **Minor notes** — one line per source and event, most recent first:
   source, event number, level, count in 30 days, latest time, and
   Windows' own message for the latest one when it has one (cut to one
   line). This is the only place raw Windows text appears. The start-up
   entry reads "Drivers Windows did not load at start-up: dam, wesp — 45
   times, latest 6 Dec 07:28", naming every driver seen in the 30 days.
2. **Main drivers** — for Graphics, Network and Sound devices whose driver
   is not Microsoft's: device name, driver maker, version, date, and
   "signed ✓" or "not signed". Virtual and VPN adapters are included here.

A main driver that is not signed colours its part's row amber: "The driver
for *device* is not signed."

## The verdict

| State | Shown | Colour |
|---|---|---|
| everything was read; nothing recent; no device fault | "No driver trouble" | green |
| nothing wrong was found, but something could not be read, or the first check has not finished | "Checking…" until the first check finishes, then "Could not check everything" | grey |
| one or more of: recent driver errors on a part; a device fault; an unsigned main driver; a recent unexpected shutdown; recent corrected hardware errors | see below | amber |
| a recent blue-screen crash, or a recent serious hardware error | "Windows crashed N days ago" / "Serious hardware error logged" | red |

Amber wording: with one coloured row, that row in a sentence — "The
graphics driver logged errors 2 days ago", "Windows reports a problem with
*device*", "The PC shut off unexpectedly 2 days ago". With more than one,
"N things worth a look". The worst state wins: red, then amber, then grey,
then green. In red with other rows also coloured, the red sentence is shown.

A row's dot is green (✓), amber or red by the same rules, and grey when its
source could not be read. Amber and red rows are listed before green ones
within their group only if the builder finds that reads better; the order
in the sketch is otherwise fixed.

**The Drivers tab carries a small dot** when the verdict is amber or red.
The tray icon, its tooltip, the window's "All normal" headline and Windows
notifications stay about temperatures only, as decided for the Cores page.
(Claude's call, carried over: driver trouble a week old is not an emergency
by the clock. Put to the user as a question when this design was handed to them;
on 2026-12-06 he chose the tab dot only, over a notification and a tray
tooltip line.)

## How often things refresh

When the app starts, then every 5 minutes. The page shows the time of the
last check ("checked 12:40"). There is no refresh button. The checks run on
their own slow loop and never hold up the 2-second refresh or the Cores
page's one-minute checks.

## Parts of the how that are decided

- Same shape as the Cores page. `PcMonitor.Core` holds the model and every
  rule on this page — sorting devices into parts, matching entries to
  parts, recent against earlier, the known-entry wording, crash
  de-duplication, the verdict and every sentence — with unit tests, written
  test-first. `PcMonitor.SystemHealth` holds the Windows readers.
  `PcMonitor.App` holds the page, a feed with its own slow loop, and the
  tab.
- The readers sit behind an interface defined in Core, with a canned
  implementation for `--demo` and tests. They return plain facts and make
  no judgements: the list of present devices (name, class, driver service,
  problem code, and for signed-driver details: provider, version, date,
  signed); the System-log entries at warning level or worse for the last
  30 days, plus `Service Control Manager` 7026 at any level (time, source,
  event number, level, message, and for `Kernel-Power` 41 the bugcheck
  code, for 7026 the driver names); the installed kernel driver service
  names; the crash-dump file dates.
- A reader that fails yields "not available" for the rows that depend on
  it and never stops the page, the other pages or the tray. Each reader
  fails on its own: an unreadable dump folder does not grey the Parts rows.
- The existing WHEA reader is reused for "Other hardware errors"; the
  processor/other split stays in one place in Core so the two pages can
  never both count, or both miss, an event.
- `--demo` shows an all-green page. `--demo-problem` shows a page with an
  amber Graphics row, an "Earlier" line, a device fault under Other, and a
  red blue-screen row, so every state can be seen and photographed.
  `--demo-hot` shows the same as `--demo`.
- `--dump` gains lines for this page: the facts as read, and the rows and
  verdict as shown, so the real PC can be checked from a text file.
- The README gains a section explaining the page, and "Coming later" loses
  its last entry. The version becomes 1.2.0.

## Left to the builder

- Exact styling, within "small, dark, readable from across the desk" and
  consistent with the other two pages. The window may grow taller on this
  page; "Show everything" may scroll.
- Which Windows interfaces to read from (WMI, the event-log API, SetupAPI),
  provided nothing extra has to be installed and one check finishes in a
  few seconds.
- How the log is queried so that 30 days of entries are not all pulled
  into memory when only a few sources matter — provided "Show everything"
  can still count the minor notes.
- Whether a part's row names one device or several, within "one line".
- The exact phrasing of dates and "N days ago".

## Checking it works

- Unit tests for every rule above, including: an entry exactly 7 days old;
  a burst of a thousand entries; a source that matches no driver; a driver
  serving two parts; a device fault with an unknown code; the same crash
  recorded three ways; each reader unavailable on its own.
- In `--demo` and `--demo-problem`, by eye and screenshot.
- On the real PC after reinstalling, `--dump` and the page should agree
  with what was found on 2026-12-06, as far as the 7-day window still
  covers it: Graphics lists the `nvlddmkm` errors (four recent ones, amber
  until 11 Dec; all nine "Earlier" after that until they age out); Drives lists the `cdrom` bad blocks and, as "Earlier",
  the 1,176 of 17 Nov; Network, Sound and Other read "No errors"; no
  blue-screen crash in 30 days with the last one on 24 Jul 2026; one
  unexpected shutdown on 4 Dec; "Show everything" holds the `Tcpip`,
  `Volsnap` and `e2fnexpress` notes and the start-up entry for `dam` and
  `wesp`, which colours nothing; none of the 984 `DistributedCOM` entries
  appear anywhere.
- The Temperatures and Cores pages, the tray and Start with Windows behave
  exactly as before.
