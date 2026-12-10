# PC Monitor Stage 3 (Drivers Page) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A third page, "Drivers", that says in plain words whether any driver is giving trouble, stays quiet when none is, and keeps 30 days of history.

**Architecture:** Every rule on the page (sorting devices into parts, matching log entries to parts, recent against earlier, crash de-duplication, wording, verdict) lives in `PcMonitor.Core`, test-first, fed by plain facts behind a new `IDriverFacts` interface. `PcMonitor.SystemHealth` implements it with thin Windows calls (WMI, the event-log API, a folder listing). `PcMonitor.App` adds the page and a `DriversFeed` that reads the facts on its own 5-minute loop, so nothing here can delay the 2-second refresh or the Cores page's one-minute checks.

**Tech Stack:** C# / .NET 10, WPF, xUnit. No new packages: `System.Management` and `System.Diagnostics.EventLog` are already referenced by SystemHealth.

**Spec:** `docs/superpowers/specs/2026-12-06-pc-monitor-drivers-page-design.md`. Earlier specs in the same folder.

**Branch:** `stage-3` (already created from `main`, holds the spec). Test command for every task: `dotnet test -c Release -v q` from the repository root (287 tests pass on `main`).

## Global Constraints

- Read-only: nothing is installed, updated, rolled back, disabled or changed.
- Nothing on this page raises a Windows notification. The tray icon, its tooltip and the window's top-right status line stay about temperatures only. The Drivers tab carries a dot when the verdict is amber or red.
- "Recent" is the last 7 days (`time >= now − 7 days`); "earlier" is before that and within 30 days. Only recent trouble, and device faults present now, colour a row or the verdict.
- Warning-level entries never colour anything, with one exception: `Display` event 4101 counts as an error.
- Entries that are not from a driver never appear, except: `Display` 4101, `Microsoft-Windows-Kernel-Power` 41, `Microsoft-Windows-WER-SystemErrorReporting` 1001, WHEA-Logger, and `Service Control Manager` 7026 (under "Show everything" only, never colouring).
- A logged drive number or device path is never turned into a drive name.
- What cannot be read shows "not available" and is grey, never green. Trouble that was found still shows when another source could not be read.
- Source and service names are compared ignoring case.
- Dates and numbers use `en-GB`: "4 Dec 23:11", "17 Nov", "21 Nov 2026", "1,176".
- The checks run at start, then every 5 minutes, off the 2-second path. No refresh button.
- No type may be named `Core`.

## Decisions this plan makes beyond the spec

- **Headline words.** The verdict's first line is "No driver trouble" (green), "Worth a look" (amber), "Needs attention" (red), "Checking…" or "Could not check everything" (grey). The spec's sentence ("3 things worth a look", "Windows crashed 2 days ago") is the second line (`Verdict.Detail`).
- **"N days ago" counts calendar days**: same date "today", the day before "yesterday", otherwise "N days ago". A time in the future reads "today".
- **Trouble found beats could-not-check, row by row**: a row is grey only when nothing was found for it and one of its sources was unreadable.
- **A crash 8–30 days old** reads "none in the last 7 days" with a grey "Earlier: 1 crash on 17 Nov".
- **Which graphics card is named** when several have maker drivers: the one whose provider contains "NVIDIA", else the first by name. (The Temperatures page shows the NVIDIA card; this PC only.)
- **Virtual device** = instance ID starting `ROOT\` or `SWD\`. **Maker driver** = provider present and not starting "Microsoft".
- **Hardware errors need their level**: `HardwareErrorEvent` gains `int Level = 3`. For "Other hardware errors", level 1–2 is serious, 3 is corrected, anything else is ignored.
- **The log reader keeps Windows' message only for the newest entry of each source and event**, and stops at 100,000 entries, so a runaway burst cannot stall the check.
- **The existing `--demo-problem` flag** also drives this page's problem sample; no new flag.

## Review Focus

1. **A device Windows knows almost nothing about** (no class, no name, no driver service — the usual "unknown device, no driver installed"): it lands in Other as "Unknown device" with its fault line; nothing crashes. → Task 2, `Build_UnknownDeviceWithNoDriver_IsAnAmberOtherRow`.
2. **Source names differ in case** between the log and the driver list (`Disk`/`disk`, `volsnap`/`Volsnap`): still matched. → Task 1, `PartOfSource_IgnoresCase`; Task 4, `Notes_SourceCaseDiffers_StillListed`.
3. **One source unreadable at a time** (device list, log, dump folder, WHEA reader): only the rows that need it go grey, the verdict is grey not green, and trouble found elsewhere still shows. → Task 2, `Build_LogUnavailable_GreyButFaultsStillShow`; Task 3, `Build_DumpsUnavailable_*`; Task 5, `Decide_AnyGreyRow_IsGreyNotGreen`.
4. **A burst of thousands of entries, or entries dated in the future** (clock change): one line with a separated count; no negative "days ago". → Task 2, `Sort_AThousandEntries_IsOneGroup`; Task 1, `Ago_FutureTime_IsToday`.
5. **The same crash recorded three ways**, and a `Kernel-Power` 41 that carries a bugcheck code: counted once, as a crash and not also as a shutdown. → Task 3, `Crashes_SameCrashThreeWays_CountsOnce`, `Build_PowerEventWithBugcheck_IsACrashNotAShutdown`.

Also pinned: an entry exactly 7 days old is recent (Task 1); a driver serving two parts belongs to the first (Task 1); `Display` 4101 at warning level colours Graphics (Task 2); 7026 never colours (Task 5).

## File Structure

```
src/PcMonitor.Core/
  DriversModel.cs       Part, DeviceFact, LogEntry, DriverFacts, DriverRow, MinorNote, DriversFrame
  DriverFactsSource.cs  IDriverFacts, DriverFactsGatherer
  PartMap.cs            device class -> part, driver service -> part, virtual / maker tests
  DriversText.cs        DriverWindow (7/30 days) and all en-GB wording for the page
  DriverTrouble.cs      TroubleKind, Trouble, the ignore-list, DriverTrouble.Sort
  PartRows.cs           the five part rows
  WindowsRows.cs        crashes, unexpected shutdowns, other hardware errors
  ShowEverything.cs     minor notes and the main-drivers list
  DriversVerdict.cs     the verdict
  DriversEngine.cs      DriverFacts -> DriversFrame, never throws
  SampleDriverFacts.cs  canned IDriverFacts for --demo, --demo-problem and tests
  ProcessorErrors.cs    (modify) HardwareErrorEvent.Level, IsProcessorEvent
src/PcMonitor.SystemHealth/
  WindowsDriverFacts.cs, DeviceList.cs, SystemLog.cs, CrashDumps.cs (new); WheaLog.cs (modify)
src/PcMonitor.App/
  DriversFeed.cs, DriversViewModel.cs (new)
  MainViewModel.cs, MainWindow.xaml, App.xaml.cs, DumpCommand.cs, PcMonitor.App.csproj (modify)
tests/PcMonitor.Core.Tests/
  DriverSnap.cs + one test file per new Core file
README.md (modify)
```

---

### Task 1: Model, facts interface, part map, dates

**Files:**
- Create: `src/PcMonitor.Core/DriversModel.cs`, `DriverFactsSource.cs`, `PartMap.cs`, `DriversText.cs`
- Modify: `src/PcMonitor.Core/ProcessorErrors.cs`, `src/PcMonitor.SystemHealth/WheaLog.cs`
- Test: `tests/PcMonitor.Core.Tests/DriverSnap.cs`, `PartMapTests.cs`, `DriversTextTests.cs`, `DriverFactsGathererTests.cs`

**Interfaces — Produces:**

```csharp
public enum Part { Graphics, Drives, Network, Sound, Other }

public sealed record DeviceFact(string Name, string DeviceClass, string? Service, int ProblemCode, string InstanceId,
    string? Provider = null, string? Version = null, DateOnly? DriverDate = null, bool? Signed = null);

/// Level uses Windows' numbers: 1 critical, 2 error, 3 warning, 4 information.
public sealed record LogEntry(DateTimeOffset Time, string Source, int EventId, int Level,
    string? Message = null, int? BugcheckCode = null);

/// Any list is null when it could not be read.
public sealed record DriverFacts(IReadOnlyList<DeviceFact>? Devices, IReadOnlyList<string>? DriverServices,
    IReadOnlyList<LogEntry>? Log, IReadOnlyList<DateTimeOffset>? CrashDumps,
    IReadOnlyList<HardwareErrorEvent>? HardwareErrors, DateTimeOffset CheckedAt);

/// Level None is grey. Lines are normal text, Quiet is grey text. Sentence is what the verdict says when this is the only coloured row.
public sealed record DriverRow(string Title, Level Level, string? Device, IReadOnlyList<string> Lines,
    string? Advice, IReadOnlyList<string> Quiet, string? Sentence);
public sealed record MinorNote(string Text, string? Message);
public sealed record DriversFrame(Verdict Verdict, IReadOnlyList<DriverRow> Parts, IReadOnlyList<DriverRow> Windows,
    IReadOnlyList<MinorNote> Notes, IReadOnlyList<string> MainDrivers, string CheckedText);

public interface IDriverFacts
{
    IReadOnlyList<DeviceFact> ReadDevices();                       // present devices only
    IReadOnlyList<string> ReadDriverServices();                    // installed kernel driver service names
    IReadOnlyList<LogEntry> ReadSystemLog(DateTimeOffset since);   // warning or worse, plus SCM 7026 at any level
    IReadOnlyList<DateTimeOffset> ReadCrashDumps();                // every dump file's time, any age
}
public static class DriverFactsGatherer
{
    // Each read fails on its own (null). since = now − DriverWindow.HistoryDays. CheckedAt = now.
    public static DriverFacts Read(IDriverFacts drivers, ISystemFacts system, DateTimeOffset now, Action<Exception>? report = null);
}

public sealed class PartMap
{
    public static PartMap From(IReadOnlyList<DeviceFact> devices);
    public static Part PartOfClass(string? deviceClass);   // spec table; unknown, empty or null -> Other
    public Part? PartOfSource(string source);              // null: no present device uses a driver of that name
    public static bool IsVirtual(DeviceFact d);            // InstanceId starts ROOT\ or SWD\
    public static bool IsMakerDriver(DeviceFact d);        // Provider not blank and not starting "Microsoft"
}

public static class DriverWindow
{
    public const int RecentDays = 7, HistoryDays = 30;
    public static bool IsRecent(DateTimeOffset time, DateTimeOffset now);    // time >= now − 7 days (future counts)
    public static bool IsEarlier(DateTimeOffset time, DateTimeOffset now);   // now − 30 days <= time < now − 7 days
}
public static class DriversText   // this task: dates only; later tasks add wording
{
    public const string NotAvailable = "not available";
    public static string When(DateTimeOffset t);      // "4 Dec 23:11"
    public static string Day(DateTimeOffset t);       // "4 Dec"
    public static string LongDay(DateOnly d);         // "21 Nov 2026"
    public static string Ago(DateTimeOffset t, DateTimeOffset now);          // "today" / "yesterday" / "2 days ago"
    public static string Span(DateTimeOffset first, DateTimeOffset last);    // "on 17 Nov" / "between 14 and 20 Nov" / "between 28 Nov and 3 Dec"
    public static string Count(int n);                // "1,176"
}

// ProcessorErrors.cs
public sealed record HardwareErrorEvent(DateTimeOffset Time, int EventId, int? ApicId, int Level = 3);
public static bool ProcessorErrors.IsProcessorEvent(int eventId);   // 18, 19, 20, 21, 28, 29
```

- [ ] **Step 1: Write `DriverSnap.cs` (test helper) and the failing tests**

`DriverSnap`: `Now = new DateTimeOffset(2026, 12, 6, 12, 40, 0, TimeSpan.Zero)`; `At(month, day, hour = 12, minute = 0)` in 2026 at zero offset; `Device(name, cls, service, code = 0, id = @"PCI\X", provider = "Microsoft", version = null, date = null, signed = true)`; `Error(source, id, time)` (level 2), `Warning(source, id, time)` (level 3); `Whitebox()` returning these devices:

| Name | Class | Service | Instance ID | Provider | Version | Date |
|---|---|---|---|---|---|---|
| NVIDIA GeForce RTX 4060 Ti | Display | nvlddmkm | `PCI\VEN_10DE` | NVIDIA | 32.0.16.2140 | 2026-11-21 |
| AMD Radeon(TM) Graphics | Display | amduw23g | `PCI\VEN_1002` | Advanced Micro Devices, Inc. | 32.0.21044.64 | 2026-11-22 |
| Lexar SSD NM790 4TB | DiskDrive | disk | `SCSI\DISK` | Microsoft | | |
| USB DISK 3.0 USB Device | CDROM | cdrom | `USBSTOR\CDROM` | Microsoft | | |
| Standard NVM Express Controller | SCSIAdapter | stornvme | `PCI\VEN_NVME` | Microsoft | | |
| Intel(R) Ethernet Controller I226-V | Net | e2fnexpress | `PCI\VEN_8086` | Intel | 2.1.5.7 | 2025-03-09 |
| Realtek Gaming 5GbE Family Controller | Net | rt26cx21 | `PCI\VEN_10EC` | Realtek | 1126.21.901.2024 | 2024-03-09 |
| TAP-NordVPN Windows Adapter V9 | Net | tapnordvpn | `ROOT\NET\0000` | TAP-NordVPN Windows Provider V9 | 9.24.2.601 | 2019-09-27 |
| Realtek USB Audio | MEDIA | RtkUsbAD_2433 | `USB\VID_0B05` | Realtek Semiconductor Corp. | 6.4.0.2433 | 2024-11-05 |
| USB xHCI Compliant Host Controller | USB | USBXHCI | `PCI\VEN_1022` | Microsoft | | |

and `Facts(devices, services, log, dumps, hardware)` with defaults `Whitebox()`, `["disk","cdrom","stornvme","nvlddmkm","amduw23g","e2fnexpress","rt26cx21","tapnordvpn","RtkUsbAD_2433","USBXHCI","Tcpip","Volsnap"]`, `[]`, `[]`, `[]`, `CheckedAt = Now`; a `Missing` marker lets a test pass null for any one list.

```csharp
// PartMapTests
[Theory] [InlineData("Display", Part.Graphics)] [InlineData("Monitor", Part.Graphics)] [InlineData("DiskDrive", Part.Drives)]
[InlineData("CDROM", Part.Drives)] [InlineData("SCSIAdapter", Part.Drives)] [InlineData("HDC", Part.Drives)] [InlineData("Volume", Part.Drives)]
[InlineData("Net", Part.Network)] [InlineData("Bluetooth", Part.Network)] [InlineData("MEDIA", Part.Sound)]
[InlineData("AudioEndpoint", Part.Sound)] [InlineData("AudioProcessingObject", Part.Sound)]
[InlineData("USB", Part.Other)] [InlineData("", Part.Other)] [InlineData(null, Part.Other)] [InlineData("display", Part.Graphics)]
public void PartOfClass_FollowsTheTable(string? cls, Part expected)

PartOfSource_FindsTheDriversPart:      map.PartOfSource("nvlddmkm") == Part.Graphics; ("cdrom") == Part.Drives; ("e2fnexpress") == Part.Network
PartOfSource_IgnoresCase:              map.PartOfSource("DISK") == Part.Drives
PartOfSource_NotADeviceDriver_IsNull:  map.PartOfSource("Tcpip") is null; map.PartOfSource("") is null
PartOfSource_DriverServingTwoParts_TakesTheFirst:   devices of class USB and Display both with service "shared" -> Part.Graphics
IsVirtual_RootAndSwdOnly:              true for @"ROOT\NET\0000", @"swd\wireguard"; false for @"PCI\VEN_8086"
IsMakerDriver_NotMicrosoftNotBlank:    false for "Microsoft", "microsoft corporation", null, " "; true for "NVIDIA"

// DriversTextTests
When/Day/LongDay:    "4 Dec 23:11", "4 Dec", "21 Nov 2026"
Ago_Today/Yesterday/Days:   At(12,6,1) -> "today"; At(12,5,22,19) -> "yesterday"; At(12,4,23,11) -> "2 days ago"
Ago_FutureTime_IsToday:     At(12,9) -> "today"
Span:   same day -> "on 17 Nov"; At(11,14)..At(11,20) -> "between 14 and 20 Nov"; At(11,28)..At(12,3) -> "between 28 Nov and 3 Dec"
Count:  1176 -> "1,176"
IsRecent_ExactlySevenDaysOld_IsRecent:   IsRecent(Now.AddDays(-7), Now) && !IsEarlier(Now.AddDays(-7), Now)
IsEarlier_Bounds:   IsEarlier(Now.AddDays(-7).AddSeconds(-1), Now); IsEarlier(Now.AddDays(-30), Now); !IsEarlier(Now.AddDays(-30).AddSeconds(-1), Now)

// DriverFactsGathererTests (a fake IDriverFacts whose members can each be told to throw; SampleSystemFacts for ISystemFacts)
Read_AllFine_FillsEveryList_AndAsksForThirtyDays:   since passed to ReadSystemLog == Now.AddDays(-30); CheckedAt == Now
Read_OneReaderThrows_OnlyThatListIsNull:   [Theory] over the four IDriverFacts members and ReadHardwareErrors; the exception is reported once
// ProcessorErrorsTests (add)
IsProcessorEvent_OnlyTheSixIds:   true for 18,19,20,21,28,29; false for 17, 47, 1
```

- [ ] **Step 2: Run the tests; expected: do not compile (types missing)**
- [ ] **Step 3: Implement the files above.** `WheaLog.Read` passes `record.Level ?? 3` as the event's level. `ProcessorErrors.Summarise` keeps its behaviour and uses `IsProcessorEvent`-backed sets.
- [ ] **Step 4: Run `dotnet test -c Release -v q`; expected: all pass**
- [ ] **Step 5: Commit** — `Drivers page: model, facts interface, part map`

---

### Task 2: Driver trouble and the five part rows

**Files:**
- Create: `src/PcMonitor.Core/DriverTrouble.cs`, `PartRows.cs`; extend `DriversText.cs`
- Test: `tests/PcMonitor.Core.Tests/DriverTroubleTests.cs`, `PartRowsTests.cs`

**Interfaces:**
- Consumes: Task 1.
- Produces:

```csharp
public enum TroubleKind { DriverErrors, BadBlocks, DriveCommunication }
public sealed record Trouble(Part Part, TroubleKind Kind, int RecentCount, DateTimeOffset? RecentLatest,
    int EarlierCount, DateTimeOffset? EarlierFirst, DateTimeOffset? EarlierLast);
public static class DriverTrouble
{
    public static readonly IReadOnlyList<(string Source, int EventId)> Ignored = [];   // harmless error-level entries; one line each
    public static bool Counts(LogEntry e, PartMap map, out Part part, out TroubleKind kind);
    public static IReadOnlyList<Trouble> Sort(IReadOnlyList<LogEntry> log, PartMap map, DateTimeOffset now);  // one per part and kind, part then kind order
}
public static class PartRows
{
    public static IReadOnlyList<DriverRow> Build(DriverFacts facts, DateTimeOffset now);   // always five, in Part order
}
```

Rules for `Counts`: `Display` 4101 at any level → Graphics, `DriverErrors`. Otherwise the entry counts when its level is 1 or 2, `map.PartOfSource(Source)` is a part, and it is not in `Ignored`. Kind: `disk` or `cdrom` 7 → `BadBlocks`; `disk` 11, 51, 153 or `stornvme`/`storahci` 11, 129 → `DriveCommunication`; else `DriverErrors`.

Wording (add to `DriversText`; exact strings):

| What | Text |
|---|---|
| kind names | "Driver errors", "Bad-block errors", "Drive communication errors" |
| recent line | `"{kind}: {Count(n)}, latest {When(latest)}"` |
| earlier line | `"Earlier: {Count(n)} {kind in lower case; 'error' when n is 1} {Span(first, last)}"` |
| advice, Graphics `DriverErrors` | "Usually a hiccup in a 3D program. If programs keep closing, reinstalling the newest {maker }driver is the first thing to try." — maker "NVIDIA", "AMD" (provider contains "AMD" or "Advanced Micro Devices") or "Intel", from the row's named device; left out otherwise |
| advice, `BadBlocks` | "Often a USB stick or card on its way out. If nothing was plugged in, back up and check the drives." |
| advice, `DriveCommunication` | "Can be a loose cable or a failing drive. If it keeps happening, back up." |
| advice, other `DriverErrors` | "If something is misbehaving, this driver is the first place to look. Otherwise nothing to do." |
| sentence, trouble | `"{subject} logged {an error / errors} {Ago(latest)}"`; subjects: "The graphics driver", "A drive", "A network driver", "A sound driver", "A device driver" |
| fault line | `"Windows reports a problem with {name}: {reason}"`; reasons 10 "it cannot start", 28 "no driver is installed", 31 and 43 "it stopped after reporting a problem", 39 "its driver is missing or damaged", 52 "its driver is not signed", else "problem code {n}" |
| fault sentence | `"Windows reports a problem with {name}"` |
| switched off (code 22, quiet) | `"{name} is switched off"` |
| unsigned line / sentence | `"The driver for {name} is not signed."` / `"The driver for {name} is not signed"` |
| nothing to say | "No errors"; for Other "No errors · all devices working" |
| blank device name | "Unknown device" |

Rules for a row: `Device` is `"{DisplayText.TidyModel(name)} · driver dated {LongDay(date)}"` (name alone without a date) for the part's one maker-driven, non-virtual device; none when there are several, except Graphics (NVIDIA first, else first by name). `Lines`: fault lines, then recent trouble lines in kind order, then unsigned lines (Graphics, Network and Sound maker drivers with `Signed == false`); "No errors" when empty. `Quiet`: earlier lines, then switched-off lines. `Advice`: for the first kind with recent trouble; null otherwise. `Sentence`: the first of fault, trouble, unsigned. `Level`: Amber when there is a fault (code not 0 and not 22), recent trouble or an unsigned line; else None with `Lines == ["not available"]` when `facts.Log` is null; else Green. When `facts.Devices` is null all five rows are None with "not available" and no other content.

- [ ] **Step 1: Write the failing tests**

```csharp
// DriverTroubleTests — map = PartMap.From(DriverSnap.Whitebox())
Sort_GraphicsErrors_SplitRecentAndEarlier:
    nvlddmkm 153 errors at At(11,20), At(11,23), At(11,27), At(11,27,13), At(11,28), At(12,3), At(12,4,9), At(12,4,20), At(12,4,23,11)
    -> one Trouble(Graphics, DriverErrors, 4, At(12,4,23,11), 5, At(11,20), At(11,28))
Sort_AThousandEntries_IsOneGroup:   1,176 disk 7 errors on 17 Nov + 2 cdrom 7 errors on 5 Dec -> one Trouble(Drives, BadBlocks, 2, At(12,5,22,19), 1176, ...)
Sort_WarningsNeverCount:            Warning("e2fnexpress", 27, ...) -> empty
Sort_Display4101AtWarningLevel_CountsForGraphics
Sort_SourceThatIsNotADevicesDriver_IsLeftOut:   Error("Volsnap", 25, ...), Error("Service Control Manager", 7000, ...) -> empty
Sort_OlderThanThirtyDays_IsLeftOut
Sort_DriveCommunicationKinds:       disk 153, stornvme 129 -> DriveCommunication; stornvme 500 -> DriverErrors
Counts_IgnoreListIsEmptyToStart:    Assert.Empty(DriverTrouble.Ignored)

// PartRowsTests — rows = PartRows.Build(DriverSnap.Facts(log: ...), DriverSnap.Now)
Build_Graphics_MatchesTheSpecSketch:
    Title "Graphics", Level.Amber, Device "RTX 4060 Ti · driver dated 21 Nov 2026",
    Lines ["Driver errors: 4, latest 4 Dec 23:11"], Quiet ["Earlier: 5 driver errors between 20 and 28 Nov"],
    Advice "Usually a hiccup in a 3D program. If programs keep closing, reinstalling the newest NVIDIA driver is the first thing to try.",
    Sentence "The graphics driver logged errors 2 days ago"
Build_Drives_MatchesTheSpecSketch:
    Lines ["Bad-block errors: 2, latest 5 Dec 22:19"], Quiet ["Earlier: 1,176 bad-block errors on 17 Nov"],
    Sentence "A drive logged errors yesterday", Device null; no line contains "Harddisk" or "CdRom"
Build_NothingLogged_FiveGreenRows:   titles Graphics, Drives, Network, Sound, Other; Lines ["No errors"] x4 and ["No errors · all devices working"]; Network Device null (two real adapters)
Build_OnlyEarlierTrouble_IsGreenWithAQuietLine
Build_OneError_SaysAnError:          Sentence "A network driver logged an error today"; Quiet for one earlier error "Earlier: 1 driver error on 17 Nov"
Build_DeviceFault_IsAmberWithReason: code 43 on the Realtek 5GbE -> Level.Amber, Lines[0] "Windows reports a problem with Realtek Gaming 5GbE Family Controller: it stopped after reporting a problem"
Build_UnknownDeviceWithNoDriver_IsAnAmberOtherRow:   Device("", "", null, 28) -> Other: "Windows reports a problem with Unknown device: no driver is installed"
Build_UnknownProblemCode_SaysTheCode:   code 99 -> "...: problem code 99"
Build_SwitchedOffDevice_IsQuietAndGreen:   code 22 -> Level.Green, Quiet ["TAP-NordVPN Windows Adapter V9 is switched off"]
Build_UnsignedMainDriver_IsAmber:    signed false on Realtek USB Audio -> Sound amber, "The driver for Realtek USB Audio is not signed."
Build_LogUnavailable_GreyButFaultsStillShow:   log Missing + one fault under Other -> Other amber; the other four Level.None with ["not available"]
Build_DevicesUnavailable_AllGrey
Build_VirtualAdapterIsNeverNamed:    only the NordVPN adapter has a maker driver -> Network Device null
```

- [ ] **Step 2: Run; expected: do not compile**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run `dotnet test -c Release -v q`; expected: all pass**
- [ ] **Step 5: Commit** — `Drivers page: driver trouble and part rows`

---

### Task 3: The Windows rows

**Files:**
- Create: `src/PcMonitor.Core/WindowsRows.cs`; extend `DriversText.cs`
- Test: `tests/PcMonitor.Core.Tests/WindowsRowsTests.cs`

**Interfaces:**
- Consumes: Task 1.
- Produces:

```csharp
public static class WindowsRows
{
    public const string KernelPower = "Microsoft-Windows-Kernel-Power";
    public const string CrashReport = "Microsoft-Windows-WER-SystemErrorReporting";
    public const int CrashMergeMinutes = 10;
    public static IReadOnlyList<DateTimeOffset> Crashes(IReadOnlyList<LogEntry>? log, IReadOnlyList<DateTimeOffset>? dumps);  // merged, oldest first
    public static IReadOnlyList<DriverRow> Build(DriverFacts facts, DateTimeOffset now);   // crashes, shutdowns, other hardware errors
}
```

Rules. A crash record is a `CrashReport` 1001 entry, a `KernelPower` 41 entry whose `BugcheckCode` is not null and not 0, or a dump time. Sorted oldest first, a record within 10 minutes of the one before it joins that crash. An unexpected shutdown is a `KernelPower` 41 entry with `BugcheckCode` null or 0. Other hardware errors are `facts.HardwareErrors` where `!ProcessorErrors.IsProcessorEvent(EventId)` and `Level` is 1–3 (1–2 serious, 3 corrected).

| Row (Title) | State | Level | Lines | Quiet | Advice / Sentence |
|---|---|---|---|---|---|
| "Blue-screen crashes" | recent crashes | Red | `"{n} in the last 7 days, latest {When}"` | | "A blue screen is usually a driver or failing hardware. If it happens again, note what you were doing." / `"Windows crashed {Ago}"` |
| | none recent, some earlier | Green | "none in the last 7 days" | `"Earlier: {n} crash(es) {Span}"` | |
| | none in 30 days | Green | "none in 30 days", plus `" · last one {LongDay}"` when an older crash is known | | |
| | none recent, log or dumps null | None | "not available" | | |
| "Shut off unexpectedly" | recent | Amber | `"once, {When}"` or `"{n} times, latest {When}"` | earlier, if any | "If the power went or you held the power button, ignore this." / `"The PC shut off unexpectedly {Ago}"` |
| | none recent | Green | "none" | `"Earlier: once {Span}"` or `"Earlier: {n} times {Span}"` | |
| | log null | None | "not available" | | |
| "Other hardware errors" | recent | Red if any serious, else Amber | `"{c} corrected, {s} serious — most recent {Day}"` | earlier, if any | null / "Serious hardware error logged" or `"Hardware errors logged {Ago}"` |
| | none recent | Green | "none" | `"Earlier: {n} hardware error(s) {Span}"` | |
| | list null | None | "not available" | | |

- [ ] **Step 1: Write the failing tests**

```csharp
Crashes_SameCrashThreeWays_CountsOnce:   1001 at At(12,5,9,0), KernelPower 41 bugcheck 0x124 at At(12,5,9,1), dump at At(12,5,9,4) -> one crash
Crashes_ChainWithinTenMinutes_Merges_ElevenApart_DoesNot
Build_NothingAnywhere:     Lines "none in 30 days", "none", "none"; all Green
Build_OnlyOldDumps_SaysLastOne:   dumps 11 Aug 2025, 31 Mar 2026, 24 Jul 2026 -> "none in 30 days · last one 24 Jul 2026"
Build_RecentCrash_IsRed:   "1 in the last 7 days, latest 5 Dec 09:00"; Sentence "Windows crashed yesterday"
Build_CrashThreeWeeksAgo_IsGreenWithEarlier:   "none in the last 7 days"; Quiet ["Earlier: 1 crash on 17 Nov"]
Build_PowerEventWithBugcheck_IsACrashNotAShutdown:   shutdown row Lines ["none"]
Build_OneShutdown_MatchesTheSpecSketch:   KernelPower 41 bugcheck 0 at At(12,4,12,19) -> Amber, ["once, 4 Dec 12:19"], Sentence "The PC shut off unexpectedly 2 days ago"
Build_ThreeShutdowns:      "3 times, latest ..."
Build_ShutdownInSeptember_IsNotShown:   older than 30 days -> ["none"], no Quiet
Build_OtherHardware_CorrectedIsAmber_SeriousIsRed:   HardwareErrorEvent(At(12,3), 17, null, 3) -> Amber "1 corrected, 0 serious — most recent 3 Dec"; adding (At(12,4), 1, null, 2) -> Red, Sentence "Serious hardware error logged"
Build_ProcessorEventsAreNotCountedHere:   event 19 -> "none"
Build_InformationLevelHardwareEvent_IsIgnored:   level 4 -> "none"
Build_DumpsUnavailable_NoCrashFound_IsGrey:   dumps Missing, empty log -> crash row None "not available"; shutdown row still Green
Build_DumpsUnavailable_CrashInLog_IsStillRed
Build_LogUnavailable_CrashAndShutdownRowsGrey_HardwareRowStillGreen
Build_HardwareUnavailable_OnlyThatRowIsGrey
```

- [ ] **Step 2: Run; expected: do not compile**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run `dotnet test -c Release -v q`; expected: all pass**
- [ ] **Step 5: Commit** — `Drivers page: crashes, shutdowns, other hardware errors`

---

### Task 4: Show everything

**Files:**
- Create: `src/PcMonitor.Core/ShowEverything.cs`
- Test: `tests/PcMonitor.Core.Tests/ShowEverythingTests.cs`

**Interfaces:**
- Consumes: Tasks 1–2 (`PartMap`, `DriverTrouble.Counts`, `DriversText`).
- Produces:

```csharp
public static class ShowEverything
{
    public const string StartUpSource = "Service Control Manager";
    public const int StartUpEventId = 7026;
    public static IReadOnlyList<MinorNote> Notes(DriverFacts facts, DateTimeOffset now);
    public static IReadOnlyList<string> MainDrivers(IReadOnlyList<DeviceFact>? devices);
}
```

Rules for `Notes`: entries from the last 30 days whose source is in `facts.DriverServices` and which `DriverTrouble.Counts` rejects, grouped by source and event number, newest group first. Text: `"{group} — {Source} {EventId} · {critical/error/warning} · {Count(n)} in 30 days · latest {When}"`, where group is the part's title or "Windows' own drivers" when `PartOfSource` is null; `Message` is the first line of the newest entry's message, cut to 140 characters, or null. The 7026 entries make one note: `"Drivers Windows did not load at start-up: {names, sorted ignoring case, joined by ', '} — {Count(n)} times, latest {When}"` ("once, {When}" for one), names being the space-separated words of every 7026 entry's `Message`. When `Log`, `Devices` or `DriverServices` is null the list is one note, "not available".

`MainDrivers`: Graphics, Network and Sound devices with maker drivers (virtual ones included), in part then name order: `"{part} — {name} · {provider} · {version} · {LongDay(date)} · {signed ✓ / not signed / signature not known}"`, skipping a missing version or date. Null devices → empty.

- [ ] **Step 1: Write the failing tests**

```csharp
Notes_WarningFromAPartsDriver_IsListedUnderItsPart:
    8 x Warning("e2fnexpress", 27), latest At(12,6,7,28), message "Intel(R) Ethernet Controller I226-V\nNetwork link is disconnected."
    -> Text "Network — e2fnexpress 27 · warning · 8 in 30 days · latest 6 Dec 07:28", Message "Intel(R) Ethernet Controller I226-V"
Notes_WindowsOwnDriver_AtAnyLevel:   Error("Volsnap", 25, ...) -> starts "Windows' own drivers — Volsnap 25 · error"
Notes_CountedTroubleIsNotRepeatedHere:   Error("nvlddmkm", 153, ...) -> empty
Notes_NotFromADriver_NeverListed:    984 x Warning("Microsoft-Windows-DistributedCOM", 10016) -> empty
Notes_SourceCaseDiffers_StillListed: Warning("TCPIP", 4266) with service "Tcpip"
Notes_StartUpDrivers_OneNoteNamingEveryDriver:
    44 entries (source "Service Control Manager", id 7026, level 4, message "dam wesp") + one "dam VfpExt wesp", latest At(12,6,7,28)
    -> "Drivers Windows did not load at start-up: dam, VfpExt, wesp — 45 times, latest 6 Dec 07:28"
Notes_NewestGroupFirst
Notes_LongMessage_IsCutToOneLine
Notes_SourceUnavailable_SaysNotAvailable:   [Theory] log, devices, services Missing
MainDrivers_ListsMakerDriversIncludingVirtual:   five lines for Whitebox; first "Graphics — AMD Radeon(TM) Graphics · Advanced Micro Devices, Inc. · 32.0.21044.64 · 22 Nov 2026 · signed ✓"; includes the NordVPN adapter; excludes every Microsoft-driven device and the USB controller
MainDrivers_MissingBits_AreSkipped_UnknownSignatureSaysSo
```

- [ ] **Step 2: Run; expected: do not compile**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run `dotnet test -c Release -v q`; expected: all pass**
- [ ] **Step 5: Commit** — `Drivers page: show everything`

---

### Task 5: Verdict, engine, sample facts

**Files:**
- Create: `src/PcMonitor.Core/DriversVerdict.cs`, `DriversEngine.cs`, `SampleDriverFacts.cs`
- Test: `tests/PcMonitor.Core.Tests/DriversVerdictTests.cs`, `DriversEngineTests.cs`, `SampleDriverFactsTests.cs`

**Interfaces:**
- Consumes: Tasks 1–4; `Verdict` from `CoresVerdict.cs`.
- Produces:

```csharp
public static class DriversVerdict
{
    public const string NoTrouble = "No driver trouble", WorthALook = "Worth a look", NeedsAttention = "Needs attention",
        Checking = "Checking…", CouldNotCheck = "Could not check everything";
    public static Verdict Decide(IReadOnlyList<DriverRow> parts, IReadOnlyList<DriverRow> windows, bool firstCheckDone);
}
public static class DriversEngine
{
    public static DriversFrame Waiting { get; }   // before the first check: verdict Checking, eight grey rows reading "checking…", CheckedText ""
    public static DriversFrame Build(DriverFacts? facts, DateTimeOffset now, Action<Exception>? report = null);  // null -> Waiting; never throws
}
public sealed class SampleDriverFacts(bool problem = false, DateTimeOffset? now = null) : IDriverFacts;
```

Verdict rules, worst first: any Red row → `(Red, NeedsAttention, first red row's Sentence)`; any Amber rows → `(Amber, WorthALook, the row's Sentence)` for one, `"{n} things worth a look"` for more; not `firstCheckDone` → `(None, Checking, null)`; any None row → `(None, CouldNotCheck, null)`; else `(Green, NoTrouble, null)`. Rows are read parts first, then Windows.

`Build`: rows from `PartRows` and `WindowsRows`, notes and main drivers from `ShowEverything`, `CheckedText = "checked " + CheckedAt.ToString("HH:mm")`. If anything throws: report it and return a frame with verdict `(None, CouldNotCheck, null)`, eight grey "not available" rows (same titles), no notes.

`SampleDriverFacts` (times relative to `now ?? DateTimeOffset.Now`): devices shaped like `DriverSnap.Whitebox()`; calm: no log entries except 7026 ("dam wesp") this morning and one `e2fnexpress` 27 warning, one dump 135 days old. problem adds: `nvlddmkm` 153 errors 2 days ago ×4 and 10–16 days ago ×5; an unknown device (`""`, class `""`, no service, code 28); a 1001 crash entry and a dump, both yesterday.

- [ ] **Step 1: Write the failing tests**

```csharp
// DriversVerdictTests (rows built by hand with the DriverRow record)
Decide_AllGreen_NoTrouble
Decide_OneAmberRow_UsesItsSentence:      (Amber, "Worth a look", "The graphics driver logged errors 2 days ago")
Decide_ThreeAmberRows_CountsThem:        Detail "3 things worth a look"
Decide_RedBeatsAmber_ShowsTheRedSentence: (Red, "Needs attention", "Windows crashed yesterday")
Decide_AnyGreyRow_IsGreyNotGreen:        (None, "Could not check everything", null)
Decide_AmberBeatsGrey
Decide_BeforeFirstCheck_IsChecking

// DriversEngineTests
Build_NullFacts_IsWaiting:   verdict Checking; 5 + 3 rows; no row Green
Build_WhiteboxOnSixthOfDecember_MatchesTheSpec:
    facts = the nine nvlddmkm errors, 1,176 disk 7 + 2 cdrom 7, KernelPower 41 (bugcheck 0) at At(12,4,12,19),
            8 e2fnexpress 27 warnings, Tcpip and Volsnap entries, 45 x 7026, 984 DistributedCOM warnings, dumps 11 Aug 2025 / 31 Mar 2026 / 24 Jul 2026
    -> Verdict (Amber, "Worth a look", "3 things worth a look"); Graphics, Drives, Shut off unexpectedly are Amber, the other five Green;
       crash row "none in 30 days · last one 24 Jul 2026"; CheckedText "checked 12:40";
       no note mentions "DistributedCOM"; one note starts "Drivers Windows did not load at start-up"
Build_StartUpDriversNeverColour:   only 7026 entries -> verdict Green
Build_SomethingThrows_GreyFrameAndAReport:   a DeviceFact list containing null -> verdict CouldNotCheck, eight rows, report called once
// SampleDriverFactsTests
Calm_IsAllGreen:      DriversEngine.Build(gathered, now).Verdict.Level == Level.Green
Problem_ShowsEveryState:   Graphics Amber with a Quiet line; Other Amber naming "Unknown device"; crash row Red; verdict Red "Needs attention"
```

- [ ] **Step 2: Run; expected: do not compile**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run `dotnet test -c Release -v q`; expected: all pass**
- [ ] **Step 5: Commit** — `Drivers page: verdict, engine, sample facts`

---

### Task 6: Windows readers and `--dump`

**Files:**
- Create: `src/PcMonitor.SystemHealth/WindowsDriverFacts.cs`, `DeviceList.cs`, `SystemLog.cs`, `CrashDumps.cs`
- Modify: `src/PcMonitor.App/DumpCommand.cs`, `src/PcMonitor.App/App.xaml.cs` (the `DumpCommand.Run` call only)

**Interfaces:**
- Consumes: `IDriverFacts`, `DriverFactsGatherer`, `DriversEngine`.
- Produces: `public sealed class WindowsDriverFacts : IDriverFacts`; `DumpCommand.Run(string path, Func<ISensorSource> createSource, Limits limits, ISystemFacts facts, IDriverFacts drivers)`.

Readers (no unit tests: they are thin Windows calls, checked on the real PC in Step 3):

- `DeviceList.Read()` — WMI `SELECT Name, PNPClass, Service, ConfigManagerErrorCode, PNPDeviceID FROM Win32_PnPEntity WHERE Present = TRUE`, joined (ignoring case) on `PNPDeviceID` = `DeviceID` with `SELECT DeviceID, DriverProviderName, DriverVersion, DriverDate, IsSigned FROM Win32_PnPSignedDriver`. Null name → "", null class → "".
- `DeviceList.ReadDriverServices()` — WMI `SELECT Name FROM Win32_SystemDriver`.
- `SystemLog.Read(since)` — `EventLogReader` over the System log, newest first, XPath: level 1, 2 or 3 since `since`, or provider `Service Control Manager` with event 7026 since `since`. `Message` is `FormatDescription()` (null if it throws) for the first entry seen of each source and event only; for 7026 it is the event's first property with runs of white space collapsed to one space, on every entry. `BugcheckCode` is read from the `BugcheckCode` data item of `Kernel-Power` 41. Stops after 100,000 entries.
- `CrashDumps.Read()` — last-write times of `*.dmp` in `%SystemRoot%\Minidump`; empty when the folder does not exist.

`--dump` gains, after the Cores lines (each wrapped so a failure writes `drivers\tERROR\t…` and carries on):

```
drivers	facts	devices	<count> (<n> with a problem code)        or "not available"
drivers	facts	driver services	<count>
drivers	facts	log entries	<count>
drivers	facts	crash dumps	<count>: <yyyy-MM-dd HH:mm, …>
drivers	facts	hardware errors	<count>
drivers	verdict	<Level>	<Text>	<Detail>
drivers	row	<Title>	<Level>	<Device>	<Lines joined by " | ">	<Quiet joined by " | ">
drivers	note	<Text>	<Message>
drivers	driver	<main driver line>
drivers	checked	<CheckedText>
```

- [ ] **Step 1: Implement the readers and the dump lines**
- [ ] **Step 2: Run `dotnet test -c Release -v q` and `dotnet build -c Release`; expected: all pass, no warnings**
- [ ] **Step 3: Check against the real PC, without administrator rights**

Run: `src\PcMonitor.App\bin\Release\net10.0-windows\win-x64\PcMonitor.exe --dump <scratchpad>\stage3-dump.txt` and read the `drivers` lines.
Expected (within the 7-day window as it stands on the day): devices about 290 with 0 problem codes; crash dumps 3 (2025-08-11, 2026-03-31, 2026-07-24); Graphics names "RTX 4060 Ti · driver dated 21 Nov 2026" and lists the `nvlddmkm` errors; Drives lists the 2 `cdrom` bad blocks and "Earlier: 1,176 bad-block errors on 17 Nov"; Network, Sound, Other "No errors"; "Shut off unexpectedly" shows 4 Dec 12:19; crash row "none in 30 days · last one 24 Jul 2026"; notes include `e2fnexpress 27`, `Tcpip`, `Volsnap` and the start-up note naming dam and wesp; no line contains "DistributedCOM"; the whole dump takes under 20 seconds.
Any difference is investigated before going on (superpowers:systematic-debugging), and a wrong rule is fixed test-first in Core.

- [ ] **Step 4: Commit** — `Drivers page: Windows readers and dump lines`

---

### Task 7: The page

**Files:**
- Create: `src/PcMonitor.App/DriversFeed.cs`, `DriversViewModel.cs`
- Modify: `src/PcMonitor.App/MainViewModel.cs`, `MainWindow.xaml`, `MainWindow.xaml.cs`, `App.xaml.cs`

**Interfaces:**
- Consumes: `IDriverFacts`, `ISystemFacts`, `DriverFactsGatherer.Read`, `DriversEngine.Build`, `DriversEngine.Waiting`, `SampleDriverFacts`, `WindowsDriverFacts`.
- Produces:

```csharp
internal sealed class DriversFeed : IDisposable
{
    public static readonly TimeSpan SlowInterval = TimeSpan.FromMinutes(5);
    public DriversFeed(IDriverFacts drivers, ISystemFacts system);   // starts its own PollLoop; first check runs at once
    public DriversFrame Current { get; }                             // DriversEngine.Waiting until the first check finishes
}
internal sealed class DriversViewModel : Observable
{
    public void Apply(DriversFrame frame);   // does nothing when given the same frame object again
    // VerdictText, VerdictLevel, VerdictDetail, HasVerdictDetail, Parts, Windows (row view-models updated in place),
    // ShowEverything (bool, never saved), ShowEverythingText ("Show everything" / "Hide everything"), Notes, MainDrivers, CheckedText
}
```

- `MainViewModel`: constructor gains `DriversFeed driversFeed`; `DriversTab = new("Drivers")` added to `Pages`; `IsDriversPage`; `Drivers` view-model; in `Apply`, `Drivers.Apply(_driversFeed.Current)` and `DriversTab.Dot` set exactly as `CoresTab.Dot` is. Nothing else in `Apply` changes: status line, tray and notifications never hear about this page.
- `App.xaml.cs`: `IDriverFacts drivers = IsDemo ? new SampleDriverFacts(plan.DemoProblem) : new WindowsDriverFacts();` and a `DriversFeed` created beside `Cores`, disposed in `OnExit`.
- `MainWindow.xaml`: a Drivers page in the style of the Cores page — verdict card (dot, `VerdictText`, `VerdictDetail`); a "Parts" card with "last 30 days" at its right; a "Windows" card; each row a level dot (✓ for green, as the set-up ticks draw it), title, `Device` in grey, `Lines`, `Advice` in the soft text colour, `Quiet` in grey, all wrapping; a "Show everything" toggle (the existing `FlatButton` style) with `CheckedText` beside it; when open, "Minor notes" and "Main drivers" lists inside a `ScrollViewer` with `MaxHeight="300"`. Automation names: `DriversVerdict` on the verdict text.

- [ ] **Step 1: Implement the feed, view-model, wiring and page**
- [ ] **Step 2: Run `dotnet test -c Release -v q` and `dotnet build -c Release`; expected: all pass, no warnings**
- [ ] **Step 3: Look at it.** With the scratchpad's `demo.ps1`, photograph the Drivers tab in `--demo` (all green, no tab dot) and `--demo-problem` (red verdict "Needs attention", amber Graphics with an "Earlier" line, amber Other naming "Unknown device", red crash row, a dot on the tab), each closed and with "Show everything" open. Check by eye: nothing clipped or cut mid-word, the window fits a 1080-high screen with everything open, the Temperatures and Cores tabs look as before, and the top-right status still reads "All normal" in `--demo-problem`.
- [ ] **Step 4: Commit** — `Drivers page: the page, its feed and tab`

---

### Task 8: README, version, and the real PC

**Files:**
- Modify: `README.md`, `src/PcMonitor.App/PcMonitor.App.csproj` (`<Version>1.2.0</Version>`)

- [ ] **Step 1: README** — a "The Drivers page" section in plain words: what a driver is; the five parts and three Windows rows; a week of colour and a month of history; what amber and red mean; what "Show everything" holds, including the start-up note for dam and wesp being normal; what the page does not do (no update checks, no fixing, no naming of a blue screen's culprit). Remove the "Coming later" entry for this page. Mention the demo flags apply here too.
- [ ] **Step 2: Version 1.2.0; run `dotnet test -c Release -v q`; expected: all pass. Commit** — `Drivers page: README and version 1.2.0`
- [ ] **Step 3: Install on the real PC (one administrator approval, the user at the PC).** A script in the scratchpad, modelled on `verify2-elevated.ps1`, installs with `scripts\install.ps1 -NoPause`, stops unless the exit code is 0 and the version is 1.2.0, takes a `--dump`, opens the app, photographs all three tabs and the Drivers tab with "Show everything" open, records memory and that the app is responding, checks the tray, the Start with Windows task and `error.log`, and closes the window back to the tray. Before asking for the approval, every part of that script that does not need administrator rights is run once non-elevated against the Release build.
- [ ] **Step 4: Compare** the installed page with Task 6 Step 3's expectations and with the spec's "Checking it works" list; confirm the Temperatures and Cores pages, the tray and Start with Windows behave as before.
