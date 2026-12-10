using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class DriversEngineTests
{
    private static readonly DateTimeOffset Now = DriverSnap.Now;

    private static readonly string[] Titles =
    [
        "Graphics", "Drives", "Network", "Sound", "Other", "Blue-screen crashes", "Shut off unexpectedly", "Other hardware errors",
    ];

    private static IEnumerable<DriverRow> Rows(DriversFrame frame) => frame.Parts.Concat(frame.Windows);

    /// <summary>What the Windows readers found on Whitebox-4 on 6 December 2026.</summary>
    private static DriverFacts WhiteboxFacts() =>
        DriverSnap.Facts(
            log:
            [
                .. DriverLogs.Graphics(),
                .. DriverLogs.Drives(),
                new LogEntry(DriverSnap.At(12, 4, 12, 19), WindowsRows.KernelPower, 41, 1, null, 0),
                .. DriverSnap.Repeat(DriverSnap.Warning("e2fnexpress", 27, DriverSnap.At(12, 6, 7, 28)), 8),
                .. DriverSnap.Repeat(DriverSnap.Warning("Tcpip", 4266, DriverSnap.At(12, 6, 11, 45)), 18),
                DriverSnap.Error("Volsnap", 25, DriverSnap.At(11, 28)),
                DriverSnap.Warning("disk", 158, DriverSnap.At(11, 19, 18, 36)),
                .. DriverSnap.Repeat(new LogEntry(DriverSnap.At(12, 6, 7, 28), ShowEverything.StartUpSource, ShowEverything.StartUpEventId, 4, "dam wesp"), 45),
                .. DriverSnap.Repeat(DriverSnap.Warning("Microsoft-Windows-DistributedCOM", 10016, DriverSnap.At(12, 6, 12, 40)), 984),
                DriverSnap.Error("Service Control Manager", 7000, DriverSnap.At(12, 6, 7, 28)),
            ],
            dumps:
            [
                new DateTimeOffset(2025, 8, 11, 15, 59, 0, TimeSpan.Zero), new DateTimeOffset(2026, 3, 31, 18, 43, 0, TimeSpan.Zero),
                new DateTimeOffset(2026, 7, 24, 17, 32, 0, TimeSpan.Zero),
            ]);

    [Fact]
    public void Build_NullFacts_IsWaiting()
    {
        var frame = DriversEngine.Build(null, Now);

        Assert.Same(DriversEngine.Waiting, frame);
        Assert.Equal(new Verdict(Level.None, "Checking…", null), frame.Verdict);
        Assert.Equal(Titles, Rows(frame).Select(r => r.Title));
        Assert.All(Rows(frame), r => Assert.Equal(Level.None, r.Level));
        Assert.All(Rows(frame), r => Assert.Equal(["checking…"], r.Lines));
        Assert.Equal([new MinorNote("checking…", null)], frame.Notes);
        Assert.Equal(["checking…"], frame.MainDrivers);
        Assert.Equal("", frame.CheckedText);
    }

    [Fact]
    public void Build_WhiteboxOnSixthOfDecember_MatchesTheSpec()
    {
        var frame = DriversEngine.Build(WhiteboxFacts(), Now);

        Assert.Equal(new Verdict(Level.Amber, "Worth a look", "3 things worth a look"), frame.Verdict);
        Assert.Equal(Titles, Rows(frame).Select(r => r.Title));
        Assert.Equal(
            [Level.Amber, Level.Amber, Level.Green, Level.Green, Level.Green, Level.Green, Level.Amber, Level.Green],
            Rows(frame).Select(r => r.Level));
        Assert.Equal(["Driver errors: 4, latest 4 Dec 23:11"], frame.Parts.Row("Graphics").Lines);
        Assert.Equal(["Earlier: 1,176 bad-block errors on 17 Nov"], frame.Parts.Row("Drives").Quiet);
        Assert.Equal(["none in 30 days · last one 24 Jul 2026"], frame.Windows.Row("Blue-screen crashes").Lines);
        Assert.Equal(["once, 4 Dec 12:19"], frame.Windows.Row("Shut off unexpectedly").Lines);
        Assert.Equal("checked 12:40", frame.CheckedText);
        Assert.Equal(Now, frame.CheckedAt);
        Assert.Equal(6, frame.MainDrivers.Count);
    }

    [Fact]
    public void Build_WhiteboxNotes_HoldTheMinorEntriesAndNothingElse()
    {
        var notes = DriversEngine.Build(WhiteboxFacts(), Now).Notes.Select(n => n.Text).ToList();

        Assert.Equal(5, notes.Count);
        Assert.Contains("Network — e2fnexpress 27 · warning · 8 in 30 days · latest 6 Dec 07:28", notes);
        Assert.Contains("Windows' own drivers — Tcpip 4266 · warning · 18 in 30 days · latest 6 Dec 11:45", notes);
        Assert.Contains("Windows' own drivers — Volsnap 25 · error · 1 in 30 days · latest 28 Nov 12:00", notes);
        Assert.Contains("Drives — disk 158 · warning · 1 in 30 days · latest 19 Nov 18:36", notes);
        Assert.Contains("Drivers Windows did not load at start-up: dam, wesp — 45 times, latest 6 Dec 07:28", notes);
        Assert.DoesNotContain(notes, n => n.Contains("DistributedCOM") || n.Contains("7000") || n.Contains("nvlddmkm"));
    }

    [Fact]
    public void Build_StartUpDriversNeverColour()
    {
        var facts = DriverSnap.Facts(log: [new LogEntry(DriverSnap.At(12, 6, 7, 28), ShowEverything.StartUpSource, ShowEverything.StartUpEventId, 4, "dam wesp")]);

        var frame = DriversEngine.Build(facts, Now);

        Assert.Equal(new Verdict(Level.Green, "No driver trouble", null), frame.Verdict);
        Assert.All(Rows(frame), r => Assert.Equal(Level.Green, r.Level));
    }

    [Theory]
    [InlineData(Missing.Devices)]
    [InlineData(Missing.Log)]
    [InlineData(Missing.Dumps)]
    [InlineData(Missing.Hardware)]
    public void Build_OneSourceUnavailable_IsGreyNotGreen(Missing missing)
    {
        var frame = DriversEngine.Build(DriverSnap.Facts(missing: missing), Now);

        Assert.Contains(Rows(frame), r => r.Level == Level.None);
        Assert.Equal(new Verdict(Level.None, "Could not check everything", null), frame.Verdict);
    }

    [Fact]
    public void Build_DriverListUnavailable_OnlyTheNotesSaySo()
    {
        // The list of driver services only feeds "Show everything"; every row was still checked.
        var frame = DriversEngine.Build(DriverSnap.Facts(missing: Missing.Services), Now);

        Assert.Equal([new MinorNote("not available", null)], frame.Notes);
        Assert.All(Rows(frame), r => Assert.Equal(Level.Green, r.Level));
        Assert.Equal(Level.Green, frame.Verdict.Level);
    }

    [Fact]
    public void Build_SomethingThrows_GreyFrameAndAReport()
    {
        var reported = new List<Exception>();
        var facts = DriverSnap.Facts(devices: [null!]);

        var frame = DriversEngine.Build(facts, Now, reported.Add);

        Assert.Equal(new Verdict(Level.None, "Could not check everything", null), frame.Verdict);
        Assert.Equal(Titles, Rows(frame).Select(r => r.Title));
        Assert.All(Rows(frame), r => Assert.Equal(["not available"], r.Lines));
        Assert.All(Rows(frame), r => Assert.Equal(Level.None, r.Level));
        Assert.Equal([new MinorNote("not available", null)], frame.Notes);
        Assert.Equal(["not available"], frame.MainDrivers);
        Assert.Single(reported);
    }

    [Fact]
    public void Build_ReportingItselfThrows_StillAGreyFrame() =>
        Assert.Equal(
            Level.None,
            DriversEngine.Build(DriverSnap.Facts(devices: [null!]), Now, _ => throw new InvalidOperationException()).Verdict.Level);
}
