using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class SummarizerTests
{
    private static IReadOnlyList<PartRow> Rows(Snapshot s) => Summarizer.Summarize(s, new Limits());

    [Fact]
    public void Summarize_Whitebox_Processor()
    {
        var row = Rows(Snap.Whitebox()).Row(PartId.Processor);

        Assert.Equal("Processor", row.Title);
        Assert.Equal("AMD Ryzen 9 9950X3D", row.Model);
        var main = Assert.Single(row.Main);
        Assert.Equal(("cpu.temp", 63.4, "°C", Level.Green), (main.Key, main.Value, main.Unit, main.Level));
        var load = Assert.Single(row.Supporting);
        Assert.Equal(("cpu.load", "load", 13.8, "%", Level.None), (load.Key, load.Label, load.Value, load.Unit, load.Level));
        Assert.Equal(Level.Green, row.Level);
    }

    [Fact]
    public void Summarize_Whitebox_Graphics()
    {
        var row = Rows(Snap.Whitebox()).Row(PartId.Graphics);

        Assert.Equal("Graphics", row.Title);
        Assert.Equal("NVIDIA GeForce RTX 4060 Ti", row.Model);
        Assert.Equal((56.0, Level.Green), (row.Gauge("gpu.temp").Value, row.Gauge("gpu.temp").Level));
        Assert.Equal((0.0, "%"), (row.Gauge("gpu.load").Value, row.Gauge("gpu.load").Unit));
        Assert.Equal((0.0, "rpm", "fans"), (row.Gauge("gpu.fans").Value, row.Gauge("gpu.fans").Unit, row.Gauge("gpu.fans").Label));
        Assert.Equal(Level.Green, row.Level);
    }

    [Fact]
    public void Summarize_Whitebox_Motherboard()
    {
        var row = Rows(Snap.Whitebox()).Row(PartId.Motherboard);

        Assert.Equal("Motherboard", row.Title);
        Assert.Equal("ASUS ROG CROSSHAIR X870E HERO", row.Model);
        Assert.Equal((38.0, Level.Green), (row.Gauge("board.temp").Value, row.Gauge("board.temp").Level));
        Assert.Equal((2242.0, "rpm", Level.Green), (row.Gauge("board.pump").Value, row.Gauge("board.pump").Unit, row.Gauge("board.pump").Level));
        Assert.Equal((39.5, "°C", Level.Green), (row.Gauge("board.memory").Value, row.Gauge("board.memory").Unit, row.Gauge("board.memory").Level));
        Assert.Equal(Level.Green, row.Level);
    }

    [Fact]
    public void Summarize_Whitebox_Drives()
    {
        var row = Rows(Snap.Whitebox()).Row(PartId.Drives);

        Assert.Equal("Drives", row.Title);
        Assert.Equal("", row.Model);
        Assert.Empty(row.Supporting);
        Assert.Equal(
            new[] { ("Lexar 1TB", 43.0), ("Lexar 4TB", 59.0), ("Solidigm (D:)", 43.0), ("Solidigm (E:)", 46.0) },
            row.Main.Select(g => (g.Label, g.Value!.Value)));
        Assert.All(row.Main, g => Assert.Equal(Level.Green, g.Level));
        Assert.All(row.Main, g => Assert.StartsWith("drive:", g.Key));
        Assert.Equal(Level.Green, row.Level);
    }

    [Fact]
    public void Summarize_HotCpu_RowIsRed()
    {
        var row = Rows(Snap.Whitebox(hotCpu: true)).Row(PartId.Processor);

        Assert.Equal(Level.Red, row.Gauge("cpu.temp").Level);
        Assert.Equal(Level.Red, row.Level);
    }

    [Theory]
    [InlineData(65.9, Level.Green)]
    [InlineData(66.0, Level.Amber)]
    [InlineData(76.0, Level.Red)]
    public void Summarize_SolidigmUsesItsOwnWarningTemperature(double temp, Level expected)
    {
        var s = Snap.Whitebox();
        var id = s.DriveId("D:");

        var row = Rows(s.Set("Composite Temperature", temp, id)).Row(PartId.Drives);

        Assert.Equal(expected, row.Gauge("drive:" + id).Level);
        Assert.Equal(expected, row.Level);
    }

    [Fact]
    public void Summarize_LexarAt70_IsStillGreen()
    {
        var s = Snap.Whitebox();
        var id = s.DriveId("C:");

        var row = Rows(s.Set("Composite Temperature", 70, id)).Row(PartId.Drives);

        Assert.Equal(Level.Green, row.Gauge("drive:" + id).Level);
    }

    [Theory]
    [InlineData(64.0, Level.Green)]
    [InlineData(65.0, Level.Amber)]
    [InlineData(75.0, Level.Red)]
    public void Summarize_DriveWithNonsenseWarning_UsesFallbackLimits(double temp, Level expected)
    {
        var s = Snap.Whitebox();
        var id = s.DriveId("C:");

        var row = Rows(s.Set("Warning Temperature", 0, id).Set("Composite Temperature", temp, id)).Row(PartId.Drives);

        Assert.Equal(expected, row.Gauge("drive:" + id).Level);
    }

    [Fact]
    public void Summarize_PumpAtZero_MotherboardRowIsRed()
    {
        var row = Rows(Snap.Whitebox().Set("AIO Pump", 0)).Row(PartId.Motherboard);

        Assert.Equal(Level.Red, row.Gauge("board.pump").Level);
        Assert.Equal(Level.Green, row.Gauge("board.temp").Level);
        Assert.Equal(Level.Red, row.Level);
    }

    [Fact]
    public void Summarize_PumpMissing_PumpGaugeIsNoneAndRowStaysGreen()
    {
        var row = Rows(Snap.Whitebox().Drop("AIO Pump")).Row(PartId.Motherboard);

        Assert.Null(row.Gauge("board.pump").Value);
        Assert.Equal(Level.None, row.Gauge("board.pump").Level);
        Assert.Equal(Level.Green, row.Level);
    }

    [Fact]
    public void Summarize_MemoryIgnoresLimitSensors()
    {
        var row = Rows(Snap.Whitebox()).Row(PartId.Motherboard);

        Assert.Equal(39.5, row.Gauge("board.memory").Value);
    }

    [Fact]
    public void Summarize_HotMemoryStick_TurnsMotherboardRowAmber()
    {
        var row = Rows(Snap.Whitebox().Set("DIMM #2", 56)).Row(PartId.Motherboard);

        Assert.Equal((56.0, Level.Amber), (row.Gauge("board.memory").Value, row.Gauge("board.memory").Level));
        Assert.Equal(Level.Amber, row.Level);
    }

    [Fact]
    public void Summarize_RadeonIsIgnored()
    {
        var row = Rows(Snap.Whitebox().DropHardware(HardwareKind.GpuNvidia)).Row(PartId.Graphics);

        Assert.Null(row.Gauge("gpu.temp").Value);
        Assert.Equal(Level.None, row.Level);
        Assert.Equal("", row.Model);
    }

    [Fact]
    public void Summarize_DriveWithoutComposite_UsesHighestRealTemperature()
    {
        var s = Snap.Whitebox();
        var id = s.DriveId("F:");

        var row = Rows(s.Drop("Composite Temperature", id)).Row(PartId.Drives);

        // "Temperature #1" is 58.9; the 89 warning and 94 critical figures must not be picked.
        Assert.Equal(58.9, row.Gauge("drive:" + id).Value);
    }

    [Fact]
    public void Summarize_NaNReading_IsTreatedAsMissing()
    {
        var row = Rows(Snap.Whitebox().Set("Core (Tctl/Tdie)", double.NaN)).Row(PartId.Processor);

        Assert.Null(row.Gauge("cpu.temp").Value);
        Assert.Equal(Level.None, row.Gauge("cpu.temp").Level);
    }

    [Fact]
    public void Summarize_EmptySnapshot_GivesFourRowsAllNotAvailable()
    {
        var rows = Rows(new Snapshot(Snap.T0, [], []));

        Assert.Equal(
            new[] { PartId.Processor, PartId.Graphics, PartId.Motherboard, PartId.Drives },
            rows.Select(r => r.Part));
        Assert.All(rows, r => Assert.Equal(Level.None, r.Level));
        Assert.All(rows.Where(r => r.Part != PartId.Drives), r => Assert.Null(Assert.Single(r.Main).Value));
        Assert.Empty(rows.Row(PartId.Drives).Main);
    }

    // A sensor the driver cannot reach reports 0, not "missing". No part of a running PC is at 0 °C.
    [Theory]
    [InlineData(0.0)]
    [InlineData(-5.0)]
    public void Summarize_ProcessorTemperatureOfZeroOrBelow_IsNotAvailable(double reading)
    {
        var rows = Summarizer.Summarize(Snap.Whitebox().Set("Core (Tctl/Tdie)", reading), new Limits());

        var cpu = rows.Row(PartId.Processor).Gauge("cpu.temp");
        Assert.Null(cpu.Value);
        Assert.Equal(Level.None, cpu.Level);
    }

    [Fact]
    public void Summarize_DriveTemperatureOfZero_IsNotAvailable()
    {
        var snapshot = Snap.Whitebox();
        var drive = snapshot.DriveId("C:");

        var rows = Summarizer.Summarize(snapshot.Set("Composite Temperature", 0, drive), new Limits());

        var gauge = rows.Row(PartId.Drives).Gauge("drive:" + drive);
        Assert.Null(gauge.Value);
        Assert.Equal(Level.None, gauge.Level);
    }

    [Fact]
    public void Summarize_PumpSpeedOfZero_IsStillRed()
    {
        var rows = Summarizer.Summarize(Snap.Whitebox().Set("AIO Pump", 0), new Limits());

        Assert.Equal(Level.Red, rows.Row(PartId.Motherboard).Gauge("board.pump").Level);
    }
}
