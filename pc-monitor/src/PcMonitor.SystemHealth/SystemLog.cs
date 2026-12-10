using System.Diagnostics.Eventing.Reader;
using System.Globalization;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using PcMonitor.Core;

namespace PcMonitor.SystemHealth;

/// <summary>
/// Reads Windows' System log, newest first: everything at warning level or worse, plus the
/// "these drivers did not load at start-up" entry, which Windows files as plain information.
/// </summary>
internal static partial class SystemLog
{
    private const int MaxEntries = 100_000;
    private const int UnexpectedShutdownId = 41;

    private static readonly XNamespace Ns = "http://schemas.microsoft.com/win/2004/08/events/event";

    [GeneratedRegex(@"\s+")]
    private static partial Regex WhiteSpace();

    public static IReadOnlyList<LogEntry> Read(DateTimeOffset since)
    {
        var from = since.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ss.fffZ", CultureInfo.InvariantCulture);
        var query = new EventLogQuery(
            "System", PathType.LogName,
            $"*[System[TimeCreated[@SystemTime>='{from}'] and ((Level=1 or Level=2 or Level=3) or "
            + $"(Provider[@Name='{ShowEverything.StartUpSource}'] and EventID={ShowEverything.StartUpEventId}))]]")
        {
            ReverseDirection = true,
        };

        var entries = new List<LogEntry>();
        var described = new HashSet<(string Source, int EventId)>();
        var tally = new SkipTally();
        using var reader = new EventLogReader(query);
        while (entries.Count < MaxEntries && reader.ReadEvent() is { } record)
        {
            using (record)
            {
                try
                {
                    if (Entry(record, described) is { } entry) entries.Add(entry);
                    tally.Kept();
                }
                catch (Exception ex)
                {
                    // One entry Windows cannot hand over properly is skipped; the rest of the log still counts.
                    tally.Skipped(ex);
                }
            }
        }
        tally.Check();   // nothing readable, or too much missing: fail, so the page never says "no errors" on a guess
        return entries;
    }

    private static LogEntry? Entry(EventRecord record, HashSet<(string Source, int EventId)> described)
    {
        if (record.TimeCreated is not { } time) return null;
        var source = record.ProviderName ?? "";
        var startUp = record.Id == ShowEverything.StartUpEventId
            && source.Equals(ShowEverything.StartUpSource, StringComparison.OrdinalIgnoreCase);

        // Windows' own wording is slow to fetch, so it is fetched once per kind of entry.
        string? message = null;
        if (startUp) message = FirstProperty(record);
        else if (described.Add((source.ToUpperInvariant(), record.Id))) message = Description(record);

        var bugcheck = record.Id == UnexpectedShutdownId && source.Equals(WindowsRows.KernelPower, StringComparison.OrdinalIgnoreCase)
            ? BugcheckCode(record)
            : null;
        return new LogEntry(new DateTimeOffset(time), source, record.Id, record.Level ?? 4, message, bugcheck);
    }

    private static string? Description(EventRecord record)
    {
        try
        {
            var text = record.FormatDescription();
            return string.IsNullOrWhiteSpace(text) ? null : text.Trim();
        }
        catch (Exception)
        {
            return null;   // the entry still counts; it just has no wording
        }
    }

    /// <summary>The start-up entry's first value is the list of drivers, one per line.</summary>
    private static string? FirstProperty(EventRecord record)
    {
        try
        {
            var text = record.Properties.Count > 0 ? record.Properties[0].Value as string : null;
            if (string.IsNullOrWhiteSpace(text)) return null;
            return WhiteSpace().Replace(text, " ").Trim();
        }
        catch (Exception)
        {
            return null;
        }
    }

    private static int? BugcheckCode(EventRecord record)
    {
        try
        {
            var text = XDocument.Parse(record.ToXml())
                .Descendants(Ns + "Data")
                .FirstOrDefault(d => (string?)d.Attribute("Name") == "BugcheckCode")?.Value;
            return BugcheckText.Parse(text);
        }
        catch (Exception)
        {
            return null;
        }
    }
}
