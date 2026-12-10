using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class CoresEngineTests
{
    private static readonly DateTimeOffset Now = Snap.T0;

    private static CoresEngine Engine() => new(CoreSnap.Topology(), new Limit(80, 90));

    private static SlowFacts Slow(SampleSystemFacts facts) => FactsGatherer.Slow(facts, Now);

    private static CoresFrame Calm(CoresEngine engine, IReadOnlyList<bool>? parked = null)
    {
        var facts = new SampleSystemFacts();
        return engine.Update(CoreSnap.SampleLines(), parked ?? facts.ReadParked(), Slow(facts), Now);
    }

    private static CoresFrame Hot(CoresEngine engine)
    {
        var facts = new SampleSystemFacts(hot: true);
        return engine.Update(CoreSnap.SampleLines(hot: true), facts.ReadParked(), Slow(facts), Now);
    }

    private static IEnumerable<CoreCell> Cells(CoresFrame frame) => frame.Halves.SelectMany(h => h.Cores);

    [Fact]
    public void Update_Sample_WorkingAsDesigned()
    {
        var frame = Calm(Engine());

        Assert.Equal(new Verdict(Level.Green, "Working as designed", null), frame.Verdict);
        Assert.Equal("Light use, 1 resting", frame.NowText);
        Assert.Equal(["Cache half (games)", "Speed half"], frame.Halves.Select(h => h.Title));
        Assert.All(frame.Halves, h => Assert.Equal(8, h.Cores.Count));
        Assert.Equal(("58 °C", Level.Green), (frame.Halves[0].TemperatureText, frame.Halves[0].TemperatureLevel));
        Assert.Equal("51 °C", frame.Halves[1].TemperatureText);
        Assert.Equal([10], Cells(frame).Where(c => c.Resting).Select(c => c.Number));
        Assert.Equal(("4.9 GHz", "12%", 12.0), (frame.Halves[0].Cores[0].SpeedText, frame.Halves[0].Cores[0].LoadText, frame.Halves[0].Cores[0].LoadPercent));
        Assert.Equal(("0 of 16 cores have run at full load so far", false), (frame.FullLoadText, frame.FullLoadComplete));
        Assert.Equal(("none", Level.Green), (frame.ErrorsText, frame.ErrorsLevel));
        Assert.All(frame.Ticks, t => Assert.Equal(TickState.Pass, t.State));
    }

    [Fact]
    public void Update_BeforeFirstSlowCheck_SaysChecking()
    {
        var frame = Engine().Update(CoreSnap.SampleLines(), new SampleSystemFacts().ReadParked(), slow: null, Now);

        Assert.Equal(new Verdict(Level.None, "Checking…", null), frame.Verdict);
        Assert.Equal(("not available", Level.None), (frame.ErrorsText, frame.ErrorsLevel));
        Assert.All(frame.Ticks, t => Assert.Equal(TickState.Unavailable, t.State));
        Assert.Equal("4.9 GHz", frame.Halves[0].Cores[0].SpeedText);
    }

    [Fact]
    public void Update_HotSample_AllCoresWorking_AndFullLoadComplete()
    {
        var frame = Hot(Engine());

        Assert.Equal("All cores working — heavy work such as rendering", frame.NowText);
        Assert.Equal(("All 16 cores have run at full load ✓", true), (frame.FullLoadText, frame.FullLoadComplete));
        Assert.Equal(["Top speed 5.1 GHz", "Top speed 5.6 GHz"], frame.Halves.Select(h => h.TopSpeedText));
        Assert.Equal(Level.Green, frame.Verdict.Level);
    }

    [Fact]
    public void Update_RemembersFullLoadAfterTheCoresGoQuiet()
    {
        var engine = Engine();
        Hot(engine);

        var frame = Calm(engine);

        Assert.Equal("Light use, 1 resting", frame.NowText);
        Assert.True(frame.FullLoadComplete);
        Assert.Equal("highest 5.1 GHz · 99%", frame.Halves[0].Cores[0].PeakText);
        Assert.Equal("Top speed 5.6 GHz", frame.Halves[1].TopSpeedText);
    }

    [Fact]
    public void Update_NoSensors_ShowsNotAvailable_AndKeepsMemory()
    {
        var engine = Engine();
        Hot(engine);
        var facts = new SampleSystemFacts();

        var frame = engine.Update([], facts.ReadParked(), Slow(facts), Now);

        Assert.Equal("Core readings are not available", frame.NowText);
        Assert.Equal(16, Cells(frame).Count());
        Assert.All(Cells(frame), c => Assert.Equal(("not available", "not available", null), (c.SpeedText, c.LoadText, c.LoadPercent)));
        Assert.All(frame.Halves, h => Assert.Equal(("not available", Level.None), (h.TemperatureText, h.TemperatureLevel)));
        Assert.Equal(new Verdict(Level.Green, "Working as designed", null), frame.Verdict);
        Assert.Equal("All 16 cores have run at full load ✓", frame.FullLoadText);
    }

    [Fact]
    public void Update_ParkedListTooShort_TreatsCoresAsAwake()
    {
        var frame = Calm(Engine(), parked: [true, true, true, true, true]);

        Assert.Equal([1, 2], Cells(frame).Where(c => c.Resting).Select(c => c.Number));
        Assert.Equal("Light use, 2 resting", frame.NowText);
    }

    [Fact]
    public void Update_ParkedListEmpty_DoesNotClaimNothingIsResting()
    {
        var frame = Calm(Engine(), parked: []);

        Assert.DoesNotContain(Cells(frame), c => c.Resting);
        Assert.Equal("Light use", frame.NowText);
    }

    [Fact]
    public void Update_ParkedListTooShortAndNoneResting_DoesNotClaimNothingIsResting()
    {
        var frame = Calm(Engine(), parked: new bool[5]);

        Assert.Equal("Light use", frame.NowText);
    }

    [Fact]
    public void Update_ParkedListCoversEveryThread_SaysNothingResting()
    {
        var frame = Calm(Engine(), parked: new bool[32]);

        Assert.Equal("Light use, nothing resting", frame.NowText);
    }

    [Fact]
    public void Update_SlowFactsUnknown_IsGreyNotChecking()
    {
        var frame = Engine().Update(CoreSnap.SampleLines(), new bool[32], SlowFacts.Unknown, Now);

        Assert.Equal(Level.None, frame.Verdict.Level);
        Assert.Equal(CoresVerdict.CouldNotCheck, frame.Verdict.Text);
    }

    [Fact]
    public void Update_OnlyOneThreadOfACoreParked_CoreIsAwake()
    {
        var parked = new bool[32];
        parked[4] = true;

        var frame = Calm(Engine(), parked);

        Assert.DoesNotContain(Cells(frame), c => c.Resting);
    }

    [Fact]
    public void Update_ParkedUnknown_NoRestingAndNoSuffix()
    {
        var facts = new SampleSystemFacts();

        var frame = Engine().Update(CoreSnap.SampleLines(), parked: null, Slow(facts), Now);

        Assert.DoesNotContain(Cells(frame), c => c.Resting);
        Assert.Equal("Light use", frame.NowText);
    }

    [Fact]
    public void Update_SpeedWithoutLoad_AndLoadWithoutSpeed()
    {
        var lines = CoreSnap.SampleLines();
        var facts = new SampleSystemFacts();

        var clocksOnly = Engine().Update(lines.Where(l => l.Kind != ReadingKind.Load).ToList(), null, Slow(facts), Now);
        var loadsOnly = Engine().Update(lines.Where(l => l.Kind != ReadingKind.Clock).ToList(), null, Slow(facts), Now);

        Assert.All(Cells(clocksOnly), c => { Assert.EndsWith(" GHz", c.SpeedText); Assert.Equal("not available", c.LoadText); });
        Assert.Equal("Core readings are not available", clocksOnly.NowText);
        Assert.All(Cells(loadsOnly), c => { Assert.Equal("not available", c.SpeedText); Assert.EndsWith("%", c.LoadText); });
        Assert.Equal("Top speed not available", loadsOnly.Halves[0].TopSpeedText);
    }

    [Theory]
    [InlineData(85.0, Level.Amber)]
    [InlineData(92.0, Level.Red)]
    public void Update_HotChiplet_ColoursItsTemperatureOnly(double ccd1, Level expected)
    {
        var lines = CoreSnap.SampleLines().Select(l => l.Name == "CCD1 (Tdie)" ? l with { Value = ccd1 } : l).ToList();
        var facts = new SampleSystemFacts();

        var frame = Engine().Update(lines, facts.ReadParked(), Slow(facts), Now);

        Assert.Equal(expected, frame.Halves[0].TemperatureLevel);
        Assert.Equal(Level.Green, frame.Halves[1].TemperatureLevel);
        Assert.Equal(Level.Green, frame.Verdict.Level);
    }

    [Fact]
    public void Update_ProblemDemo_AmberWithGameModeAdvice()
    {
        var facts = new SampleSystemFacts(problem: true);

        var frame = Engine().Update(CoreSnap.SampleLines(), facts.ReadParked(), Slow(facts), Now);

        Assert.Equal(new Verdict(Level.Amber, "Check set-up", "Turn on Game Mode in Windows Settings › Gaming."), frame.Verdict);
        Assert.Equal(("2 corrected, 0 serious — most recent 4 Dec, core 12", Level.Amber), (frame.ErrorsText, frame.ErrorsLevel));
        Assert.Equal(TickState.Fail, frame.Ticks.Single(t => t.Key == "gamemode").State);
    }

    [Fact]
    public void Update_NoTopology_PlainHalvesFromSensorCount()
    {
        var facts = new SampleSystemFacts();

        var frame = new CoresEngine(null, new Limit(80, 90)).Update(CoreSnap.SampleLines(), facts.ReadParked(), Slow(facts), Now);

        Assert.Equal(["Cores 1–8", "Cores 9–16"], frame.Halves.Select(h => h.Title));
        Assert.Equal([10], Cells(frame).Where(c => c.Resting).Select(c => c.Number));
        // The chip's layout could not be read, so two checks could not be made: grey, never green.
        Assert.Equal([TickState.Unavailable, TickState.Unavailable, TickState.Pass, TickState.Pass], frame.Ticks.Select(t => t.State));
        Assert.Equal(new Verdict(Level.None, "Could not check everything", null), frame.Verdict);
    }

    [Fact]
    public void Update_EqualCacheChip_NotNeededTicksAndGreen()
    {
        var facts = new SampleSystemFacts();
        var engine = new CoresEngine(CoreSnap.Topology(32L << 20, 32L << 20), new Limit(80, 90));

        var frame = engine.Update(CoreSnap.SampleLines(), facts.ReadParked(), Slow(facts), Now);

        Assert.Equal([TickState.NotNeeded, TickState.NotNeeded, TickState.Pass, TickState.Pass], frame.Ticks.Select(t => t.State));
        Assert.Equal(Level.Green, frame.Verdict.Level);
    }

    [Fact]
    public void UseTopology_AfterAFailedStart_ShowsTheRealHalvesAndKeepsMemory()
    {
        var engine = new CoresEngine(null, new Limit(80, 90));
        Hot(engine);

        engine.UseTopology(CoreSnap.Topology());
        var frame = Calm(engine);

        Assert.Equal(["Cache half (games)", "Speed half"], frame.Halves.Select(h => h.Title));
        Assert.Equal(new Verdict(Level.Green, "Working as designed", null), frame.Verdict);
        Assert.Equal(("All 16 cores have run at full load ✓", true), (frame.FullLoadText, frame.FullLoadComplete));
    }

    private sealed class BrokenList : IReadOnlyList<SensorLine>
    {
        public int Count => throw new InvalidOperationException("broken");
        public SensorLine this[int index] => throw new InvalidOperationException("broken");
        public IEnumerator<SensorLine> GetEnumerator() => throw new InvalidOperationException("broken");
        System.Collections.IEnumerator System.Collections.IEnumerable.GetEnumerator() => GetEnumerator();
    }

    [Fact]
    public void Update_SomethingThrows_GreyPageAndAReport_NotAnException()
    {
        // The Temperatures page shares this refresh: a fault here must never take it down.
        var reported = new List<Exception>();
        var facts = new SampleSystemFacts();
        var engine = new CoresEngine(CoreSnap.Topology(), new Limit(80, 90), reported.Add);
        Hot(engine);

        var frame = engine.Update(new BrokenList(), facts.ReadParked(), Slow(facts), Now);

        Assert.Equal(new Verdict(Level.None, "Could not check everything", null), frame.Verdict);
        Assert.Empty(frame.Halves);
        Assert.Equal("Core readings are not available", frame.NowText);
        Assert.All(frame.Ticks, t => Assert.Equal(TickState.Unavailable, t.State));
        Assert.Equal(("not available", Level.None, false), (frame.ErrorsText, frame.ErrorsLevel, frame.FullLoadComplete));
        Assert.IsType<InvalidOperationException>(Assert.Single(reported));

        // ... and the next good refresh carries on, with what was remembered.
        Assert.True(Calm(engine).FullLoadComplete);
    }

    [Fact]
    public void Update_NothingAtAll_EmptyPageNotACrash()
    {
        var frame = new CoresEngine(null, new Limit(80, 90)).Update([], null, null, Now);

        Assert.Empty(frame.Halves);
        Assert.Equal("Core readings are not available", frame.NowText);
        Assert.False(frame.FullLoadComplete);
        Assert.Equal("Checking…", frame.Verdict.Text);
    }
}
