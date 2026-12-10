using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class PartMapTests
{
    private static readonly PartMap Map = PartMap.From(DriverSnap.Whitebox());

    [Theory]
    [InlineData("Display", Part.Graphics)]
    [InlineData("Monitor", Part.Graphics)]
    [InlineData("DiskDrive", Part.Drives)]
    [InlineData("CDROM", Part.Drives)]
    [InlineData("SCSIAdapter", Part.Drives)]
    [InlineData("HDC", Part.Drives)]
    [InlineData("Volume", Part.Drives)]
    [InlineData("Net", Part.Network)]
    [InlineData("Bluetooth", Part.Network)]
    [InlineData("MEDIA", Part.Sound)]
    [InlineData("AudioEndpoint", Part.Sound)]
    [InlineData("AudioProcessingObject", Part.Sound)]
    [InlineData("USB", Part.Other)]
    [InlineData("", Part.Other)]
    [InlineData(null, Part.Other)]
    [InlineData("display", Part.Graphics)]
    public void PartOfClass_FollowsTheTable(string? deviceClass, Part expected) =>
        Assert.Equal(expected, PartMap.PartOfClass(deviceClass));

    [Fact]
    public void PartOfSource_FindsTheDriversPart()
    {
        Assert.Equal(Part.Graphics, Map.PartOfSource("nvlddmkm"));
        Assert.Equal(Part.Drives, Map.PartOfSource("cdrom"));
        Assert.Equal(Part.Network, Map.PartOfSource("e2fnexpress"));
        Assert.Equal(Part.Other, Map.PartOfSource("USBXHCI"));
    }

    [Fact]
    public void PartOfSource_IgnoresCase() => Assert.Equal(Part.Drives, Map.PartOfSource("DISK"));

    [Fact]
    public void PartOfSource_NotADeviceDriver_IsNull()
    {
        Assert.Null(Map.PartOfSource("Tcpip"));
        Assert.Null(Map.PartOfSource(""));
    }

    [Fact]
    public void PartOfSource_DeviceWithNoService_IsNotMatchedByAnEmptySource()
    {
        var map = PartMap.From([DriverSnap.Device("Mystery", "", null, 28), DriverSnap.Device("Blank", "USB", " ")]);

        Assert.Null(map.PartOfSource(""));
        Assert.Null(map.PartOfSource(" "));
    }

    [Fact]
    public void PartOfSource_DriverServingTwoParts_TakesTheFirst()
    {
        var map = PartMap.From([DriverSnap.Device("Hub", "USB", "shared"), DriverSnap.Device("Card", "Display", "shared")]);

        Assert.Equal(Part.Graphics, map.PartOfSource("shared"));
    }

    [Fact]
    public void IsVirtual_RootAndSwdOnly()
    {
        Assert.True(PartMap.IsVirtual(DriverSnap.Device("a", "Net", "x", id: @"ROOT\NET\0000")));
        Assert.True(PartMap.IsVirtual(DriverSnap.Device("a", "Net", "x", id: @"swd\wireguard")));
        Assert.False(PartMap.IsVirtual(DriverSnap.Device("a", "Net", "x", id: @"PCI\VEN_8086")));
    }

    [Theory]
    [InlineData("Microsoft", false)]
    [InlineData("microsoft corporation", false)]
    [InlineData(null, false)]
    [InlineData(" ", false)]
    [InlineData("NVIDIA", true)]
    public void IsMakerDriver_NotMicrosoftNotBlank(string? provider, bool expected) =>
        Assert.Equal(expected, PartMap.IsMakerDriver(DriverSnap.Device("a", "Net", "x", provider: provider)));
}
