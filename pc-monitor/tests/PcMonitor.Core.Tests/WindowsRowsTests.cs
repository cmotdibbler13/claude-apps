using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class WindowsRowsTests
{
    private static readonly DateTimeOffset Now = DriverSnap.Now;

    private static readonly DateTimeOffset[] OldDumps =
    [
        new(2025, 8, 11, 15, 59, 0, TimeSpan.Zero), new(2026, 3, 31, 18, 43, 0, TimeSpan.Zero), new(2026, 7, 24, 17, 32, 0, TimeSpan.Zero),
    ];

    private static LogEntry Power(DateTimeOffset time, int? bugcheck = 0) => new(time, WindowsRows.KernelPower, 41, 1, null, bugcheck);

    private static LogEntry CrashReport(DateTimeOffset time) => new(time, WindowsRows.CrashReport, 1001, 2);

    private static IReadOnlyList<DriverRow> Build(
        IReadOnlyList<LogEntry>? log = null, IReadOnlyList<DateTimeOffset>? dumps = null,
        IReadOnlyList<HardwareErrorEvent>? hardware = null, Missing missing = Missing.Nothing) =>
        WindowsRows.Build(DriverSnap.Facts(log: log, dumps: dumps, hardware: hardware, missing: missing), Now);

    [Fact]
    public void Crashes_SameCrashThreeWays_CountsOnce()
    {
        var crashes = WindowsRows.Crashes(
            [CrashReport(DriverSnap.At(12, 5, 9, 0)), Power(DriverSnap.At(12, 5, 9, 1), 0x124)],
            [DriverSnap.At(12, 5, 9, 4)]);

        Assert.Equal([DriverSnap.At(12, 5, 9, 0)], crashes);
    }

    [Fact]
    public void Crashes_ChainWithinTenMinutes_Merges_ElevenApart_DoesNot()
    {
        var chained = WindowsRows.Crashes([], [DriverSnap.At(12, 5, 9, 0), DriverSnap.At(12, 5, 9, 8), DriverSnap.At(12, 5, 9, 16)]);
        var apart = WindowsRows.Crashes([], [DriverSnap.At(12, 5, 9, 0), DriverSnap.At(12, 5, 9, 11)]);

        Assert.Single(chained);
        Assert.Equal(2, apart.Count);
    }

    [Fact]
    public void Crashes_OtherEventsAreNotCrashes() =>
        Assert.Empty(WindowsRows.Crashes(
            [
                Power(DriverSnap.At(12, 4)), Power(DriverSnap.At(12, 3), null),
                new LogEntry(DriverSnap.At(12, 2), WindowsRows.CrashReport, 1000, 2),
                new LogEntry(DriverSnap.At(12, 1), "Application Error", 1001, 2),
            ],
            []));

    [Fact]
    public void Crashes_NothingReadable_IsEmpty() => Assert.Empty(WindowsRows.Crashes(null, null));

    [Fact]
    public void Build_NothingAnywhere()
    {
        var rows = Build();

        Assert.Equal(["Blue-screen crashes", "Shut off unexpectedly", "Other hardware errors"], rows.Select(r => r.Title));
        Assert.Equal([["none in 30 days"], ["none"], ["none"]], rows.Select(r => r.Lines.ToArray()));
        Assert.All(rows, r => Assert.Equal(Level.Green, r.Level));
        Assert.All(rows, r => Assert.Empty(r.Quiet));
        Assert.All(rows, r => Assert.Null(r.Advice));
        Assert.All(rows, r => Assert.Null(r.Sentence));
        Assert.All(rows, r => Assert.Null(r.Device));
    }

    [Fact]
    public void Build_OnlyOldDumps_SaysLastOne() =>
        Assert.Equal(["none in 30 days · last one 24 Jul 2026"], Build(dumps: OldDumps).Row("Blue-screen crashes").Lines);

    [Fact]
    public void Build_RecentCrash_IsRed()
    {
        var row = Build([CrashReport(DriverSnap.At(12, 5, 9, 0))], [.. OldDumps, DriverSnap.At(12, 5, 9, 2)]).Row("Blue-screen crashes");

        Assert.Equal(Level.Red, row.Level);
        Assert.Equal(["1 in the last 7 days, latest 5 Dec 09:00"], row.Lines);
        Assert.Equal("A blue screen is usually a driver or failing hardware. If it happens again, note what you were doing.", row.Advice);
        Assert.Equal("Windows crashed yesterday", row.Sentence);
        Assert.Empty(row.Quiet);
    }

    [Fact]
    public void Build_CrashThreeWeeksAgo_IsGreenWithEarlier()
    {
        var row = Build(dumps: [DriverSnap.At(11, 17)]).Row("Blue-screen crashes");

        Assert.Equal(Level.Green, row.Level);
        Assert.Equal(["none in the last 7 days"], row.Lines);
        Assert.Equal(["Earlier: 1 crash on 17 Nov"], row.Quiet);
        Assert.Null(row.Sentence);
    }

    [Fact]
    public void Build_RecentAndEarlierCrashes_BothShown()
    {
        var row = Build(dumps: [DriverSnap.At(11, 14), DriverSnap.At(11, 20), DriverSnap.At(12, 2), DriverSnap.At(12, 5, 9, 0)]).Row("Blue-screen crashes");

        Assert.Equal(["2 in the last 7 days, latest 5 Dec 09:00"], row.Lines);
        Assert.Equal(["Earlier: 2 crashes between 14 and 20 Nov"], row.Quiet);
    }

    [Fact]
    public void Build_PowerEventWithBugcheck_IsACrashNotAShutdown()
    {
        var rows = Build([Power(DriverSnap.At(12, 5, 9, 0), 0x124)]);

        Assert.Equal(Level.Red, rows.Row("Blue-screen crashes").Level);
        Assert.Equal(["none"], rows.Row("Shut off unexpectedly").Lines);
    }

    [Fact]
    public void Build_OneShutdown_MatchesTheSpecSketch()
    {
        var row = Build([Power(DriverSnap.At(12, 4, 12, 19))]).Row("Shut off unexpectedly");

        Assert.Equal(Level.Amber, row.Level);
        Assert.Equal(["once, 4 Dec 12:19"], row.Lines);
        Assert.Equal("If the power went or you held the power button, ignore this.", row.Advice);
        Assert.Equal("The PC shut off unexpectedly 2 days ago", row.Sentence);
    }

    [Fact]
    public void Build_ThreeShutdowns_OneOfThemEarlier()
    {
        var row = Build([Power(DriverSnap.At(11, 17)), Power(DriverSnap.At(12, 1), null), Power(DriverSnap.At(12, 3)), Power(DriverSnap.At(12, 4, 12, 19))])
            .Row("Shut off unexpectedly");

        Assert.Equal(["3 times, latest 4 Dec 12:19"], row.Lines);
        Assert.Equal(["Earlier: once on 17 Nov"], row.Quiet);
    }

    [Fact]
    public void Build_OnlyEarlierShutdowns_IsGreen()
    {
        var row = Build([Power(DriverSnap.At(11, 14)), Power(DriverSnap.At(11, 20))]).Row("Shut off unexpectedly");

        Assert.Equal(Level.Green, row.Level);
        Assert.Equal(["none"], row.Lines);
        Assert.Equal(["Earlier: 2 times between 14 and 20 Nov"], row.Quiet);
        Assert.Null(row.Advice);
    }

    [Fact]
    public void Build_ShutdownInSeptember_IsNotShown()
    {
        var row = Build([Power(DriverSnap.At(9, 23))]).Row("Shut off unexpectedly");

        Assert.Equal(["none"], row.Lines);
        Assert.Empty(row.Quiet);
    }

    [Fact]
    public void Build_OtherHardware_CorrectedIsAmber_SeriousIsRed()
    {
        var corrected = new HardwareErrorEvent(DriverSnap.At(12, 3), 17, null, 3);
        var serious = new HardwareErrorEvent(DriverSnap.At(12, 4), 1, null, 2);

        var amber = Build(hardware: [corrected]).Row("Other hardware errors");
        var red = Build(hardware: [corrected, serious]).Row("Other hardware errors");

        Assert.Equal(Level.Amber, amber.Level);
        Assert.Equal(["1 corrected, 0 serious — most recent 3 Dec"], amber.Lines);
        Assert.Equal("Hardware errors logged 3 days ago", amber.Sentence);
        Assert.Equal(Level.Red, red.Level);
        Assert.Equal(["1 corrected, 1 serious — most recent 4 Dec"], red.Lines);
        Assert.Equal("Serious hardware error logged", red.Sentence);
    }

    [Fact]
    public void Build_OtherHardware_OnlyEarlier_IsGreenWithAQuietLine()
    {
        var row = Build(hardware: [new HardwareErrorEvent(DriverSnap.At(11, 17), 17, null, 3), new HardwareErrorEvent(DriverSnap.At(11, 17, 13), 17, null, 2)])
            .Row("Other hardware errors");

        Assert.Equal(Level.Green, row.Level);
        Assert.Equal(["none"], row.Lines);
        Assert.Equal(["Earlier: 2 hardware errors on 17 Nov"], row.Quiet);
    }

    [Fact]
    public void Build_ProcessorEventsAreNotCountedHere() =>
        Assert.Equal(["none"], Build(hardware: [new HardwareErrorEvent(DriverSnap.At(12, 3), 19, 22, 3), new HardwareErrorEvent(DriverSnap.At(12, 3), 18, 22, 2)])
            .Row("Other hardware errors").Lines);

    [Fact]
    public void Build_InformationLevelHardwareEvent_IsIgnored() =>
        Assert.Equal(["none"], Build(hardware: [new HardwareErrorEvent(DriverSnap.At(12, 3), 5, null, 4), new HardwareErrorEvent(DriverSnap.At(12, 3), 5, null, 0)])
            .Row("Other hardware errors").Lines);

    [Fact]
    public void Build_OtherHardware_OlderThanThirtyDays_IsNotShown()
    {
        var row = Build(hardware: [new HardwareErrorEvent(Now.AddDays(-31), 17, null, 2)]).Row("Other hardware errors");

        Assert.Equal(["none"], row.Lines);
        Assert.Empty(row.Quiet);
    }

    [Fact]
    public void Build_DumpsUnavailable_NoCrashFound_IsGrey()
    {
        var rows = Build(missing: Missing.Dumps);

        Assert.Equal(Level.None, rows.Row("Blue-screen crashes").Level);
        Assert.Equal(["not available"], rows.Row("Blue-screen crashes").Lines);
        Assert.Equal(Level.Green, rows.Row("Shut off unexpectedly").Level);
    }

    [Fact]
    public void Build_DumpsUnavailable_CrashInLog_IsStillRed() =>
        Assert.Equal(Level.Red, Build([CrashReport(DriverSnap.At(12, 5, 9, 0))], missing: Missing.Dumps).Row("Blue-screen crashes").Level);

    [Fact]
    public void Build_LogUnavailable_CrashAndShutdownRowsGrey_HardwareRowStillGreen()
    {
        var rows = Build(dumps: OldDumps, missing: Missing.Log);

        Assert.Equal(Level.None, rows.Row("Blue-screen crashes").Level);
        Assert.Equal(Level.None, rows.Row("Shut off unexpectedly").Level);
        Assert.Equal(["not available"], rows.Row("Shut off unexpectedly").Lines);
        Assert.Equal(Level.Green, rows.Row("Other hardware errors").Level);
    }

    [Fact]
    public void Build_LogUnavailable_RecentDump_IsStillRed() =>
        Assert.Equal(Level.Red, Build(dumps: [DriverSnap.At(12, 5)], missing: Missing.Log).Row("Blue-screen crashes").Level);

    [Fact]
    public void Build_HardwareUnavailable_OnlyThatRowIsGrey()
    {
        var rows = Build(missing: Missing.Hardware);

        Assert.Equal([Level.Green, Level.Green, Level.None], rows.Select(r => r.Level));
        Assert.Equal(["not available"], rows.Row("Other hardware errors").Lines);
    }
}
