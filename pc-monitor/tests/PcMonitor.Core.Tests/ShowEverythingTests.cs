using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class ShowEverythingTests
{
    private static readonly DateTimeOffset Now = DriverSnap.Now;

    private static IReadOnlyList<MinorNote> Notes(IEnumerable<LogEntry> log, Missing missing = Missing.Nothing) =>
        ShowEverything.Notes(DriverSnap.Facts(log: log.ToList(), missing: missing), Now);

    private static LogEntry StartUp(DateTimeOffset time, string names) =>
        new(time, ShowEverything.StartUpSource, ShowEverything.StartUpEventId, 4, names);

    [Fact]
    public void Notes_WarningFromAPartsDriver_IsListedUnderItsPart()
    {
        var latest = DriverSnap.Warning("e2fnexpress", 27, DriverSnap.At(12, 6, 7, 28), "Intel(R) Ethernet Controller I226-V\r\nNetwork link is disconnected.");

        var note = Assert.Single(Notes(DriverSnap.Repeat(latest with { Message = null }, 7).Select(e => e with { Time = e.Time.AddDays(-1) }).Append(latest)));

        Assert.Equal("Network — e2fnexpress 27 · warning · 8 in 30 days · latest 6 Dec 07:28", note.Text);
        Assert.Equal("Intel(R) Ethernet Controller I226-V Network link is disconnected.", note.Message);
    }

    [Fact]
    public void Notes_WindowsOwnDriver_AtAnyLevel()
    {
        var notes = Notes([DriverSnap.Error("Volsnap", 25, DriverSnap.At(11, 28)), DriverSnap.Warning("Tcpip", 4266, DriverSnap.At(12, 6, 11, 45))]);

        Assert.Equal(
            [
                "Windows' own drivers — Tcpip 4266 · warning · 1 in 30 days · latest 6 Dec 11:45",
                "Windows' own drivers — Volsnap 25 · error · 1 in 30 days · latest 28 Nov 12:00",
            ],
            notes.Select(n => n.Text));
    }

    [Fact]
    public void Notes_CriticalLevel_SaysCritical() =>
        Assert.Contains("· critical ·", Assert.Single(Notes([new LogEntry(DriverSnap.At(12, 5), "Tcpip", 9, 1)])).Text);

    [Fact]
    public void Notes_CountedTroubleIsNotRepeatedHere() => Assert.Empty(Notes(DriverLogs.Graphics()));

    [Fact]
    public void Notes_NotFromADriver_NeverListed() =>
        Assert.Empty(Notes(
            DriverSnap.Repeat(DriverSnap.Warning("Microsoft-Windows-DistributedCOM", 10016, DriverSnap.At(12, 6)), 984)
                .Append(DriverSnap.Error("Service Control Manager", 7000, DriverSnap.At(12, 6)))
                .Append(new LogEntry(DriverSnap.At(12, 4), WindowsRows.KernelPower, 41, 1, null, 0))));

    [Fact]
    public void Notes_SourceCaseDiffers_StillListed() =>
        Assert.StartsWith("Windows' own drivers — TCPIP 4266", Assert.Single(Notes([DriverSnap.Warning("TCPIP", 4266, DriverSnap.At(12, 6))])).Text);

    [Fact]
    public void Notes_OlderThanThirtyDays_IsLeftOut() => Assert.Empty(Notes([DriverSnap.Warning("Tcpip", 4266, Now.AddDays(-31))]));

    [Fact]
    public void Notes_StartUpDrivers_OneNoteNamingEveryDriver()
    {
        var log = DriverSnap.Repeat(StartUp(DriverSnap.At(12, 6, 7, 28), "dam wesp"), 44).Append(StartUp(DriverSnap.At(11, 17, 8), "dam VfpExt wesp"));

        var note = Assert.Single(Notes(log));

        Assert.Equal("Drivers Windows did not load at start-up: dam, VfpExt, wesp — 45 times, latest 6 Dec 07:28", note.Text);
        Assert.Null(note.Message);
    }

    [Fact]
    public void Notes_StartUpDrivers_Once() =>
        Assert.Equal(
            "Drivers Windows did not load at start-up: dam — once, 6 Dec 07:28",
            Assert.Single(Notes([StartUp(DriverSnap.At(12, 6, 7, 28), " dam ")])).Text);

    [Fact]
    public void Notes_StartUpEntryWithNoNames_StillCounts() =>
        Assert.Equal(
            "Drivers Windows did not load at start-up: (not named) — once, 6 Dec 07:28",
            Assert.Single(Notes([StartUp(DriverSnap.At(12, 6, 7, 28), null!)])).Text);

    [Fact]
    public void Notes_NewestGroupFirst()
    {
        var notes = Notes(
        [
            DriverSnap.Warning("disk", 158, DriverSnap.At(11, 19)), StartUp(DriverSnap.At(12, 6, 7, 28), "dam"),
            DriverSnap.Warning("e2fnexpress", 27, DriverSnap.At(12, 6, 7, 29)),
        ]);

        Assert.Equal(["Network", "Drivers", "Drives"], notes.Select(n => n.Text.Split(' ')[0]));
    }

    [Fact]
    public void Notes_LongMessage_IsCutShort()
    {
        var note = Assert.Single(Notes([DriverSnap.Warning("Tcpip", 4266, DriverSnap.At(12, 6), new string('x', 300))]));

        Assert.Equal(new string('x', 139) + "…", note.Message);
    }

    [Fact]
    public void Notes_BlankMessage_IsNull() =>
        Assert.Null(Assert.Single(Notes([DriverSnap.Warning("Tcpip", 4266, DriverSnap.At(12, 6), " \r\n ")])).Message);

    [Theory]
    [InlineData(Missing.Log)]
    [InlineData(Missing.Devices)]
    [InlineData(Missing.Services)]
    public void Notes_SourceUnavailable_SaysNotAvailable(Missing missing) =>
        Assert.Equal([new MinorNote("not available", null)], Notes([DriverSnap.Warning("Tcpip", 4266, DriverSnap.At(12, 6))], missing));

    [Fact]
    public void MainDrivers_ListsMakerDriversIncludingVirtual()
    {
        var lines = ShowEverything.MainDrivers(DriverSnap.Whitebox());

        Assert.Equal(
            [
                "Graphics — AMD Radeon(TM) Graphics · Advanced Micro Devices, Inc. · 32.0.21044.64 · 22 Nov 2026 · signed ✓",
                "Graphics — NVIDIA GeForce RTX 4060 Ti · NVIDIA · 32.0.16.2140 · 21 Nov 2026 · signed ✓",
                "Network — Intel(R) Ethernet Controller I226-V · Intel · 2.1.5.7 · 9 Mar 2025 · signed ✓",
                "Network — Realtek Gaming 5GbE Family Controller · Realtek · 1126.21.901.2024 · 9 Mar 2024 · signed ✓",
                "Network — TAP-NordVPN Windows Adapter V9 · TAP-NordVPN Windows Provider V9 · 9.24.2.601 · 27 Sept 2019 · signed ✓",
                "Sound — Realtek USB Audio · Realtek Semiconductor Corp. · 6.4.0.2433 · 5 Nov 2024 · signed ✓",
            ],
            lines);
    }

    [Fact]
    public void MainDrivers_MissingBits_AreSkipped_UnknownSignatureSaysSo()
    {
        var lines = ShowEverything.MainDrivers(
        [
            DriverSnap.Device("Card", "Display", "x", provider: "Matrox", signed: null),
            DriverSnap.Device("Other card", "Display", "y", provider: "Matrox", version: "1.0", signed: false),
        ]);

        Assert.Equal(["Graphics — Card · Matrox · signature not known", "Graphics — Other card · Matrox · 1.0 · not signed"], lines);
    }

    [Fact]
    public void MainDrivers_SameDeviceListedTwice_AppearsOnce() =>
        Assert.Equal(6, ShowEverything.MainDrivers([.. DriverSnap.Whitebox(), .. DriverSnap.Whitebox()]).Count);

    [Fact]
    public void MainDrivers_DevicesUnavailable_SaysNotAvailable() => Assert.Equal(["not available"], ShowEverything.MainDrivers(null));
}
