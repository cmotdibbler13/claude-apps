using System.Globalization;

namespace PcMonitor.Core;

/// <summary>Text tidy-ups for the window. Always en-GB, whatever the machine's regional settings.</summary>
public static class DisplayText
{
    private static readonly CultureInfo Culture = CultureInfo.GetCultureInfo("en-GB");

    private static readonly string[] LeadingNoise = ["AMD ", "NVIDIA GeForce ", "ASUS "];
    private static readonly string[] TrailingNoise = [" 16-Core Processor"];

    /// <summary>"AMD Ryzen 9 9950X3D 16-Core Processor" → "Ryzen 9 9950X3D".</summary>
    public static string TidyModel(string name)
    {
        var text = name.Trim();
        foreach (var prefix in LeadingNoise)
        {
            if (text.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            {
                text = text[prefix.Length..];
                break;
            }
        }
        foreach (var suffix in TrailingNoise)
        {
            if (text.EndsWith(suffix, StringComparison.OrdinalIgnoreCase))
                text = text[..^suffix.Length];
        }
        return text.Trim();
    }

    /// <summary>A reading in the all-sensors list, with the unit that goes with its kind.</summary>
    public static string FormatSensor(ReadingKind kind, double? value)
    {
        if (value is not { } v || double.IsNaN(v)) return "–";
        return kind switch
        {
            ReadingKind.Temperature => v.ToString("0.#", Culture) + " °C",
            ReadingKind.Fan => v.ToString("N0", Culture) + " rpm",
            ReadingKind.Load or ReadingKind.Control or ReadingKind.Level => v.ToString("0.#", Culture) + " %",
            ReadingKind.Voltage => v.ToString("0.###", Culture) + " V",
            ReadingKind.Power => v.ToString("0.#", Culture) + " W",
            ReadingKind.Clock => v.ToString("N0", Culture) + " MHz",
            _ => v.ToString("0.##", Culture),
        };
    }
}
