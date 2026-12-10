namespace PcMonitor.Core;

/// <summary>Turns the facts of one check into everything the Drivers page shows. Reading is done elsewhere.</summary>
public static class DriversEngine
{
    private static readonly string[] PartTitles = Enum.GetValues<Part>().Select(DriversText.PartTitle).ToArray();
    private static readonly string[] WindowsTitles = [WindowsRows.CrashTitle, WindowsRows.ShutdownTitle, WindowsRows.HardwareTitle];

    /// <summary>What the page shows before the first check has finished.</summary>
    public static DriversFrame Waiting { get; } =
        Grey(new Verdict(Level.None, DriversVerdict.Checking, null), "checking…", "");

    /// <summary>
    /// Never throws: the page is shown from the refresh loop, and a surprise in one check must not
    /// stop the temperature screen. On a failure it reports once and shows a grey page.
    /// </summary>
    public static DriversFrame Build(DriverFacts? facts, DateTimeOffset now, Action<Exception>? report = null)
    {
        if (facts is null) return Waiting;

        var checkedText = DriversText.Checked(facts.CheckedAt, facts.CheckedAt);
        try
        {
            var parts = PartRows.Build(facts, now);
            var windows = WindowsRows.Build(facts, now);
            return new DriversFrame(
                DriversVerdict.Decide(parts, windows, firstCheckDone: true), parts, windows,
                ShowEverything.Notes(facts, now), ShowEverything.MainDrivers(facts.Devices), checkedText, facts.CheckedAt);
        }
        catch (Exception ex)
        {
            try
            {
                report?.Invoke(ex);
            }
            catch (Exception)
            {
                // Reporting is best effort.
            }
            return Grey(new Verdict(Level.None, DriversVerdict.CouldNotCheck, null), DriversText.NotAvailable, checkedText) with { CheckedAt = facts.CheckedAt };
        }
    }

    private static DriversFrame Grey(Verdict verdict, string line, string checkedText)
    {
        DriverRow Row(string title) => new(title, Level.None, null, [line], null, [], null);
        return new DriversFrame(verdict, PartTitles.Select(Row).ToList(), WindowsTitles.Select(Row).ToList(),
            [new MinorNote(line, null)], [line], checkedText);   // the lists must not read "none" when nothing was looked at
    }
}
