# PC Monitor Stage 2 (Cores Page) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A second page, "Cores", that says in plain words whether the Ryzen 9 9950X3D is set up properly and behaving as designed, and lets the user watch all 16 cores during a render.

**Architecture:** Every rule on the page (halves, "Now" line, since-opened memory, set-up ticks, error summary, verdict, wording) lives in `PcMonitor.Core`, test-first, fed by two inputs: the processor lines of the `Frame.AllSensors` list the app already produces every 2 seconds, and an `ISystemFacts` interface for what only Windows knows. A new `PcMonitor.SystemHealth` project implements `ISystemFacts` with thin Windows calls. `PcMonitor.App` adds the page and runs the slow facts on their own 60-second loop so they can never delay the 2-second refresh.

**Tech Stack:** C# / .NET 10, WPF, xUnit; new NuGet packages in SystemHealth only: `System.Diagnostics.EventLog`, `System.ServiceProcess.ServiceController`, `System.Management`.

**Spec:** `docs/superpowers/specs/2026-12-06-pc-monitor-cores-page-design.md`. Stage 1 spec: `docs/superpowers/specs/2026-12-06-pc-monitor-design.md`.

**Branch:** create `stage-2` from `main` before Task 1. Test command for every task: `dotnet test -v q` from the repository root (154 tests pass on `main`).

## Global Constraints

- Read-only: the app never changes parking, power plan, affinity or any setting. A failed tick gives one sentence of advice; no "fix it" button.
- Nothing on the Cores page raises a Windows notification, and the tray icon, its tooltip and the window's top-right status line stay about temperatures only.
- Resting cores, a slower cache half, low idle speeds and uneven load never colour anything amber or red.
- What cannot be read shows "not available"; it is never shown as 0 and never counts as a fault.
- Green ("Working as designed") only when every tick and the error log were actually read.
- Speed, load, chiplet temperature and resting refresh every 2 seconds. Set-up ticks and the error log are read at start, then every 60 seconds, never on the 2-second path.
- Since-opened memory is kept while the app runs, whether or not the page is showing; never saved.
- A core is "busy" at 50% load or more; "full load" is 90% or more on any one reading; errors look back 30 days.
- Chiplet temperatures use the existing processor limit (`Settings.Limits.Cpu`, default amber 80 / red 90); a temperature of 0 or below is "not available".
- Number formatting uses `en-GB` everywhere. No history, graphs, logging to disk, or stress test.
- No type may be named `Core` (it would collide with the `PcMonitor.Core` namespace).

## Decisions this plan makes beyond the spec

- **Which Windows events are processor errors** (read from this PC's WHEA-Logger event definitions): serious = IDs 18, 20, 29; corrected = IDs 19, 21, 28. All other WHEA IDs (PCI Express 16/17, memory 22/23/46–49, etc.) are ignored here. Classification is by ID, not by level, because ID 29 is a fatal error logged at warning level.
- **"All cores working"** fires at 87.5% of the cores busy, rounded up (14 of 16), so the rule still makes sense on another chip.
- **"Now" suffix:** the "All cores working" sentence gets ", N resting" only when N > 0 (it never says ", nothing resting"); the "Cache half working, speed half resting" and "not available" sentences get no suffix; no suffix at all when Windows could not say which cores are resting.
- **Verdict order when several apply:** serious errors, then a failed tick, then corrected errors, then grey, then green.
- **A third demo, `--demo-problem`:** Game Mode off and two corrected errors, so the amber verdict, the tab dot and the advice sentence can be seen without changing anything on the real PC.
- **`--dump` also writes the system facts and the Cores verdict,** for checking the Windows readers on the real PC.
- **Windows calls (verified on this PC on 2026-12-06):** resting cores from `GetSystemCpuSetInformation` (works without administrator rights; threads 2k and 2k+1 share a core); Game Bar from `GetPackagesByPackageFamily("Microsoft.XboxGamingOverlay_8wekyb3d8bbwe")` (returned count 1); cores enabled from WMI `Win32_Processor` (16 / 16).

## Review Focus

1. **Windows' resting list is shorter than the chip's threads, or missing** (SMT off, a reader failure): those cores count as awake, nothing crashes, the "Now" line drops its resting suffix. → Task 4, `Update_ParkedListTooShort_TreatsCoresAsAwake`; Task 2, `Describe_ParkingUnknown_NoSuffix`.
2. **Sensors drop out for a while** (sleep/wake, three failed reads blank the frame): cells read "not available", no fault is raised, and the since-opened memory survives. → Task 4, `Update_NoSensors_ShowsNotAvailable_AndKeepsMemory`.
3. **One Windows reader throws** (service query refused, event log unreadable): only that item reads "not available", the verdict goes grey not green, everything else still works. → Task 4, `Slow_OneReaderThrows_OnlyThatItemIsNull`; Task 3, `Decide_UnreadableItem_IsGreyNotGreen`.
4. **The event log holds non-processor hardware errors or old ones** (PCI Express event 17 is common on healthy PCs): they are not counted. → Task 3, `Summarise_IgnoresOtherHardwareAndOldEvents`.
5. **An error names a processor ID that matches no core:** the core is left out of the text, never guessed. → Task 3, `Summarise_UnknownApicId_OmitsCore`.

Also pinned by tests: a chip whose halves have equal cache gets plain "Cores 1–8 / 9–16" halves and "not needed" ticks (Tasks 1, 3); `Core #n (Effective)` clocks are never used as the speed (Task 1); speed present without load, and the reverse, each show what they have (Task 4).

## File Structure

```
src/PcMonitor.Core/
  CoresModel.cs        records: CoreInfo, CpuTopology, CoreReading, CpuReadings, HalfKind, HalfLayout, CoreLayout
  CoreLayout.cs        CoreLayouts.From: which cores form which half, and its title
  CoreReadings.cs      CoreReadings.From: processor sensor lines -> per-core speed and load, chiplet temps
  CoresText.cs         all en-GB wording/number formats for the page
  NowLine.cs           the "Now" sentence
  CoreMemory.cs        since-opened peaks
  SetupChecks.cs       SetupFacts, PowerPlan, CoreCount, TickState, SetupTick, SetupChecks.Evaluate
  ProcessorErrors.cs   HardwareErrorEvent, ErrorSummary, ProcessorErrors.Summarise
  CoresVerdict.cs      Verdict, CoresVerdict.Decide
  SystemFacts.cs       ISystemFacts, SlowFacts, FactsGatherer
  CoresEngine.cs       CoreCell, HalfView, CoresFrame, CoresEngine
  SampleSystemFacts.cs canned ISystemFacts for --demo and tests
  SampleData.cs        (modify) add per-core clocks and loads
  Startup.cs           (modify) --demo-problem
src/PcMonitor.SystemHealth/      (new project)
  WindowsSystemFacts.cs, Topology.cs, CpuSets.cs, SetupReaders.cs, WheaLog.cs
src/PcMonitor.App/
  CoresFeed.cs         owns ISystemFacts + CoresEngine + the 60-second loop
  CoresViewModel.cs    bindable state for the page
  MainViewModel.cs, MainWindow.xaml(.cs), App.xaml.cs, DumpCommand.cs, PcMonitor.App.csproj  (modify)
tests/PcMonitor.Core.Tests/
  CoreSnap.cs + one test file per Core file above
```

---

### Task 1: Halves and per-core readings

**Files:**
- Create: `src/PcMonitor.Core/CoresModel.cs`, `CoreLayout.cs`, `CoreReadings.cs`
- Modify: `src/PcMonitor.Core/SampleData.cs`
- Test: `tests/PcMonitor.Core.Tests/CoreSnap.cs`, `CoreLayoutTests.cs`, `CoreReadingsTests.cs`

**Interfaces:**
- Consumes: `SensorLine(Group, Hardware, Kind, Name, Value, Min, Max)`, `ReadingKind`, `MonitorEngine`, `SampleData.Whitebox(time, hotCpu)`.
- Produces:
```csharp
public sealed record CoreInfo(int Number, IReadOnlyList<int> Threads, long L3Bytes, IReadOnlyList<int> ApicIds); // Number 1-based; Threads 0-based logical processor indexes
public sealed record CpuTopology(IReadOnlyList<CoreInfo> Cores);
public sealed record CoreReading(int Number, double? SpeedMhz, double? LoadPercent);
public sealed record CpuReadings(IReadOnlyList<CoreReading> Cores, double? Ccd1, double? Ccd2);
public enum HalfKind { Cache, Speed, Plain }
public sealed record HalfLayout(HalfKind Kind, string Title, int CcdNumber, IReadOnlyList<int> CoreNumbers);
public sealed record CoreLayout(IReadOnlyList<HalfLayout> Halves, bool HasCacheHalf);
public static class CoreLayouts { public static CoreLayout From(CpuTopology? topology, int coreCountFromSensors); }
public static class CoreReadings { public static CpuReadings From(IReadOnlyList<SensorLine> sensors, CpuTopology? topology); }
```
- Test helpers (in `CoreSnap.cs`, `internal static class CoreSnap`):
  `SensorLine Line(ReadingKind kind, string name, double? value)` (Group `"Processor"`, Hardware `"AMD Ryzen 9 9950X3D"`, Min/Max null);
  `CpuTopology Topology(long firstHalfL3 = 96L << 20, long secondHalfL3 = 32L << 20, int cores = 16)` (core n: Threads `[2(n-1), 2(n-1)+1]`, ApicIds the same numbers; first `cores/2` cores get `firstHalfL3`);
  `IReadOnlyList<SensorLine> SampleLines(bool hot = false)` (runs `SampleData.Whitebox(Snap.T0, hot)` through a `MonitorEngine` with a fixed source and returns `Frame.AllSensors`).

**Rules:**
- `CoreLayouts.From`: cores sorted by `Number`. If the topology has exactly two distinct `L3Bytes` values, the two groups are the halves: larger cache → `HalfKind.Cache`, title `"Cache half (games)"`; smaller → `HalfKind.Speed`, title `"Speed half"`; `HasCacheHalf = true`. Otherwise (null topology → numbers `1..coreCountFromSensors`; one cache size; three or more) split by count into first `ceil(n/2)` and the rest, `HalfKind.Plain`, title `"Cores {min}–{max}"` (en dash), `HasCacheHalf = false`. Halves are ordered by lowest core number; the first gets `CcdNumber = 1`, the second `2`. No cores → no halves.
- `CoreReadings.From`: use only lines with `Group == "Processor"`. Speed of core n = the `Clock` line named exactly `Core #n` (regex `^Core #(\d+)$`; `Core #n (Effective)` is ignored). Load lines are `Load` named `^CPU Core #(\d+)$`, numbered by thread from 1. Core n's threads are `topology` `Threads` (index + 1) when topology is given, else threads `2n−1` and `2n`. Load = mean of the thread loads that have a value; null when none do. Cores listed: `1..N`, N = topology core count, else the highest `Core #n` clock number, else half the highest load number. `Ccd1`/`Ccd2` = `Temperature` lines `CCD1 (Tdie)` / `CCD2 (Tdie)`; a value ≤ 0 is null.
- `SampleData.Whitebox`: add to the processor, for n = 1..16, `Clock` `Core #n` and `Core #n (Effective)`, and for t = 1..32 `Load` `CPU Core #t`. Calm values: core 1 at 4900 MHz with both threads 12%; every other core 3000–3300 MHz with threads 1–4%; Effective clocks 200. When `hotCpu`: cores 1–8 at 5100 MHz, cores 9–16 at 5600 MHz, every thread 97–100%. Existing readings (`CPU Total` 13.8 etc.) are unchanged.

- [ ] **Step 1: Write the failing tests**

```csharp
// CoreLayoutTests
[Fact] public void From_Whitebox_CacheHalfIsCores1To8()
{
    var layout = CoreLayouts.From(CoreSnap.Topology(), 16);
    Assert.True(layout.HasCacheHalf);
    Assert.Equal((HalfKind.Cache, "Cache half (games)", 1), (layout.Halves[0].Kind, layout.Halves[0].Title, layout.Halves[0].CcdNumber));
    Assert.Equal(Enumerable.Range(1, 8), layout.Halves[0].CoreNumbers);
    Assert.Equal((HalfKind.Speed, "Speed half", 2), (layout.Halves[1].Kind, layout.Halves[1].Title, layout.Halves[1].CcdNumber));
    Assert.Equal(Enumerable.Range(9, 8), layout.Halves[1].CoreNumbers);
}
[Fact] public void From_BigCacheOnSecondChiplet_SecondHalfIsTheCacheHalf()   // Topology(32L<<20, 96L<<20): Halves[0].Kind Speed cores 1-8 Ccd 1; Halves[1].Kind Cache
[Fact] public void From_EqualCache_PlainHalvesAndNoCacheHalf()               // Topology(32L<<20, 32L<<20): titles "Cores 1–8", "Cores 9–16", HasCacheHalf false
[Fact] public void From_NoTopology_SplitsTheSensorCoreCount()                // (null, 16) -> plain 1-8 / 9-16; (null, 0) -> Halves empty

// CoreReadingsTests
[Fact] public void From_PairsThreadsIntoCores()
{
    var r = CoreReadings.From([
        CoreSnap.Line(ReadingKind.Clock, "Core #1", 4900), CoreSnap.Line(ReadingKind.Clock, "Core #2", 3200),
        CoreSnap.Line(ReadingKind.Load, "CPU Core #1", 10), CoreSnap.Line(ReadingKind.Load, "CPU Core #2", 30),
        CoreSnap.Line(ReadingKind.Load, "CPU Core #3", 100), CoreSnap.Line(ReadingKind.Load, "CPU Core #4", 0)], null);
    Assert.Equal(new CoreReading(1, 4900, 20), r.Cores[0]);
    Assert.Equal(new CoreReading(2, 3200, 50), r.Cores[1]);
}
[Fact] public void From_IgnoresEffectiveClocks()            // "Core #1" 3600 + "Core #1 (Effective)" 195 -> SpeedMhz 3600
[Fact] public void From_OneThreadMissing_UsesTheOther()     // thread #2 value null -> load = thread #1's value
[Fact] public void From_NoLoadSensors_LoadIsNull_SpeedKept()
[Fact] public void From_NoClocks_SpeedIsNull_LoadKept()     // 4 load lines, no clocks -> 2 cores, SpeedMhz null
[Fact] public void From_IgnoresOtherGroups()                // a "Graphics" line named "Core #1" is not read
[Fact] public void From_UsesTopologyThreads()               // topology core 1 Threads [0], core 2 Threads [1] -> loads map one to one
[Fact] public void From_ChipletTemperatureZeroOrBelow_IsNull()
[Fact] public void From_Sample_SixteenCoresAllWithSpeedAndLoad()   // SampleLines(): 16 cores, none null, Ccd1 57.5, Ccd2 51.4
[Fact] public void From_HotSample_EveryCoreAtFullLoad()            // SampleLines(hot: true): every LoadPercent >= 90
```

- [ ] **Step 2: Run to verify they fail**

Run: `dotnet test -v q`
Expected: build errors naming `CoreLayouts`, `CoreReadings`, `CoreSnap` members (types do not exist yet).

- [ ] **Step 3: Implement the records, `CoreLayouts.From`, `CoreReadings.From`, and the `SampleData` additions** per the Rules above.

- [ ] **Step 4: Run to verify they pass**

Run: `dotnet test -v q`
Expected: all pass, including the 154 existing tests (the extra sample sensors must not break any).

- [ ] **Step 5: Commit** — `git add -A && git commit -m "Cores: halves and per-core readings"`

---

### Task 2: Wording, the "Now" line and since-opened memory

**Files:**
- Create: `src/PcMonitor.Core/CoresText.cs`, `NowLine.cs`, `CoreMemory.cs`
- Test: `tests/PcMonitor.Core.Tests/CoresTextTests.cs`, `NowLineTests.cs`, `CoreMemoryTests.cs`

**Interfaces:**
- Consumes: `CoreReading`, `HalfKind` (Task 1).
- Produces:
```csharp
public static class CoresText   // all en-GB
{
    public static string Speed(double? mhz);            // 4949 -> "4.9 GHz"; null -> "not available"   (one decimal, MidpointRounding.AwayFromZero)
    public static string Load(double? percent);         // 12.4 -> "12%"; null -> "not available"
    public static string Temperature(double? celsius);  // 48.2 -> "48 °C"; null -> "not available"
    public static string FullLoad(int done, int total); // (16,16) -> "All 16 cores have run at full load ✓"; (3,16) -> "3 of 16 cores have run at full load so far"
    public static string TopSpeed(double? mhz);         // 5600 -> "Top speed 5.6 GHz"; null -> "Top speed not available"
    public static string CorePeak(double? mhz, double? load); // (5600,100) -> "highest 5.6 GHz · 100%"; both null -> ""
}
public sealed record CoreState(int Number, HalfKind Half, double? LoadPercent, bool Resting);
public static class NowLine
{
    public const double BusyPercent = 50;
    public static string Describe(IReadOnlyList<CoreState> cores, bool parkingKnown);
}
public sealed class CoreMemory
{
    public const double FullLoadPercent = 90;
    public void Observe(IReadOnlyList<CoreReading> cores);     // nulls are ignored, never lower a peak
    public double? PeakLoad(int core);
    public double? PeakSpeedMhz(int core);
    public bool HasRunAtFullLoad(int core);                    // PeakLoad >= 90
    public double? TopSpeedMhz(IEnumerable<int> cores);        // highest PeakSpeedMhz among them; null when none
}
```

**`NowLine.Describe`, first match wins** (busy = cores with load ≥ 50; resting = cores with `Resting`):
1. no core has a load → `"Core readings are not available"`
2. busy ≥ `ceil(count × 0.875)` → `"All cores working — heavy work such as rendering"`, plus `", N resting"` only when resting > 0 and `parkingKnown`
3. at least one `Speed` core exists, every `Speed` core is resting, and at least one `Cache` core is busy → `"Cache half working, speed half resting — a game or similar"`
4. busy ≥ 1 → `"1 core busy"` / `"N cores busy"` + suffix
5. otherwise `"Light use"` + suffix

Suffix for 4 and 5: `""` when `!parkingKnown`; `", N resting"` when resting > 0; else `", nothing resting"`.

- [ ] **Step 1: Write the failing tests**

```csharp
// NowLineTests — helper: Cores(int busy, int restingSpeed = 0, int restingCache = 0) builds 16 states,
// cores 1-8 Cache, 9-16 Speed; the first `busy` non-resting cores get load 80, others load 2.
[Fact] public void Describe_NoLoads_NotAvailable()            // all LoadPercent null -> "Core readings are not available"
[Fact] public void Describe_FourteenBusy_AllCoresWorking()    // -> "All cores working — heavy work such as rendering"
[Fact] public void Describe_ThirteenBusy_CountsThem()         // -> "13 cores busy, nothing resting"
[Fact] public void Describe_OneBusy_Singular()                // -> "1 core busy, nothing resting"
[Fact] public void Describe_LoadExactlyFifty_IsBusy()         // one core at 50 -> "1 core busy, nothing resting"; at 49.9 -> "Light use, nothing resting"
[Fact] public void Describe_SpeedHalfResting_CacheBusy()      // 8 speed cores resting, 3 cache busy -> "Cache half working, speed half resting — a game or similar"
[Fact] public void Describe_SpeedHalfResting_NothingBusy()    // -> "Light use, 8 resting"
[Fact] public void Describe_SomeResting_AppendsCount()        // 2 busy, 3 resting -> "2 cores busy, 3 resting"
[Fact] public void Describe_ParkingUnknown_NoSuffix()         // parkingKnown false, nothing busy -> "Light use"
[Fact] public void Describe_PlainHalves_NeverSaysCacheHalf()  // all HalfKind.Plain, cores 9-16 resting, 2 busy -> "2 cores busy, 8 resting"

// CoreMemoryTests
[Fact] public void Observe_KeepsTheHighestLoadAndSpeed()      // 40 then 95 then 10 -> PeakLoad 95; speeds 3000, 5600, 3100 -> 5600
[Fact] public void HasRunAtFullLoad_NeedsNinetyOnOneReading() // 89.9 -> false; 90 -> true; stays true after a later 5
[Fact] public void Observe_NullsDoNotEraseAPeak()             // 95 then null -> PeakLoad 95
[Fact] public void TopSpeedMhz_IsPerGroupOfCores()            // core 1 5100, core 9 5600 -> TopSpeedMhz([1..8]) 5100, ([9..16]) 5600, ([3]) null
[Fact] public void UnknownCore_HasNoPeaks()                   // PeakLoad(99) null, HasRunAtFullLoad(99) false

// CoresTextTests — one [Theory] per method with the examples in the Produces block above, plus:
//   Speed(5650) -> "5.7 GHz"; Speed(999) -> "1.0 GHz"; FullLoad(0,16) -> "0 of 16 cores have run at full load so far";
//   CorePeak(5600, null) -> "highest 5.6 GHz"; CorePeak(null, 100) -> "highest 100%"
```

- [ ] **Step 2: Run to verify they fail** — `dotnet test -v q`; expected: build errors for `CoresText`, `NowLine`, `CoreMemory`.
- [ ] **Step 3: Implement the three files.**
- [ ] **Step 4: Run to verify they pass** — `dotnet test -v q`; expected: all pass.
- [ ] **Step 5: Commit** — `git add -A && git commit -m "Cores: wording, Now line, since-opened memory"`

---

### Task 3: Set-up ticks, processor errors and the verdict

**Files:**
- Create: `src/PcMonitor.Core/SetupChecks.cs`, `ProcessorErrors.cs`, `CoresVerdict.cs`
- Test: `tests/PcMonitor.Core.Tests/SetupChecksTests.cs`, `ProcessorErrorsTests.cs`, `CoresVerdictTests.cs`

**Interfaces:**
- Consumes: `CpuTopology`, `CoreInfo.ApicIds` (Task 1); `Level`.
- Produces:
```csharp
public sealed record PowerPlan(string Name, bool IsBalanced);
public sealed record CoreCount(int Enabled, int Total);
public sealed record SetupFacts(bool? OptimiserRunning, bool? GameBarInstalled, bool? GameModeOn, PowerPlan? PowerPlan, CoreCount? CoreCount); // null = could not be read
public enum TickState { Pass, Fail, NotNeeded, Unavailable }
public sealed record SetupTick(string Key, TickState State, string Text, string? Advice);
public static class SetupChecks { public static IReadOnlyList<SetupTick> Evaluate(SetupFacts? facts, bool hasCacheHalf); }

public sealed record HardwareErrorEvent(DateTimeOffset Time, int EventId, int? ApicId);
public sealed record ErrorSummary(bool Available, int Corrected, int Serious, string Text, Level Level);
public static class ProcessorErrors
{
    public const int Days = 30;
    public static ErrorSummary Summarise(IReadOnlyList<HardwareErrorEvent>? events, DateTimeOffset now, CpuTopology? topology);
}

public sealed record Verdict(Level Level, string Text, string? Detail);
public static class CoresVerdict { public static Verdict Decide(IReadOnlyList<SetupTick> ticks, ErrorSummary errors, bool firstCheckDone); }
```

**`SetupChecks.Evaluate`** always returns four ticks, keys in this order. `facts == null` is the same as every fact null.

| Key | Pass | Fail (Text / Advice) | NotNeeded (when `!hasCacheHalf`) | Unavailable |
|---|---|---|---|---|
| `optimiser` | `OptimiserRunning == true` → "AMD cache optimiser running" | false → "AMD cache optimiser not running" / "AMD's cache optimiser is not running. Reinstall the AMD chipset driver." | "AMD cache optimiser not needed" | "AMD cache optimiser: not available" |
| `gamemode` | both true → "Game Mode on" | `GameBarInstalled == false` → "Xbox Game Bar not installed" / "Xbox Game Bar is not installed; games may use the wrong half."; else `GameModeOn == false` → "Game Mode off" / "Turn on Game Mode in Windows Settings › Gaming." | "Game Mode not needed" | either null and neither false → "Game Mode: not available" |
| `power` | `IsBalanced` → "Balanced power plan" | "{Name} power plan" / "Windows is on the {Name} power plan. AMD recommends Balanced for this chip." | never | "Power plan: not available" |
| `cores` | `Enabled >= Total` → "{E} of {T} cores enabled" | same Text / "Only {E} of {T} cores are enabled. Check the BIOS." | never | "Cores enabled: not available" |

NotNeeded wins over everything else for `optimiser` and `gamemode` when `!hasCacheHalf`. `Advice` is null unless the state is Fail.

**`ProcessorErrors.Summarise`:** `events == null` → `(Available: false, 0, 0, "not available", Level.None)`. Otherwise count events with `Time >= now − 30 days` whose `EventId` is serious (18, 20, 29) or corrected (19, 21, 28); every other ID is ignored. None → `"none"`, `Level.Green`. Otherwise Text = `"{C} corrected, {S} serious — most recent {d MMM}"` (en-GB, the event's own offset, e.g. "3 Dec"), followed by `", core {n}"` when the most recent counted event has an `ApicId` found in some `CoreInfo.ApicIds`. Level: `Red` when S > 0, else `Amber`.

**`CoresVerdict.Decide`, first match wins:**
1. `errors.Serious > 0` → `Red`, "1 serious error logged" / "N serious errors logged"
2. any tick `Fail` → `Amber`, "Check set-up", Detail = the first failing tick's Advice
3. `errors.Corrected > 0` → `Amber`, "1 corrected error logged" / "N corrected errors logged"
4. `!firstCheckDone` → `None`, "Checking…"
5. any tick `Unavailable`, or `!errors.Available` → `None`, "Could not check everything"
6. otherwise → `Green`, "Working as designed"

- [ ] **Step 1: Write the failing tests**

```csharp
// SetupChecksTests — Healthy = new SetupFacts(true, true, true, new("Balanced", true), new(16, 16))
[Fact] public void Evaluate_Healthy_FourPassesInOrder()
{
    var ticks = SetupChecks.Evaluate(Healthy, hasCacheHalf: true);
    Assert.Equal(["optimiser", "gamemode", "power", "cores"], ticks.Select(t => t.Key));
    Assert.All(ticks, t => { Assert.Equal(TickState.Pass, t.State); Assert.Null(t.Advice); });
    Assert.Equal(["AMD cache optimiser running", "Game Mode on", "Balanced power plan", "16 of 16 cores enabled"], ticks.Select(t => t.Text));
}
[Fact] public void Evaluate_OptimiserStopped_FailsWithAdvice()   // Text "AMD cache optimiser not running"; Advice "AMD's cache optimiser is not running. Reinstall the AMD chipset driver."
[Fact] public void Evaluate_GameModeOff_FailsWithAdvice()        // "Game Mode off" / "Turn on Game Mode in Windows Settings › Gaming."
[Fact] public void Evaluate_GameBarMissing_FailsEvenIfGameModeUnknown() // GameBarInstalled false, GameModeOn null -> Fail "Xbox Game Bar not installed" / "Xbox Game Bar is not installed; games may use the wrong half."
[Fact] public void Evaluate_HighPerformancePlan_NamesIt()        // new("High performance", false) -> "High performance power plan" / "Windows is on the High performance power plan. AMD recommends Balanced for this chip."
[Fact] public void Evaluate_FewerCoresEnabled_Fails()            // new(8, 16) -> "8 of 16 cores enabled" / "Only 8 of 16 cores are enabled. Check the BIOS."
[Fact] public void Evaluate_NullFacts_AllUnavailable()           // four Unavailable with the "…: not available" texts, Advice null
[Fact] public void Evaluate_GameModeUnreadable_IsUnavailableNotFail() // GameBarInstalled true, GameModeOn null
[Fact] public void Evaluate_NoCacheHalf_OptimiserAndGameModeNotNeeded() // even with OptimiserRunning false and GameModeOn false: NotNeeded, Advice null; power and cores still evaluated

// ProcessorErrorsTests — Now = Snap.T0.AddDays(40); E(daysAgo, id, apic = null)
[Fact] public void Summarise_NullEvents_NotAvailable()
[Fact] public void Summarise_NoEvents_None()                     // Available true, "none", Level.Green
[Fact] public void Summarise_CorrectedOnly_Amber()               // E(2,19), E(9,19) -> Corrected 2, Serious 0, Level.Amber, Text starts "2 corrected, 0 serious — most recent "
[Fact] public void Summarise_AnySerious_Red()                    // E(1,18), E(3,19) -> Level.Red, "1 corrected, 1 serious — …"
[Fact] public void Summarise_Id29IsSerious_Id28And21AreCorrected()
[Fact] public void Summarise_IgnoresOtherHardwareAndOldEvents()  // E(1,17), E(1,47), E(1,1), E(31,19) -> "none"; E(30,19) exactly 30 days back counts
[Fact] public void Summarise_NamesTheCoreOfTheMostRecentEvent()  // E(2,19,apic 22), E(9,19,apic 3), CoreSnap.Topology() -> Text ends ", core 12"
[Fact] public void Summarise_UnknownApicId_OmitsCore()           // apic 999, or topology null, or ApicId null -> Text does not contain "core"
[Fact] public void Summarise_FormatsTheDateInBritishStyle()      // event at 2026-12-03T10:00+00:00 -> Text contains "most recent 3 Dec"

// CoresVerdictTests — Ticks(params TickState[]) builds four ticks, Advice "advice {i}" on Fail; Errors(c, s, available = true)
[Fact] public void Decide_AllReadAndClean_Green()                // (Green, "Working as designed", null)
[Fact] public void Decide_NotNeededTicks_StillGreen()
[Fact] public void Decide_FailedTick_AmberWithItsAdvice()        // second tick fails -> (Amber, "Check set-up", "advice 1")
[Fact] public void Decide_CorrectedErrors_Amber()                // "2 corrected errors logged"; one -> "1 corrected error logged"
[Fact] public void Decide_SeriousErrors_RedBeatsEverything()     // serious 1 + failed tick -> (Red, "1 serious error logged", null)
[Fact] public void Decide_FailedTickBeatsCorrectedErrors()
[Fact] public void Decide_BeforeFirstCheck_Checking()            // firstCheckDone false, all Unavailable, errors unavailable -> (None, "Checking…", null)
[Fact] public void Decide_UnreadableItem_IsGreyNotGreen()        // one Unavailable tick -> (None, "Could not check everything"); errors unavailable with four passes -> the same
[Fact] public void Decide_FailBeatsUnavailable()                 // one Fail + one Unavailable -> Amber "Check set-up"
```

- [ ] **Step 2: Run to verify they fail** — `dotnet test -v q`; expected: build errors for the new types.
- [ ] **Step 3: Implement the three files** per the tables above.
- [ ] **Step 4: Run to verify they pass** — `dotnet test -v q`; expected: all pass.
- [ ] **Step 5: Commit** — `git add -A && git commit -m "Cores: set-up ticks, processor errors, verdict"`

---

### Task 4: System facts interface, the engine, and the demos

**Files:**
- Create: `src/PcMonitor.Core/SystemFacts.cs`, `CoresEngine.cs`, `SampleSystemFacts.cs`
- Modify: `src/PcMonitor.Core/Startup.cs` (`StartupPlan`, `StartupDecision.Decide`)
- Test: `tests/PcMonitor.Core.Tests/FactsGathererTests.cs`, `CoresEngineTests.cs`, `SampleSystemFactsTests.cs`; modify `StartupTests.cs`

**Interfaces:**
- Consumes: everything from Tasks 1–3; `Limit.Classify`.
- Produces:
```csharp
public interface ISystemFacts           // any member may throw; callers go through FactsGatherer
{
    CpuTopology ReadTopology();
    IReadOnlyList<bool> ReadParked();   // index = logical processor number from 0; true = parked
    bool IsOptimiserRunning();
    bool IsGameBarInstalled();
    bool IsGameModeOn();
    PowerPlan ReadPowerPlan();
    CoreCount ReadCoreCount();
    IReadOnlyList<HardwareErrorEvent> ReadHardwareErrors(DateTimeOffset since);
}
public sealed record SlowFacts(SetupFacts Setup, IReadOnlyList<HardwareErrorEvent>? Errors);
public static class FactsGatherer       // never throws; a member that throws becomes null and is passed to report
{
    public static CpuTopology? Topology(ISystemFacts facts, Action<Exception>? report = null);
    public static IReadOnlyList<bool>? Parked(ISystemFacts facts, Action<Exception>? report = null);
    public static SlowFacts Slow(ISystemFacts facts, DateTimeOffset now, Action<Exception>? report = null); // each member guarded on its own; since = now − ProcessorErrors.Days
}

public sealed record CoreCell(int Number, bool Resting, string SpeedText, string LoadText, double? LoadPercent, string PeakText);
public sealed record HalfView(string Title, string TemperatureText, Level TemperatureLevel, string TopSpeedText, IReadOnlyList<CoreCell> Cores);
public sealed record CoresFrame(Verdict Verdict, string NowText, IReadOnlyList<SetupTick> Ticks, IReadOnlyList<HalfView> Halves,
                                string FullLoadText, bool FullLoadComplete, string ErrorsText, Level ErrorsLevel);
public sealed class CoresEngine(CpuTopology? topology, Limit cpuLimit)
{
    public CoresFrame Update(IReadOnlyList<SensorLine> sensors, IReadOnlyList<bool>? parked, SlowFacts? slow, DateTimeOffset now);
}

public sealed class SampleSystemFacts(bool hot = false, bool problem = false) : ISystemFacts
// StartupPlan gains: bool DemoProblem = false
```

**`CoresEngine.Update`:** `CoreReadings.From(sensors, topology)` → `CoreLayouts.From(topology, readings.Cores.Count)` → memory `Observe` (the engine owns one `CoreMemory`) → per core: resting iff `parked` is not null and every one of the core's thread indexes (topology `Threads`, else `2n−2` and `2n−1`) is inside the list and true. `CoreCell`: `SpeedText`/`LoadText` from `CoresText` (a resting core still carries them; the page decides what to show), `PeakText = CoresText.CorePeak(peak speed, peak load)`. `HalfView`: temperature from `Ccd1`/`Ccd2` by the half's `CcdNumber`, `TemperatureLevel = cpuLimit.Classify(temp)`, `TopSpeedText = CoresText.TopSpeed(memory.TopSpeedMhz(half cores))`. `NowText = NowLine.Describe(states, parkingKnown: parked is not null)`. `Ticks = SetupChecks.Evaluate(slow?.Setup, layout.HasCacheHalf)`; errors `= ProcessorErrors.Summarise(slow?.Errors, now, topology)`; `Verdict = CoresVerdict.Decide(ticks, errors, firstCheckDone: slow is not null)`. `FullLoadText = CoresText.FullLoad(cores at full load, core count)`, `FullLoadComplete` = every core has (and there is at least one core); `ErrorsText`/`ErrorsLevel` from the summary. The chiplet temperature never affects the verdict.

**`SampleSystemFacts`:** topology = 16 cores, core n `Threads [2(n−1), 2(n−1)+1]` and the same numbers as `ApicIds`, cores 1–8 `96L << 20`, cores 9–16 `32L << 20`. Parked: 32 entries; calm → only indexes 18 and 19 true (core 10 resting); `hot` → none. Optimiser, Game Bar true; Game Mode true unless `problem`; `PowerPlan("Balanced", true)`; `CoreCount(16, 16)`. Errors: none, unless `problem` → two events: `(since.AddDays(28), 19, ApicId 22)` and `(since.AddDays(21), 19, null)`.

**`StartupDecision.Decide`:** `--demo-problem` → `new StartupPlan(StartupAction.RunDemo, tray, DemoProblem: true)`, checked alongside `--demo-hot` and before plain `--demo`.

- [ ] **Step 1: Write the failing tests**

```csharp
// FactsGathererTests — FakeFacts : ISystemFacts wraps SampleSystemFacts and has a HashSet<string> Throwing of member names
[Fact] public void Slow_AllReadable_CarriesEveryFact()           // Setup == (true, true, true, Balanced, 16/16), Errors empty not null
[Fact] public void Slow_OneReaderThrows_OnlyThatItemIsNull()     // Throwing {"IsGameModeOn"} -> GameModeOn null, the other four set, Errors not null; report called once
[Fact] public void Slow_EventLogThrows_ErrorsNull_SetupIntact()
[Fact] public void Slow_AsksForThirtyDaysBack()                  // fake records `since`; equals now.AddDays(-30)
[Fact] public void Topology_Throws_Null()   [Fact] public void Parked_Throws_Null()

// CoresEngineTests — Engine() = new CoresEngine(CoreSnap.Topology(), new Limit(80, 90));
// Facts(hot, problem) = new SampleSystemFacts(hot, problem); Slow(f) = FactsGatherer.Slow(f, Now)
[Fact] public void Update_Sample_WorkingAsDesigned()
{
    var f = new SampleSystemFacts();
    var frame = Engine().Update(CoreSnap.SampleLines(), f.ReadParked(), FactsGatherer.Slow(f, Now), Now);
    Assert.Equal(new Verdict(Level.Green, "Working as designed", null), frame.Verdict);
    Assert.Equal("Light use, 1 resting", frame.NowText);
    Assert.Equal(["Cache half (games)", "Speed half"], frame.Halves.Select(h => h.Title));
    Assert.All(frame.Halves, h => Assert.Equal(8, h.Cores.Count));
    Assert.Equal("58 °C", frame.Halves[0].TemperatureText);           // CCD1 57.5
    Assert.True(frame.Halves[1].Cores.Single(c => c.Number == 10).Resting);
    Assert.Equal("4.9 GHz", frame.Halves[0].Cores[0].SpeedText);
    Assert.Equal("12%", frame.Halves[0].Cores[0].LoadText);
    Assert.Equal(("0 of 16 cores have run at full load so far", false), (frame.FullLoadText, frame.FullLoadComplete));
    Assert.Equal(("none", Level.Green), (frame.ErrorsText, frame.ErrorsLevel));
}
[Fact] public void Update_BeforeFirstSlowCheck_SaysChecking()             // slow null -> Verdict (None, "Checking…"); ErrorsText "not available"; cells still filled
[Fact] public void Update_HotSample_AllCoresWorking_AndFullLoadComplete() // NowText "All cores working — heavy work such as rendering"; FullLoadText "All 16 cores have run at full load ✓", FullLoadComplete true; Halves[1].TopSpeedText "Top speed 5.6 GHz"
[Fact] public void Update_RemembersFullLoadAfterTheCoresGoQuiet()         // hot lines, then calm lines on the same engine -> still "All 16 …"; PeakText of core 1 "highest 5.1 GHz · …"
[Fact] public void Update_NoSensors_ShowsNotAvailable_AndKeepsMemory()    // hot, then [] -> NowText "Core readings are not available", 16 cells with SpeedText and LoadText "not available", temperature "not available" Level.None, verdict unchanged Green, FullLoadText still "All 16 …"
[Fact] public void Update_ParkedListTooShort_TreatsCoresAsAwake()         // parked = 4 trues -> only cores 1 and 2 resting; parked = [] -> none resting, no exception
[Fact] public void Update_ParkedUnknown_NoRestingAndNoSuffix()            // parked null -> no cell Resting; NowText "Light use"
[Fact] public void Update_SpeedWithoutLoad_AndLoadWithoutSpeed()          // clocks only -> SpeedText set, LoadText "not available"; loads only -> the reverse
[Fact] public void Update_HotChiplet_ColoursItsTemperatureOnly()          // lines with "CCD1 (Tdie)" 85 -> Halves[0].TemperatureLevel Amber; Verdict still Green
[Fact] public void Update_ProblemDemo_AmberWithGameModeAdvice()           // SampleSystemFacts(problem: true) -> Verdict (Amber, "Check set-up", "Turn on Game Mode in Windows Settings › Gaming."); ErrorsText starts "2 corrected, 0 serious — most recent " and ends ", core 12"; ErrorsLevel Amber
[Fact] public void Update_NoTopology_PlainHalvesFromSensorCount()         // new CoresEngine(null, …) -> titles "Cores 1–8", "Cores 9–16"; optimiser and gamemode ticks NotNeeded

// StartupTests
[Fact] public void Decide_DemoProblem_RunsDemoWithProblem()   // ["--demo-problem"] -> Action RunDemo, DemoProblem true, DemoHot false, elevated or not
```

- [ ] **Step 2: Run to verify they fail** — `dotnet test -v q`; expected: build errors for `ISystemFacts`, `FactsGatherer`, `CoresEngine`, `SampleSystemFacts`, `DemoProblem`.
- [ ] **Step 3: Implement** the three new files and the `Startup.cs` change.
- [ ] **Step 4: Run to verify they pass** — `dotnet test -v q`; expected: all pass.
- [ ] **Step 5: Commit** — `git add -A && git commit -m "Cores: system facts interface, engine, demo facts"`

---

### Task 5: The Windows readers (`PcMonitor.SystemHealth`) and `--dump`

Thin adapters over Windows, like `PcMonitor.Hardware`: no unit tests; proved by a dump on this PC (Step 4). All rules they feed are already tested in Core.

**Files:**
- Create: `src/PcMonitor.SystemHealth/PcMonitor.SystemHealth.csproj` (`net10.0-windows`, nullable, implicit usings, project reference to Core), `WindowsSystemFacts.cs`, `Topology.cs`, `CpuSets.cs`, `SetupReaders.cs`, `WheaLog.cs`
- Modify: `PcMonitor.slnx` (add the project under `/src/`), `src/PcMonitor.App/PcMonitor.App.csproj` (project reference), `src/PcMonitor.App/DumpCommand.cs`, `src/PcMonitor.App/App.xaml.cs` (the `Dump` branch only)

**Interfaces:**
- Consumes: `ISystemFacts`, `FactsGatherer`, `CoresEngine`, `CoreLayouts` (Tasks 1–4).
- Produces: `public sealed class WindowsSystemFacts : ISystemFacts` (parameterless constructor; holds no handles); `DumpCommand.Run(string path, Func<ISensorSource> createSource, Limits limits, ISystemFacts facts)`.

**How each member reads Windows** (internal static helpers; each throws on failure — `FactsGatherer` turns that into "not available"):
- `ReadTopology` (`Topology.cs`): `GetLogicalProcessorInformationEx` with `RelationProcessorCore` (one entry per core; its group-0 affinity mask gives the thread indexes; cores numbered from 1 in ascending order of lowest thread) and `RelationCache` (entries with `Level == 3`: `CacheSize` and the mask of threads sharing it → each core's `L3Bytes`). `ApicIds`: for each thread, pin the current thread to it (`SetThreadAffinityMask`, restoring the old mask in `finally`) and read `X86Base.CpuId(0xB, 0).Edx`; if CPUID is unsupported or pinning fails, leave every `ApicIds` empty rather than throw.
- `ReadParked` (`CpuSets.cs`): `GetSystemCpuSetInformation(IntPtr.Zero, 0, out needed, IntPtr.Zero, 0)` then again with a buffer. Entries are variable length: `Size` is the Int32 at offset 0; `LogicalProcessorIndex` is the byte at offset 14; flags are the byte at offset 19 and bit 0 means parked. Result list is indexed by `LogicalProcessorIndex`.
- `IsOptimiserRunning`: `new ServiceController("amd3dvcacheSvc").Status == Running`; a service that does not exist (`InvalidOperationException` whose inner `Win32Exception.NativeErrorCode` is 1060) → `false`; any other failure throws.
- `IsGameBarInstalled`: `GetPackagesByPackageFamily("Microsoft.XboxGamingOverlay_8wekyb3d8bbwe", ref count, IntPtr.Zero, ref length, IntPtr.Zero)`; return code 0 or 122 → `count > 0`; any other code throws.
- `IsGameModeOn`: `HKCU\Software\Microsoft\GameBar`, value `AutoGameModeEnabled`: absent (key or value) or 1 → `true`; 0 → `false`.
- `ReadPowerPlan`: `PowerGetActiveScheme` → GUID; `IsBalanced` = GUID equals `381b4222-f694-41f0-9685-ff5bb260df2e`; `Name` from `PowerReadFriendlyName` (fall back to "Balanced" / "Custom" if the name cannot be read). Free the GUID with `LocalFree`.
- `ReadCoreCount`: WMI `SELECT NumberOfCores, NumberOfEnabledCore FROM Win32_Processor`, summed over processors → `CoreCount(Enabled, Total)`.
- `ReadHardwareErrors(since)` (`WheaLog.cs`): `EventLogReader` over the `System` log with the XPath query `*[System[Provider[@Name='Microsoft-Windows-WHEA-Logger'] and TimeCreated[@SystemTime>='{since:o in UTC}']]]`; each record → `HardwareErrorEvent(TimeCreated, Id, ApicId)` where `ApicId` is the `EventData/Data[@Name='ApicId']` value from `record.ToXml()` when present. Dispose every record.

**`DumpCommand`:** after the existing sensor section append a blank line and these tab-separated lines (reading through `FactsGatherer`, printing `not available` for a null):
```
facts	topology	{N} cores; {size} MB L3: cores {a}-{b}; {size} MB L3: cores {c}-{d}; apic ids for {K} threads
facts	parked	{P} of {T} threads
facts	optimiser running	{True|False}
facts	game bar installed	{True|False}
facts	game mode on	{True|False}
facts	power plan	{Name} (balanced={True|False})
facts	cores enabled	{E} of {T}
facts	hardware errors ({Days} days)	{count}
cores	verdict	{Level}	{Text}	{Detail}
cores	now	{NowText}
cores	half	{Title}	{TemperatureText}	{first core's SpeedText} {LoadText} … (one line per half, all eight cores)
```
The `cores` lines come from one `CoresEngine.Update` over the dump's second snapshot (build the `SensorLine` list by running the snapshot through a `MonitorEngine` tick, or map the processor readings directly). A failure in this section is written as `ERROR: …` but does not lose the sensor section.

- [ ] **Step 1: Create the project and add the packages**

Run: `dotnet new classlib -n PcMonitor.SystemHealth -o src/PcMonitor.SystemHealth -f net10.0` then set `<TargetFramework>net10.0-windows</TargetFramework>`, delete `Class1.cs`, and run `dotnet add src/PcMonitor.SystemHealth package System.Diagnostics.EventLog`, `… System.ServiceProcess.ServiceController`, `… System.Management`, `dotnet add src/PcMonitor.SystemHealth reference src/PcMonitor.Core`, `dotnet add src/PcMonitor.App reference src/PcMonitor.SystemHealth`, and add the project to `PcMonitor.slnx`.
Expected: `dotnet build -v q` succeeds with 0 warnings.

- [ ] **Step 2: Implement `WindowsSystemFacts` and its helpers** as described above.

- [ ] **Step 3: Extend `DumpCommand.Run` and pass `new WindowsSystemFacts()` from `App.xaml.cs`.**

Run: `dotnet build -v q && dotnet test -v q`
Expected: build clean, all tests pass.

- [ ] **Step 4: Prove the readers on this PC (no administrator rights needed for the facts)**

Run: `src/PcMonitor.App/bin/Debug/net10.0-windows/win-x64/PcMonitor.exe --dump <scratchpad>/stage2-dump.txt` and read the `facts` and `cores` lines.
Expected (what was found on 2026-12-06):
```
facts	topology	16 cores; 96 MB L3: cores 1-8; 32 MB L3: cores 9-16; apic ids for 32 threads
facts	parked	{0..32} of 32 threads
facts	optimiser running	True
facts	game bar installed	True
facts	game mode on	True
facts	power plan	Balanced (balanced=True)
facts	cores enabled	16 of 16
facts	hardware errors (30 days)	{a number; 0 unless non-processor events exist}
cores	verdict	Green	Working as designed
```
Cross-check two of them independently: `powercfg /getactivescheme` says Balanced, and `Get-Service amd3dvcacheSvc` says Running. If `apic ids for 0 threads` appears, investigate before going on (the error line would then never name a core). Without administrator rights the per-core speeds may read "not available"; that is checked elevated in Task 7.

- [ ] **Step 5: Commit** — `git add -A && git commit -m "Cores: Windows readers and dump of system facts"`

---

### Task 6: The Cores page

WPF shell work; the App project has no unit tests (as in Stage 1), so this task is proved by running the three demos and reading screenshots.

**Files:**
- Create: `src/PcMonitor.App/CoresFeed.cs`, `src/PcMonitor.App/CoresViewModel.cs`
- Modify: `src/PcMonitor.App/MainViewModel.cs`, `MainWindow.xaml`, `MainWindow.xaml.cs`, `App.xaml.cs`

**Interfaces:**
- Consumes: `CoresEngine`, `CoresFrame`, `ISystemFacts`, `FactsGatherer`, `SampleSystemFacts`, `WindowsSystemFacts`, `StartupPlan.DemoProblem`, `PollLoop.RunAsync`, `ErrorLog.WriteOccasionally`.
- Produces:
```csharp
internal sealed class CoresFeed : IDisposable
{
    public static readonly TimeSpan SlowInterval = TimeSpan.FromSeconds(60);
    public CoresFeed(ISystemFacts facts, Limit cpuLimit);          // reads the topology once; starts the slow loop on a background task (first read at once)
    public CoresFrame Tick(Frame frame, DateTimeOffset now);       // parked list + engine.Update(frame.AllSensors, parked, latest slow facts or null, now); never throws
}
internal sealed class PageTab : Observable { public string Name { get; } public Level Dot { get; set; } }   // Dot None = no dot
internal sealed class CoresViewModel : Observable { public void Apply(CoresFrame frame); /* VerdictText, VerdictDetail, VerdictLevel, NowText, Ticks, Halves, FullLoadText, FullLoadComplete, ErrorsText, ErrorsLevel */ }
```

**Behaviour:**
- `CoresFeed`: the slow loop is `PollLoop.RunAsync(step, ErrorLog.WriteOccasionally, SlowInterval, token)` where `step` stores `FactsGatherer.Slow(facts, DateTimeOffset.Now, ErrorLog.WriteOccasionally)` with `Volatile.Write`. `Tick` reads it with `Volatile.Read`, so a slow or stuck Windows call can never hold up the 2-second refresh. `Dispose` cancels the loop.
- `App.xaml.cs`: facts = `new SampleSystemFacts(plan.DemoHot, plan.DemoProblem)` in demo, else `new WindowsSystemFacts()`; create one `CoresFeed(facts, Settings.Limits.Cpu)`, expose it like `Engine`, dispose it in `OnExit`.
- `MainViewModel`: takes the `CoresFeed`. `Pages` becomes `ObservableCollection<PageTab>` with "Temperatures" and "Cores"; `SelectedPage` is a `PageTab` (never null; default Temperatures); add `IsTemperaturesPage` / `IsCoresPage`. The loop step computes `frame` then `coresFrame = feed.Tick(frame, now)` and applies both on the UI thread, every refresh, whichever page is showing. After applying: the Cores tab's `Dot` = the verdict level when it is Amber or Red, else None. The Temperatures tab never gets a dot. `FrameApplied`, the tray, and the top-right status line are untouched.
- `MainWindow.xaml`:
  - tab template: the page name, plus a 6-pixel dot after it bound to `Dot` through `LevelBrush`, collapsed when `Dot` is None;
  - everything the Temperatures page owns (the four rows, the "Show all sensors" button, the all-sensors panel) is visible only when `IsTemperaturesPage`; the limited-mode banner stays on both pages;
  - the Cores page, visible only when `IsCoresPage`, top to bottom: verdict line (dot + `VerdictText` in the verdict colour, grey for None; `VerdictDetail` on the next line when not null, wrapped); the `NowText` line prefixed "Now: "; a "Set-up" panel with the four ticks in two columns (✓ green for Pass, ✕ amber for Fail, – grey for NotNeeded and Unavailable; a failing tick's Advice as its tooltip); the two halves side by side, each a panel with title and temperature on its header row (temperature in its level colour) and eight core rows: number, speed, load, with a thin neutral (not green/amber/red) bar behind or beside the load showing `LoadPercent`; a resting core shows the single word "resting" in grey instead of speed and load; hovering a core shows `PeakText`; each half's `TopSpeedText` under its rows; then "Since opened" + `FullLoadText` (ordinary text when `FullLoadComplete`, grey otherwise); then "Processor errors logged by Windows (30 days): " + `ErrorsText` in `ErrorsLevel`'s colour (soft text for Green).
  - same panels, brushes and fonts as the Temperatures page (`PanelBrush`, `BorderBrush`, corner radius 8). The window keeps its fixed 620 width and sizes its height to the page.
- `MainWindow.xaml.cs`: whatever height handling exists for the all-sensors panel must apply only while the Temperatures page is showing; switching to Cores returns the window to size-to-content.
- `CoresViewModel.Apply` updates existing tick/half/core view models in place (rebuilding only if the counts change) so tooltips and layout do not flicker every 2 seconds.

- [ ] **Step 1: Implement `CoresFeed`, `PageTab`, `CoresViewModel` and the `MainViewModel` / `App.xaml.cs` wiring.**

Run: `dotnet build -v q && dotnet test -v q`
Expected: build clean with 0 warnings, all tests pass.

- [ ] **Step 2: Build the page in `MainWindow.xaml`.**

- [ ] **Step 3: Check `--demo`**

Run the Debug `PcMonitor.exe --demo`, select the Cores tab, capture the window (scratchpad helpers `uia.ps1` and `capture-window.ps1` from Stage 1; recreate them if the scratchpad was cleared) and read the screenshot.
Expected: top-right status still "All normal"; verdict "Working as designed" in green; "Now: Light use, 1 resting"; four green ticks; "Cache half (games)" 58 °C on the left with cores 1–8, "Speed half" 51 °C on the right with cores 9–16; core 1 "4.9 GHz 12%"; core 10 shows "resting" in grey; "0 of 16 cores have run at full load so far" in grey; errors "none"; no dot on either tab; nothing clipped or overlapping. Switch back to Temperatures: the four rows are as before and "Show all sensors" still opens and closes.

- [ ] **Step 4: Check `--demo-hot` and `--demo-problem`**

Expected for `--demo-hot`: "Now: All cores working — heavy work such as rendering"; every load bar full; "All 16 cores have run at full load ✓"; "Top speed 5.1 GHz" / "Top speed 5.6 GHz"; verdict still green even though the Temperatures page shows the processor red; no dot on the Cores tab.
Expected for `--demo-problem`: verdict "Check set-up" in amber with "Turn on Game Mode in Windows Settings › Gaming." beneath; the Game Mode tick reads "Game Mode off" with an amber ✕; errors line "2 corrected, 0 serious — most recent {date}, core 12" in amber; an amber dot on the Cores tab that is visible while the Temperatures page is selected; the tray icon stays green and no Windows notification appears.

- [ ] **Step 5: Check the slow loop cannot stall the page**

Run `--demo` for 3 minutes with the Cores page open; expected: the window stays responsive (switch tabs a few times), no `error.log` is written, and the working set stays within about 20 MB of its starting value.

- [ ] **Step 6: Commit** — `git add -A && git commit -m "Cores page"`

---

### Task 7: README, version, and the real PC

**Files:**
- Modify: `README.md`, `src/PcMonitor.App/PcMonitor.App.csproj` (`<Version>1.1.0</Version>`)

- [ ] **Step 1: README.** Add a "The Cores page" section after "What the colours mean", in the README's plain style: the two halves and why they differ; what "resting" means and that it is normal; the four set-up ticks and what to do when one fails; the "Now" line; "since opened" and how to use it after a render; the errors line; what green / amber / red / grey mean on this page; that the tray and notifications stay about temperatures. Remove the Cores line from "Coming later". Add `--demo-problem` and `src/PcMonitor.SystemHealth` to the last section.

- [ ] **Step 2: Bump the version, run the suite, commit.**

Run: `dotnet test -v q` — expected: all pass. `git add -A && git commit -m "Cores page: README and version 1.1.0"`

- [ ] **Step 3: Install on the real PC — STOP: needs the user at Whitebox-4 for one approval prompt.**

One elevated run (as in Stage 1): `scripts\install.ps1 -NoPause`, then the installed `PcMonitor.exe --dump` to a scratch file, logging to a file. Never approve the prompt yourself.
Expected: install exits 0 and prints version 1.1.0; the dump's `facts` lines match Task 5 Step 4; the `cores half` lines show a real speed and load for all 16 cores (no "not available").

- [ ] **Step 4: Check the page against the real chip.**

- Open the Cores page on the installed app and capture it: four ticks pass, verdict "Working as designed", both halves titled the right way round (cache half = cores 1–8).
- Confirm `CCD1` belongs to the cache half: run a busy loop pinned to threads 0–15 only (a throwaway PowerShell job with `ProcessorAffinity = 0xFFFF`, 16 workers, 60 seconds — this pins the test process, not the app) and capture the page: cores 1–8 busy, the cache half's temperature rising clearly more than the speed half's. If it is the other way round, swap the `CcdNumber` assignment in `CoreLayouts` test-first and reinstall.
- Run an all-core load for 30 seconds (32 workers, no pinning): "Now" reads "All cores working — heavy work such as rendering" and the since-opened line completes "All 16 cores have run at full load ✓".
- The tray icon, the top-right status line and Start with Windows behave as before.

- [ ] **Step 5: Commit anything Step 4 changed**, then hand over to the final review.
