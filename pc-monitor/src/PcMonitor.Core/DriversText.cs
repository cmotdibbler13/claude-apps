using System.Globalization;

namespace PcMonitor.Core;

/// <summary>How far back the Drivers page looks: trouble colours the page for a week and is listed for a month.</summary>
public static class DriverWindow
{
    public const int RecentDays = 7;
    public const int HistoryDays = 30;

    /// <summary>The last 7 days. A time in the future (the clock was changed) counts as recent.</summary>
    public static bool IsRecent(DateTimeOffset time, DateTimeOffset now) => time >= now.AddDays(-RecentDays);

    /// <summary>Older than 7 days but within 30.</summary>
    public static bool IsEarlier(DateTimeOffset time, DateTimeOffset now) =>
        time < now.AddDays(-RecentDays) && time >= now.AddDays(-HistoryDays);
}

/// <summary>The wording, dates and number formats of the Drivers page. Always en-GB, whatever the machine's regional settings.</summary>
public static class DriversText
{
    public const string NotAvailable = "not available";

    private static readonly CultureInfo Culture = CultureInfo.GetCultureInfo("en-GB");

    /// <summary>"4 Dec 23:11"</summary>
    public static string When(DateTimeOffset time) => time.ToString("d MMM HH:mm", Culture);

    /// <summary>"4 Dec"</summary>
    public static string Day(DateTimeOffset time) => time.ToString("d MMM", Culture);

    /// <summary>"21 Nov 2026"</summary>
    public static string LongDay(DateOnly date) => date.ToString("d MMM yyyy", Culture);

    /// <summary>"today", "yesterday" or "N days ago", counting calendar days. A time in the future reads "today".</summary>
    public static string Ago(DateTimeOffset time, DateTimeOffset now)
    {
        var days = (now.Date - time.Date).Days;
        return days switch
        {
            <= 0 => "today",
            1 => "yesterday",
            _ => string.Create(Culture, $"{days} days ago"),
        };
    }

    /// <summary>"on 17 Nov", "between 14 and 20 Nov" or "between 28 Nov and 3 Dec".</summary>
    public static string Span(DateTimeOffset first, DateTimeOffset last)
    {
        if (first.Date == last.Date) return "on " + Day(first);
        return first.Year == last.Year && first.Month == last.Month
            ? string.Create(Culture, $"between {first.Day} and {Day(last)}")
            : $"between {Day(first)} and {Day(last)}";
    }

    /// <summary>"1,176"</summary>
    public static string Count(int n) => n.ToString("N0", Culture);

    public const string Unknown = "Unknown device";

    public static string PartTitle(Part part) => part switch
    {
        Part.Graphics => "Graphics",
        Part.Drives => "Drives",
        Part.Network => "Network",
        Part.Sound => "Sound",
        _ => "Other",
    };

    /// <summary>What a row says when it has nothing to report.</summary>
    public static string NoErrors(Part part, bool allKnown = true) => part == Part.Other && allKnown ? "No errors · all devices working" : "No errors";

    /// <summary>"checked 15:46", or "checked 5 Dec 15:46" when that was not today, so an old check never passes for a new one.</summary>
    public static string Checked(DateTimeOffset checkedAt, DateTimeOffset now) =>
        "checked " + (checkedAt.Date == now.Date ? checkedAt.ToString("HH:mm", Culture) : When(checkedAt));

    public static string KindName(TroubleKind kind) => kind switch
    {
        TroubleKind.BadBlocks => "Bad-block errors",
        TroubleKind.DriveCommunication => "Drive communication errors",
        _ => "Driver errors",
    };

    /// <summary>"Driver errors: 4, latest 4 Dec 23:11"</summary>
    public static string Recent(Trouble trouble) =>
        $"{KindName(trouble.Kind)}: {Count(trouble.RecentCount)}, latest {When(trouble.RecentLatest ?? default)}";

    /// <summary>"Earlier: 5 driver errors between 20 and 28 Nov"</summary>
    public static string Earlier(Trouble trouble)
    {
        var kind = KindName(trouble.Kind).ToLowerInvariant();
        if (trouble.EarlierCount == 1) kind = kind[..^1];   // every kind's name ends in "errors"
        return $"Earlier: {Count(trouble.EarlierCount)} {kind} {Span(trouble.EarlierFirst ?? default, trouble.EarlierLast ?? default)}";
    }

    /// <summary>What a kind of trouble usually means and what to try. maker is "NVIDIA", "AMD", "Intel" or null.</summary>
    public static string Advice(TroubleKind kind, Part part, string? maker) => kind switch
    {
        TroubleKind.BadBlocks => "Often a USB stick or card on its way out. If nothing was plugged in, back up and check the drives.",
        TroubleKind.DriveCommunication => "Can be a loose cable or a failing drive. If it keeps happening, back up.",
        _ when part == Part.Graphics =>
            $"Usually a hiccup in a 3D program. If programs keep closing, reinstalling the newest {(maker is null ? "" : maker + " ")}driver is the first thing to try.",
        _ => "If something is misbehaving, this driver is the first place to look. Otherwise nothing to do.",
    };

    /// <summary>The graphics maker's short name, when the driver's provider says which it is.</summary>
    public static string? Maker(string? provider)
    {
        if (provider is null) return null;
        bool Has(string text) => provider.Contains(text, StringComparison.OrdinalIgnoreCase);
        if (Has("NVIDIA")) return "NVIDIA";
        if (Has("AMD") || Has("Advanced Micro Devices")) return "AMD";
        if (Has("Intel")) return "Intel";
        return null;
    }

    /// <summary>"The graphics driver logged errors 2 days ago"</summary>
    public static string TroubleSentence(Part part, int count, DateTimeOffset latest, DateTimeOffset now)
    {
        var subject = part switch
        {
            Part.Graphics => "The graphics driver",
            Part.Drives => "A drive",
            Part.Network => "A network driver",
            Part.Sound => "A sound driver",
            _ => "A device driver",
        };
        return $"{subject} logged {(count == 1 ? "an error" : "errors")} {Ago(latest, now)}";
    }

    /// <summary>A device's name as the page shows it; Windows gives some devices none.</summary>
    public static string DeviceName(string? name) => string.IsNullOrWhiteSpace(name) ? Unknown : name.Trim();

    public static string FaultSentence(string? name) => "Windows reports a problem with " + DeviceName(name);

    /// <summary>"Windows reports a problem with X: it cannot start", from Windows' problem code for the device.</summary>
    public static string FaultLine(string? name, int problemCode)
    {
        var reason = problemCode switch
        {
            10 => "it cannot start",
            14 => "it needs a restart to finish setting up",
            28 => "no driver is installed",
            31 or 43 => "it stopped after reporting a problem",
            39 => "its driver is missing or damaged",
            52 => "its driver is not signed",
            _ => string.Create(Culture, $"problem code {problemCode}"),
        };
        return $"{FaultSentence(name)}: {reason}";
    }

    public static string SwitchedOff(string? name) => DeviceName(name) + " is switched off";

    public static string Ejected(string? name) => DeviceName(name) + " has been ejected and can be unplugged";

    public static string UnsignedSentence(string? name) => $"The driver for {DeviceName(name)} is not signed";
}
