namespace PcMonitor.Core;

/// <summary>The kinds of driver trouble the page names. Anything it has no better name for is "Driver errors".</summary>
public enum TroubleKind { DriverErrors, BadBlocks, DriveCommunication }

/// <summary>One part's trouble of one kind: how much in the last week, and how much in the three weeks before.</summary>
public sealed record Trouble(
    Part Part, TroubleKind Kind, int RecentCount, DateTimeOffset? RecentLatest,
    int EarlierCount, DateTimeOffset? EarlierFirst, DateTimeOffset? EarlierLast);

/// <summary>Decides which log entries count against a part, and adds them up.</summary>
public static class DriverTrouble
{
    public const string DisplaySource = "Display";
    public const int DisplayStoppedResponding = 4101;

    /// <summary>
    /// Error-level entries known to be harmless, which never count. One line each: (source, event).
    /// Empty on purpose: an entry goes here only after it has been seen and understood.
    /// </summary>
    public static readonly IReadOnlyList<(string Source, int EventId)> Ignored = [];

    private static readonly StringComparison AnyCase = StringComparison.OrdinalIgnoreCase;

    /// <summary>True when the entry counts as trouble for a part: an error from a driver serving that part.</summary>
    public static bool Counts(LogEntry entry, PartMap map, out Part part, out TroubleKind kind)
    {
        part = Part.Other;
        kind = TroubleKind.DriverErrors;

        // "Display driver stopped responding and has recovered" is logged as a warning by a source
        // that is not a driver, but it is the commonest sign of graphics trouble, so it counts.
        if (entry.Source.Equals(DisplaySource, AnyCase) && entry.EventId == DisplayStoppedResponding)
        {
            part = Part.Graphics;
            return true;
        }

        if (entry.Level is not (1 or 2)) return false;
        if (map.PartOfSource(entry.Source) is not { } found) return false;
        if (Ignored.Any(i => i.EventId == entry.EventId && i.Source.Equals(entry.Source, AnyCase))) return false;

        part = found;
        kind = KindOf(entry);
        return true;
    }

    /// <summary>One entry per part and kind that has anything in the last 30 days, in page order.</summary>
    public static IReadOnlyList<Trouble> Sort(IReadOnlyList<LogEntry> log, PartMap map, DateTimeOffset now)
    {
        var groups = new SortedDictionary<(Part, TroubleKind), (List<DateTimeOffset> Recent, List<DateTimeOffset> Earlier)>();
        foreach (var entry in log)
        {
            var recent = DriverWindow.IsRecent(entry.Time, now);
            if (!recent && !DriverWindow.IsEarlier(entry.Time, now)) continue;
            if (!Counts(entry, map, out var part, out var kind)) continue;

            if (!groups.TryGetValue((part, kind), out var times)) groups[(part, kind)] = times = ([], []);
            (recent ? times.Recent : times.Earlier).Add(entry.Time);
        }

        return groups
            .Select(g => new Trouble(
                g.Key.Item1, g.Key.Item2,
                g.Value.Recent.Count, g.Value.Recent.Count > 0 ? g.Value.Recent.Max() : null,
                g.Value.Earlier.Count,
                g.Value.Earlier.Count > 0 ? g.Value.Earlier.Min() : null,
                g.Value.Earlier.Count > 0 ? g.Value.Earlier.Max() : null))
            .ToList();
    }

    private static TroubleKind KindOf(LogEntry entry)
    {
        bool From(string source) => entry.Source.Equals(source, AnyCase);

        if ((From("disk") || From("cdrom")) && entry.EventId == 7) return TroubleKind.BadBlocks;
        if (From("disk") && entry.EventId is 11 or 51 or 153) return TroubleKind.DriveCommunication;
        if ((From("stornvme") || From("storahci")) && entry.EventId is 11 or 129) return TroubleKind.DriveCommunication;
        return TroubleKind.DriverErrors;
    }
}
