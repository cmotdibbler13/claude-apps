using System.Diagnostics.Eventing.Reader;
using System.Globalization;
using System.Xml.Linq;
using PcMonitor.Core;

namespace PcMonitor.SystemHealth;

/// <summary>Reads the hardware errors Windows has logged (provider WHEA-Logger, System log).</summary>
internal static class WheaLog
{
    private static readonly XNamespace Ns = "http://schemas.microsoft.com/win/2004/08/events/event";

    public static IReadOnlyList<HardwareErrorEvent> Read(DateTimeOffset since)
    {
        var from = since.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ss.fffZ", CultureInfo.InvariantCulture);
        var query = new EventLogQuery(
            "System", PathType.LogName,
            $"*[System[Provider[@Name='Microsoft-Windows-WHEA-Logger'] and TimeCreated[@SystemTime>='{from}']]]");

        var events = new List<HardwareErrorEvent>();
        using var reader = new EventLogReader(query);
        while (reader.ReadEvent() is { } record)
        {
            using (record)
            {
                if (record.TimeCreated is not { } time) continue;
                events.Add(new HardwareErrorEvent(new DateTimeOffset(time), record.Id, ApicId(record), record.Level ?? 3));
            }
        }
        return events;
    }

    /// <summary>The processor thread the event names, for the events that name one.</summary>
    private static int? ApicId(EventRecord record)
    {
        try
        {
            var text = XDocument.Parse(record.ToXml())
                .Descendants(Ns + "Data")
                .FirstOrDefault(d => (string?)d.Attribute("Name") == "ApicId")?.Value.Trim();
            if (string.IsNullOrEmpty(text)) return null;
            if (text.StartsWith("0x", StringComparison.OrdinalIgnoreCase))
                return int.TryParse(text.AsSpan(2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var hex) ? hex : null;
            return int.TryParse(text, NumberStyles.Integer, CultureInfo.InvariantCulture, out var id) ? id : null;
        }
        catch (Exception)
        {
            return null;   // an event we cannot parse still counts; it just names no core
        }
    }
}
