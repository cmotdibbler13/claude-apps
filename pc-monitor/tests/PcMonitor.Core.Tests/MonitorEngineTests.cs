using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class MonitorEngineTests
{
    private sealed class FakeSource : ISensorSource
    {
        public Snapshot? Next { get; set; } = Snap.Whitebox();
        public Exception? Throw { get; set; }
        public bool Disposed { get; private set; }

        public Snapshot Read() => Throw is null ? Next! : throw Throw;
        public void Dispose() => Disposed = true;
    }

    private static DateTimeOffset At(double seconds) => Snap.T0.AddSeconds(seconds);

    private static MonitorEngine Engine(FakeSource source) =>
        new(source, new Limits(), TimeSpan.FromSeconds(10));

    [Fact]
    public void Tick_Whitebox_ReturnsFourRowsAndAllNormal()
    {
        var frame = Engine(new FakeSource()).Tick(At(0));

        Assert.Equal(4, frame.Rows.Count);
        Assert.Equal(Level.Green, frame.Overall);
        Assert.Equal("All normal", frame.StatusText);
        Assert.Empty(frame.NewlyRed);
        Assert.Null(frame.Error);
    }

    [Fact]
    public void Tick_FillsPeak()
    {
        var source = new FakeSource();
        var engine = Engine(source);

        var first = engine.Tick(At(0));
        source.Next = Snap.Whitebox().Set("Core (Tctl/Tdie)", 71.2);
        engine.Tick(At(2));
        source.Next = Snap.Whitebox().Set("Core (Tctl/Tdie)", 60);
        var third = engine.Tick(At(4));

        Assert.Equal(63.4, first.Rows.Row(PartId.Processor).Gauge("cpu.temp").Peak);
        var cpu = third.Rows.Row(PartId.Processor).Gauge("cpu.temp");
        Assert.Equal((60.0, 71.2), (cpu.Value, cpu.Peak));
    }

    [Fact]
    public void Tick_AllSensors_IncludesRadeonUnderGraphics_AndMinMax()
    {
        var source = new FakeSource();
        var engine = Engine(source);

        engine.Tick(At(0));
        source.Next = Snap.Whitebox().Set("GPU VR SoC", 50);
        var frame = engine.Tick(At(2));

        var line = frame.AllSensors.Single(l => l.Name == "GPU VR SoC");
        Assert.Equal(("Graphics", "AMD Radeon(TM) Graphics", ReadingKind.Temperature), (line.Group, line.Hardware, line.Kind));
        Assert.Equal((50.0, 48.0, 50.0), (line.Value, line.Min, line.Max));
    }

    [Fact]
    public void Tick_AllSensors_HasOneLinePerReading_InGroupOrder()
    {
        var frame = Engine(new FakeSource()).Tick(At(0));

        Assert.Equal(Snap.Whitebox().Readings.Count, frame.AllSensors.Count);
        Assert.Equal(
            new[] { "Processor", "Graphics", "Motherboard", "Drives", "Memory" },
            frame.AllSensors.Select(l => l.Group).Distinct());
    }

    [Fact]
    public void Tick_AllSensors_DrivesUseShortLabels()
    {
        var frame = Engine(new FakeSource()).Tick(At(0));

        var hardware = frame.AllSensors.Where(l => l.Group == "Drives").Select(l => l.Hardware).Distinct();

        Assert.Equal(new[] { "Lexar 1TB", "Lexar 4TB", "Solidigm (D:)", "Solidigm (E:)" }, hardware);
    }

    [Fact]
    public void Tick_AllSensors_SameNamedSensorsOnIdenticalDrives_KeepSeparateRanges()
    {
        var frame = Engine(new FakeSource()).Tick(At(0));

        var d = frame.AllSensors.Single(l => l.Hardware == "Solidigm (D:)" && l.Name == "Composite Temperature");
        var e = frame.AllSensors.Single(l => l.Hardware == "Solidigm (E:)" && l.Name == "Composite Temperature");
        Assert.Equal((43.0, 46.0), (d.Max, e.Max));
    }

    [Fact]
    public void Tick_HotCpuHeld_ReportsNewlyRedOnce()
    {
        var engine = Engine(new FakeSource { Next = Snap.Whitebox(hotCpu: true) });

        var frames = Enumerable.Range(0, 8).Select(i => engine.Tick(At(i * 2))).ToList();

        Assert.Equal("All normal", frames[4].StatusText);                      // 8 seconds in
        Assert.Equal(new[] { PartId.Processor }, frames[5].NewlyRed);          // 10 seconds in
        Assert.Equal(1, frames.Count(f => f.NewlyRed.Count > 0));
        Assert.Equal("Processor needs attention", frames[^1].StatusText);
        Assert.Equal(Level.Red, frames[^1].Overall);
    }

    [Fact]
    public void Tick_WhenSourceThrows_ReturnsErrorFrameAndRecovers()
    {
        var source = new FakeSource();
        var engine = Engine(source);
        var good = engine.Tick(At(0));

        source.Throw = new InvalidOperationException("driver went away");
        var bad = engine.Tick(At(2));

        Assert.Equal("driver went away", bad.Error);
        Assert.Equal("Sensors unavailable — retrying", bad.StatusText);
        Assert.Same(good.Rows, bad.Rows);
        Assert.Same(good.AllSensors, bad.AllSensors);
        Assert.Equal(Level.Green, bad.Overall);
        Assert.Empty(bad.NewlyRed);

        source.Throw = null;
        var recovered = engine.Tick(At(4));

        Assert.Null(recovered.Error);
        Assert.Equal("All normal", recovered.StatusText);
    }

    [Fact]
    public void Tick_WhenFirstReadThrows_ReturnsEmptyFrameWithError()
    {
        var engine = Engine(new FakeSource { Throw = new InvalidOperationException("no driver") });

        var frame = engine.Tick(At(0));

        Assert.Empty(frame.Rows);
        Assert.Empty(frame.AllSensors);
        Assert.Equal(Level.None, frame.Overall);
        Assert.Equal("no driver", frame.Error);
        Assert.Equal("Sensors unavailable — retrying", frame.StatusText);
    }

    [Fact]
    public void Tick_AfterThreeFailedReadsInARow_GoesGreyAndStopsShowingOldNumbers()
    {
        var source = new FakeSource();
        var engine = Engine(source);
        engine.Tick(At(0));

        source.Throw = new InvalidOperationException("driver stopped");
        var first = engine.Tick(At(2));
        var second = engine.Tick(At(4));
        var third = engine.Tick(At(6));

        // One or two failed reads: keep the last picture.
        Assert.Equal(Level.Green, first.Overall);
        Assert.Equal(63.4, second.Rows.Row(PartId.Processor).Gauge("cpu.temp").Value);

        // Three in a row: the monitor is blind, so it must not look healthy.
        Assert.Equal(Level.None, third.Overall);
        Assert.Equal(MonitorEngine.UnavailableText, third.StatusText);
        Assert.NotNull(third.Error);
        Assert.Equal(4, third.Rows.Count);
        Assert.All(third.Rows.SelectMany(r => r.Main), g => Assert.Null(g.Value));
        Assert.Empty(third.AllSensors);
    }

    [Fact]
    public void Tick_AfterALongOutage_RecoversOnTheNextGoodRead()
    {
        var source = new FakeSource();
        var engine = Engine(source);
        engine.Tick(At(0));
        source.Throw = new InvalidOperationException("driver stopped");
        for (var i = 1; i <= 5; i++) engine.Tick(At(2 * i));

        source.Throw = null;
        var frame = engine.Tick(At(12));

        Assert.Null(frame.Error);
        Assert.Equal(Level.Green, frame.Overall);
        Assert.Equal(63.4, frame.Rows.Row(PartId.Processor).Gauge("cpu.temp").Value);
    }

    [Fact]
    public void Tick_FailuresThatAreNotInARow_KeepTheLastPicture()
    {
        var source = new FakeSource();
        var engine = Engine(source);
        engine.Tick(At(0));

        Frame last = null!;
        for (var i = 1; i <= 6; i++)
        {
            source.Throw = i % 2 == 1 ? new InvalidOperationException("blip") : null;
            last = engine.Tick(At(2 * i));
            Assert.Equal(Level.Green, last.Overall);
        }
    }
}
