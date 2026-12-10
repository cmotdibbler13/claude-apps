namespace PcMonitor.Core;

/// <summary>
/// What sits behind the Drivers page's "Show everything" link: the minor notes the page left out,
/// and the list of the main drivers with their versions and dates.
/// </summary>
public static class ShowEverything
{
    public const string StartUpSource = "Service Control Manager";
    public const int StartUpEventId = 7026;
    public const string OwnDrivers = "Windows' own drivers";
    public const int MessageLength = 140;

    private static readonly StringComparer AnyCase = StringComparer.OrdinalIgnoreCase;

    /// <summary>
    /// Driver entries from the last 30 days that do not count against a part: warnings, and anything
    /// from a driver that serves no device. One note per source and event, newest first. The drivers
    /// Windows skips at start-up get one note of their own. Nothing here colours anything.
    /// </summary>
    public static IReadOnlyList<MinorNote> Notes(DriverFacts facts, DateTimeOffset now)
    {
        if (facts.Log is not { } log || facts.Devices is not { } devices || facts.DriverServices is not { } services)
            return [new MinorNote(DriversText.NotAvailable, null)];

        var map = PartMap.From(devices);
        var drivers = services.ToHashSet(AnyCase);
        var inWindow = log.Where(e => DriverWindow.IsRecent(e.Time, now) || DriverWindow.IsEarlier(e.Time, now)).ToList();

        var notes = inWindow
            .Where(e => !IsStartUp(e) && drivers.Contains(e.Source) && !DriverTrouble.Counts(e, map, out _, out _))
            .GroupBy(e => (Source: e.Source.ToUpperInvariant(), e.EventId))
            .Select(g =>
            {
                var latest = g.MaxBy(e => e.Time)!;
                var group = map.PartOfSource(latest.Source) is { } part ? DriversText.PartTitle(part) : OwnDrivers;
                var text = $"{group} — {latest.Source} {latest.EventId} · {LevelName(g.Min(e => e.Level))} · "
                    + $"{DriversText.Count(g.Count())} in {DriverWindow.HistoryDays} days · latest {DriversText.When(latest.Time)}";
                return (latest.Time, Note: new MinorNote(text, OneLine(latest.Message)));
            })
            .ToList();

        var startUps = inWindow.Where(IsStartUp).ToList();
        if (startUps.Count > 0)
        {
            var latest = startUps.Max(e => e.Time);
            var names = startUps
                .SelectMany(e => (e.Message ?? "").Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries))
                .Distinct(AnyCase)
                .Order(AnyCase)
                .ToList();
            var named = names.Count > 0 ? string.Join(", ", names) : "(not named)";
            var often = startUps.Count == 1
                ? "once, " + DriversText.When(latest)
                : $"{DriversText.Count(startUps.Count)} times, latest {DriversText.When(latest)}";
            notes.Add((latest, new MinorNote($"Drivers Windows did not load at start-up: {named} — {often}", null)));
        }

        return notes.OrderByDescending(n => n.Time).Select(n => n.Note).ToList();
    }

    /// <summary>
    /// The graphics, network and sound drivers that come from a device's maker, virtual adapters included.
    /// One line, "not available", when the device list could not be read.
    /// </summary>
    public static IReadOnlyList<string> MainDrivers(IReadOnlyList<DeviceFact>? devices) =>
        devices is null ? [DriversText.NotAvailable] : devices
            .Select(d => (Part: PartMap.PartOfClass(d.DeviceClass), Device: d))
            .Where(x => x.Part is Part.Graphics or Part.Network or Part.Sound && PartMap.IsMakerDriver(x.Device))
            .OrderBy(x => x.Part)
            .ThenBy(x => x.Device.Name, AnyCase)
            .Select(x => Describe(x.Part, x.Device))
            .Distinct()
            .ToList();

    private static string Describe(Part part, DeviceFact device)
    {
        string?[] bits =
        [
            device.Provider?.Trim(),
            string.IsNullOrWhiteSpace(device.Version) ? null : device.Version.Trim(),
            device.DriverDate is { } date ? DriversText.LongDay(date) : null,
            device.Signed switch { true => "signed ✓", false => "not signed", null => "signature not known" },
        ];
        return $"{DriversText.PartTitle(part)} — {DriversText.DeviceName(device.Name)} · {string.Join(" · ", bits.Where(b => b is not null))}";
    }

    private static bool IsStartUp(LogEntry e) =>
        e.EventId == StartUpEventId && e.Source.Equals(StartUpSource, StringComparison.OrdinalIgnoreCase);

    private static string LevelName(int level) => level switch
    {
        1 => "critical",
        2 => "error",
        _ => "warning",
    };

    /// <summary>Windows' own message on one line, cut short; null when there is nothing to show.</summary>
    private static string? OneLine(string? message)
    {
        var line = string.Join(' ', (message ?? "").Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        if (line.Length == 0) return null;
        return line.Length <= MessageLength ? line : line[..(MessageLength - 1)] + "…";
    }
}
