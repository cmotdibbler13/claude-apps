using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class DriverTroubleTests
{
    private static readonly DateTimeOffset Now = DriverSnap.Now;
    private static readonly PartMap Map = PartMap.From(DriverSnap.Whitebox());

    private static IReadOnlyList<Trouble> Sort(params LogEntry[] log) => DriverTrouble.Sort(log, Map, Now);

    [Fact]
    public void Sort_GraphicsErrors_SplitRecentAndEarlier()
    {
        var trouble = Assert.Single(DriverTrouble.Sort(DriverLogs.Graphics(), Map, Now));

        Assert.Equal(
            new Trouble(Part.Graphics, TroubleKind.DriverErrors, 4, DriverSnap.At(12, 4, 23, 11), 5, DriverSnap.At(11, 20), DriverSnap.At(11, 28)),
            trouble);
    }

    [Fact]
    public void Sort_AThousandEntries_IsOneGroup()
    {
        var trouble = Assert.Single(DriverTrouble.Sort(DriverLogs.Drives(), Map, Now));

        Assert.Equal((Part.Drives, TroubleKind.BadBlocks), (trouble.Part, trouble.Kind));
        Assert.Equal((2, DriverSnap.At(12, 5, 22, 19)), (trouble.RecentCount, trouble.RecentLatest));
        Assert.Equal(1176, trouble.EarlierCount);
        Assert.Equal(DriverSnap.At(11, 17, 15, 1), trouble.EarlierLast);
    }

    [Fact]
    public void Sort_WarningsNeverCount() =>
        Assert.Empty(Sort(DriverSnap.Warning("e2fnexpress", 27, DriverSnap.At(12, 6, 7, 28)), DriverSnap.Warning("disk", 158, DriverSnap.At(12, 5))));

    [Fact]
    public void Sort_Display4101AtWarningLevel_CountsForGraphics()
    {
        var trouble = Assert.Single(Sort(DriverSnap.Warning("Display", 4101, DriverSnap.At(12, 5))));

        Assert.Equal((Part.Graphics, TroubleKind.DriverErrors, 1), (trouble.Part, trouble.Kind, trouble.RecentCount));
    }

    [Fact]
    public void Sort_OtherDisplayEvents_DoNotCount() => Assert.Empty(Sort(DriverSnap.Error("Display", 4102, DriverSnap.At(12, 5))));

    [Fact]
    public void Sort_SourceThatIsNotADevicesDriver_IsLeftOut() =>
        Assert.Empty(Sort(
            DriverSnap.Error("Volsnap", 25, DriverSnap.At(12, 5)),
            DriverSnap.Error("Service Control Manager", 7000, DriverSnap.At(12, 5)),
            DriverSnap.Error("", 1, DriverSnap.At(12, 5))));

    [Fact]
    public void Sort_OlderThanThirtyDays_IsLeftOut() => Assert.Empty(Sort(DriverSnap.Error("nvlddmkm", 153, Now.AddDays(-31))));

    [Fact]
    public void Sort_CriticalCountsLikeAnError() =>
        Assert.Single(Sort(new LogEntry(DriverSnap.At(12, 5), "nvlddmkm", 14, 1)));

    [Fact]
    public void Sort_SourceCaseDiffers_StillCounts() => Assert.Single(Sort(DriverSnap.Error("Disk", 7, DriverSnap.At(12, 5))));

    [Fact]
    public void Sort_DriveKinds_AreToldApart()
    {
        var devices = DriverSnap.Whitebox();
        devices.Add(DriverSnap.Device("Standard SATA AHCI Controller", "HDC", "storahci"));
        var map = PartMap.From(devices);

        var trouble = DriverTrouble.Sort(
            [
                DriverSnap.Error("disk", 153, DriverSnap.At(12, 5)),
                DriverSnap.Error("stornvme", 129, DriverSnap.At(12, 5)),
                DriverSnap.Error("storahci", 11, DriverSnap.At(12, 5)),
                DriverSnap.Error("stornvme", 500, DriverSnap.At(12, 5)),
                DriverSnap.Error("cdrom", 7, DriverSnap.At(12, 5)),
            ],
            map, Now);

        Assert.Equal(
            [(TroubleKind.DriverErrors, 1), (TroubleKind.BadBlocks, 1), (TroubleKind.DriveCommunication, 3)],
            trouble.Select(t => (t.Kind, t.RecentCount)));
        Assert.All(trouble, t => Assert.Equal(Part.Drives, t.Part));
    }

    [Fact]
    public void Sort_PartsComeInPageOrder()
    {
        var trouble = Sort(DriverSnap.Error("e2fnexpress", 5, DriverSnap.At(12, 5)), DriverSnap.Error("nvlddmkm", 153, DriverSnap.At(12, 5)));

        Assert.Equal([Part.Graphics, Part.Network], trouble.Select(t => t.Part));
    }

    [Fact]
    public void Counts_IgnoreListIsEmptyToStart() => Assert.Empty(DriverTrouble.Ignored);
}
