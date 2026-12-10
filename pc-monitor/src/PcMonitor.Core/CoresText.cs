using System.Globalization;

namespace PcMonitor.Core;

/// <summary>The wording and number formats of the Cores page. Always en-GB, whatever the machine's regional settings.</summary>
public static class CoresText
{
    public const string NotAvailable = "not available";

    private static readonly CultureInfo Culture = CultureInfo.GetCultureInfo("en-GB");

    public static string Speed(double? mhz) => mhz is { } v ? Ghz(v) : NotAvailable;

    public static string Load(double? percent) => percent is { } v ? Percent(v) : NotAvailable;

    public static string Temperature(double? celsius) =>
        celsius is { } v ? Math.Round(v, MidpointRounding.AwayFromZero).ToString("N0", Culture) + " °C" : NotAvailable;

    public static string FullLoad(int done, int total) =>
        total > 0 && done >= total
            ? string.Create(Culture, $"All {total} cores have run at full load ✓")
            : string.Create(Culture, $"{done} of {total} cores have run at full load so far");

    public static string TopSpeed(double? mhz) => "Top speed " + Speed(mhz);

    /// <summary>The highest speed and load one core has reached since the app was opened; empty if neither is known.</summary>
    public static string CorePeak(double? mhz, double? load)
    {
        string?[] parts = [mhz is { } s ? Ghz(s) : null, load is { } l ? Percent(l) : null];
        var known = parts.Where(p => p is not null).ToList();
        return known.Count == 0 ? "" : "highest " + string.Join(" · ", known);
    }

    private static string Ghz(double mhz) =>
        Math.Round(mhz / 1000, 1, MidpointRounding.AwayFromZero).ToString("0.0", Culture) + " GHz";

    private static string Percent(double value) =>
        Math.Round(value, MidpointRounding.AwayFromZero).ToString("N0", Culture) + "%";
}
