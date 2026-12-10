using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class DriveNamerTests
{
    [Fact]
    public void Label_Whitebox()
    {
        var drives = Snap.Whitebox().Hardware.Where(h => h.Kind == HardwareKind.Storage);

        var labels = DriveNamer.Label(drives);

        Assert.Equal(
            new[] { "Lexar 1TB", "Lexar 4TB", "Solidigm (D:)", "Solidigm (E:)" },
            labels.Values.OrderBy(x => x, StringComparer.Ordinal));
    }

    [Fact]
    public void Label_IdenticalDrivesWithoutLetters_AreNumbered()
    {
        var drives = new[]
        {
            new HardwareInfo("/nvme/1", HardwareKind.Storage, "SOLIDIGM SSDPFKNU020TZ"),
            new HardwareInfo("/nvme/2", HardwareKind.Storage, "SOLIDIGM SSDPFKNU020TZ"),
        };

        var labels = DriveNamer.Label(drives);

        Assert.Equal("Solidigm #1", labels["/nvme/1"]);
        Assert.Equal("Solidigm #2", labels["/nvme/2"]);
    }

    [Fact]
    public void Label_UniqueDrive_GetsNoSuffixEvenWithLetters()
    {
        var drives = new[] { new HardwareInfo("/nvme/3", HardwareKind.Storage, "Lexar SSD THOR PRO 1TB", DriveLetters: "C:") };

        Assert.Equal("Lexar 1TB", DriveNamer.Label(drives)["/nvme/3"]);
    }

    [Fact]
    public void Label_BlankName_StillGetsALabel()
    {
        var drives = new[] { new HardwareInfo("/nvme/9", HardwareKind.Storage, "  ") };

        Assert.Equal("Drive", DriveNamer.Label(drives)["/nvme/9"]);
    }
}
