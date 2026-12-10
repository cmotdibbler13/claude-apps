using System.Globalization;

namespace PcMonitor.Core;

/// <summary>
/// One hardware error Windows logged (provider WHEA-Logger). ApicId is the processor thread it names,
/// if it names one. Level uses Windows' numbers: 1 critical, 2 error, 3 warning, 4 information.
/// </summary>
public sealed record HardwareErrorEvent(DateTimeOffset Time, int EventId, int? ApicId, int Level = 3);

/// <summary>Available is false when the log could not be read at all.</summary>
public sealed record ErrorSummary(bool Available, int Corrected, int Serious, string Text, Level Level);

/// <summary>Counts the processor errors Windows has logged recently and puts them in one line.</summary>
public static class ProcessorErrors
{
    /// <summary>How far back the page looks.</summary>
    public const int Days = 30;

    // Windows' own event definitions say which component each event is about. These are the
    // "Processor Core" and "AMD Northbridge" ones; everything else (PCI Express, memory, generic)
    // belongs to other hardware and is not counted here. 29 is fatal although logged as a warning.
    private static readonly HashSet<int> SeriousIds = [18, 20, 29];
    private static readonly HashSet<int> CorrectedIds = [19, 21, 28];

    private static readonly CultureInfo Culture = CultureInfo.GetCultureInfo("en-GB");

    /// <summary>
    /// True for the events that are about the processor. The Drivers page counts every other
    /// hardware error, so between them the two pages count each event exactly once.
    /// </summary>
    public static bool IsProcessorEvent(int eventId) => SeriousIds.Contains(eventId) || CorrectedIds.Contains(eventId);

    public static ErrorSummary Summarise(IReadOnlyList<HardwareErrorEvent>? events, DateTimeOffset now, CpuTopology? topology)
    {
        if (events is null) return new ErrorSummary(false, 0, 0, CoresText.NotAvailable, Level.None);

        var since = now.AddDays(-Days);
        var counted = events
            .Where(e => e.Time >= since && IsProcessorEvent(e.EventId))
            .ToList();
        if (counted.Count == 0) return new ErrorSummary(true, 0, 0, "none", Level.Green);

        var serious = counted.Count(e => SeriousIds.Contains(e.EventId));
        var corrected = counted.Count - serious;
        var latest = counted.MaxBy(e => e.Time)!;

        var text = string.Create(Culture, $"{corrected} corrected, {serious} serious — most recent {latest.Time:d MMM}");
        if (CoreOf(latest.ApicId, topology) is { } core) text += string.Create(Culture, $", core {core}");

        return new ErrorSummary(true, corrected, serious, text, serious > 0 ? Level.Red : Level.Amber);
    }

    /// <summary>The core a hardware thread ID belongs to, or null: an unknown ID is left out, never guessed.</summary>
    private static int? CoreOf(int? apicId, CpuTopology? topology) =>
        apicId is { } id ? topology?.Cores.FirstOrDefault(c => c.ApicIds.Contains(id))?.Number : null;
}
