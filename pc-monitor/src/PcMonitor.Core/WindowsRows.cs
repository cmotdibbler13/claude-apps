namespace PcMonitor.Core;

/// <summary>
/// Builds the three "Windows" rows of the Drivers page: blue-screen crashes, unexpected shutdowns,
/// and hardware errors that are not about the processor (the Cores page counts those).
/// </summary>
public static class WindowsRows
{
    public const string KernelPower = "Microsoft-Windows-Kernel-Power";
    public const string CrashReport = "Microsoft-Windows-WER-SystemErrorReporting";
    public const int UnexpectedShutdownId = 41;
    public const int CrashReportId = 1001;

    /// <summary>Windows records one crash in up to three places, minutes apart. Records this close together are one crash.</summary>
    public const int CrashMergeMinutes = 10;

    public const string CrashTitle = "Blue-screen crashes";
    public const string ShutdownTitle = "Shut off unexpectedly";
    public const string HardwareTitle = "Other hardware errors";

    public const string CrashAdvice = "A blue screen is usually a driver or failing hardware. If it happens again, note what you were doing.";
    public const string ShutdownAdvice = "If the power went or you held the power button, ignore this.";

    private static readonly StringComparison AnyCase = StringComparison.OrdinalIgnoreCase;

    /// <summary>Crashes, shutdowns, other hardware errors: always these three rows, in this order.</summary>
    public static IReadOnlyList<DriverRow> Build(DriverFacts facts, DateTimeOffset now) =>
        [CrashRow(facts, now), ShutdownRow(facts.Log, now), HardwareRow(facts.HardwareErrors, now)];

    /// <summary>
    /// When Windows crashed, oldest first, from the crash reports and bugcheck-carrying power events
    /// in the log and from the dump files. A source that could not be read (null) adds nothing.
    /// </summary>
    public static IReadOnlyList<DateTimeOffset> Crashes(IReadOnlyList<LogEntry>? log, IReadOnlyList<DateTimeOffset>? dumps)
    {
        var records = (log ?? [])
            .Where(e => IsCrashReport(e) || (IsPowerLoss(e) && e.BugcheckCode is not (null or 0)))
            .Select(e => e.Time)
            .Concat(dumps ?? [])
            .Order()
            .ToList();

        var crashes = new List<DateTimeOffset>();
        DateTimeOffset? previous = null;
        foreach (var time in records)
        {
            if (previous is not { } last || time - last > TimeSpan.FromMinutes(CrashMergeMinutes)) crashes.Add(time);
            previous = time;
        }
        return crashes;
    }

    private static bool IsCrashReport(LogEntry e) => e.EventId == CrashReportId && e.Source.Equals(CrashReport, AnyCase);

    private static bool IsPowerLoss(LogEntry e) => e.EventId == UnexpectedShutdownId && e.Source.Equals(KernelPower, AnyCase);

    private static DriverRow CrashRow(DriverFacts facts, DateTimeOffset now)
    {
        var crashes = Crashes(facts.Log, facts.CrashDumps);
        var recent = crashes.Where(t => DriverWindow.IsRecent(t, now)).ToList();
        var earlier = crashes.Where(t => DriverWindow.IsEarlier(t, now)).ToList();
        string[] quiet = earlier.Count > 0
            ? [$"Earlier: {DriversText.Count(earlier.Count)} {(earlier.Count == 1 ? "crash" : "crashes")} {DriversText.Span(earlier[0], earlier[^1])}"]
            : [];

        if (recent.Count > 0)
        {
            return new DriverRow(
                CrashTitle, Level.Red, null,
                [$"{DriversText.Count(recent.Count)} in the last {DriverWindow.RecentDays} days, latest {DriversText.When(recent[^1])}"],
                CrashAdvice, quiet, "Windows crashed " + DriversText.Ago(recent[^1], now));
        }

        // Nothing recent was found, but one of the places a crash is recorded was not read.
        if (facts.Log is null || facts.CrashDumps is null) return Grey(CrashTitle);

        if (earlier.Count > 0)
            return new DriverRow(CrashTitle, Level.Green, null, [$"none in the last {DriverWindow.RecentDays} days"], null, quiet, null);

        var line = $"none in {DriverWindow.HistoryDays} days";
        if (crashes.Count > 0) line += " · last one " + DriversText.LongDay(DateOnly.FromDateTime(crashes[^1].Date));
        return new DriverRow(CrashTitle, Level.Green, null, [line], null, [], null);
    }

    private static DriverRow ShutdownRow(IReadOnlyList<LogEntry>? log, DateTimeOffset now)
    {
        if (log is null) return Grey(ShutdownTitle);

        var times = log.Where(e => IsPowerLoss(e) && e.BugcheckCode is null or 0).Select(e => e.Time).Order().ToList();
        var recent = times.Where(t => DriverWindow.IsRecent(t, now)).ToList();
        var earlier = times.Where(t => DriverWindow.IsEarlier(t, now)).ToList();
        string[] quiet = earlier.Count > 0
            ? [$"Earlier: {(earlier.Count == 1 ? "once" : DriversText.Count(earlier.Count) + " times")} {DriversText.Span(earlier[0], earlier[^1])}"]
            : [];

        if (recent.Count == 0) return new DriverRow(ShutdownTitle, Level.Green, null, ["none"], null, quiet, null);

        var line = recent.Count == 1
            ? "once, " + DriversText.When(recent[0])
            : $"{DriversText.Count(recent.Count)} times, latest {DriversText.When(recent[^1])}";
        return new DriverRow(
            ShutdownTitle, Level.Amber, null, [line], ShutdownAdvice, quiet,
            "The PC shut off unexpectedly " + DriversText.Ago(recent[^1], now));
    }

    private static DriverRow HardwareRow(IReadOnlyList<HardwareErrorEvent>? errors, DateTimeOffset now)
    {
        if (errors is null) return Grey(HardwareTitle);

        // Levels 1 and 2 are errors ("serious"), 3 is a warning ("corrected"); anything else is not a fault.
        var others = errors.Where(e => !ProcessorErrors.IsProcessorEvent(e.EventId) && e.Level is 1 or 2 or 3).OrderBy(e => e.Time).ToList();
        var recent = others.Where(e => DriverWindow.IsRecent(e.Time, now)).ToList();
        var earlier = others.Where(e => DriverWindow.IsEarlier(e.Time, now)).ToList();
        string[] quiet = earlier.Count > 0
            ? [$"Earlier: {DriversText.Count(earlier.Count)} hardware {(earlier.Count == 1 ? "error" : "errors")} {DriversText.Span(earlier[0].Time, earlier[^1].Time)}"]
            : [];

        if (recent.Count == 0) return new DriverRow(HardwareTitle, Level.Green, null, ["none"], null, quiet, null);

        var serious = recent.Count(e => e.Level is 1 or 2);
        var latest = recent[^1].Time;
        return new DriverRow(
            HardwareTitle, serious > 0 ? Level.Red : Level.Amber, null,
            [$"{DriversText.Count(recent.Count - serious)} corrected, {DriversText.Count(serious)} serious — most recent {DriversText.Day(latest)}"],
            null, quiet,
            serious > 0 ? "Serious hardware error logged" : "Hardware errors logged " + DriversText.Ago(latest, now));
    }

    private static DriverRow Grey(string title) => new(title, Level.None, null, [DriversText.NotAvailable], null, [], null);
}
