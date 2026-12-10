namespace PcMonitor.Core;

/// <summary>Wording for the tray icon's tooltip and its warning notification.</summary>
public static class TrayText
{
    /// <summary>Windows cuts a tray tooltip off beyond this many characters.</summary>
    private const int TooltipLimit = 63;

    /// <summary>"Processor 63 °C · Graphics 56 °C".</summary>
    public static string Tooltip(IReadOnlyList<PartRow> rows)
    {
        var parts = rows
            .Where(r => r.Part is PartId.Processor or PartId.Graphics && r.Main.Count > 0)
            .Select(r =>
            {
                var gauge = r.Main[0];
                var value = gauge.Value is null ? "–" : GaugeFormatter.Format(gauge with { Label = "" });
                return $"{r.Title} {value}";
            })
            .ToList();

        var text = parts.Count == 0 ? "PC Monitor" : string.Join(" · ", parts);
        return text.Length <= TooltipLimit ? text : text[..TooltipLimit];
    }

    /// <summary>"Processor has stayed in the red for 10 seconds."</summary>
    public static string Notification(string partTitle, int holdSeconds)
    {
        var plural = partTitle.EndsWith('s') && partTitle != "Graphics";
        if (holdSeconds <= 0) return $"{partTitle} {(plural ? "are" : "is")} in the red.";
        var unit = holdSeconds == 1 ? "second" : "seconds";
        return $"{partTitle} {(plural ? "have" : "has")} stayed in the red for {holdSeconds} {unit}.";
    }
}
