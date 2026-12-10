using System.Globalization;

namespace PcMonitor.Core;

/// <summary>The Drivers page's headline, decided from its rows.</summary>
public static class DriversVerdict
{
    public const string NoTrouble = "No driver trouble";
    public const string WorthALook = "Worth a look";
    public const string NeedsAttention = "Needs attention";
    public const string Checking = "Checking…";
    public const string CouldNotCheck = "Could not check everything";

    /// <summary>
    /// The worst state wins: red, then amber, then "could not check", and green only when every row
    /// was actually checked and is fine. Rows are read parts first, then the Windows rows.
    /// </summary>
    /// <param name="firstCheckDone">False until the first check has finished.</param>
    public static Verdict Decide(IReadOnlyList<DriverRow> parts, IReadOnlyList<DriverRow> windows, bool firstCheckDone)
    {
        var rows = parts.Concat(windows).ToList();

        if (rows.FirstOrDefault(r => r.Level == Level.Red) is { } red)
            return new Verdict(Level.Red, NeedsAttention, red.Sentence);

        var amber = rows.Where(r => r.Level == Level.Amber).ToList();
        if (amber.Count == 1) return new Verdict(Level.Amber, WorthALook, amber[0].Sentence);
        if (amber.Count > 1)
            return new Verdict(Level.Amber, WorthALook, string.Create(CultureInfo.InvariantCulture, $"{amber.Count} things worth a look"));

        if (!firstCheckDone) return new Verdict(Level.None, Checking, null);
        if (rows.Any(r => r.Level == Level.None)) return new Verdict(Level.None, CouldNotCheck, null);
        return new Verdict(Level.Green, NoTrouble, null);
    }
}
