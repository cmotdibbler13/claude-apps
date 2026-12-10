using System.Globalization;

namespace PcMonitor.Core;

/// <summary>The text shown for a gauge. Always en-GB, whatever the machine's regional settings.</summary>
public static class GaugeFormatter
{
    private static readonly CultureInfo Culture = CultureInfo.GetCultureInfo("en-GB");

    public static string Format(Gauge g)
    {
        if (g is { Key: "gpu.fans", Value: 0 }) return "fans off";

        var text = g.Value is { } value ? Number(value, g.Unit) : "not available";
        return g.Label.Length == 0 ? text : $"{g.Label} {text}";
    }

    public static string FormatPeak(Gauge g) =>
        g.Peak is { } peak ? "max " + Number(peak, g.Unit) : "";

    private static string Number(double value, string unit)
    {
        var rounded = Math.Round(value, MidpointRounding.AwayFromZero);
        return unit switch
        {
            "%" => rounded.ToString("N0", Culture) + "%",
            _ => rounded.ToString("N0", Culture) + " " + unit,
        };
    }
}
