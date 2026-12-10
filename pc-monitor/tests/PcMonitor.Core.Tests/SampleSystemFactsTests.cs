using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class SampleSystemFactsTests
{
    [Fact]
    public void Topology_IsShapedLikeThe9950X3D()
    {
        var cores = new SampleSystemFacts().ReadTopology().Cores;

        Assert.Equal(16, cores.Count);
        Assert.Equal(new[] { 22, 23 }, cores[11].Threads);
        Assert.Equal(new[] { 22, 23 }, cores[11].ApicIds);
        Assert.All(cores.Take(8), c => Assert.Equal(96L << 20, c.L3Bytes));
        Assert.All(cores.Skip(8), c => Assert.Equal(32L << 20, c.L3Bytes));
    }

    [Fact]
    public void Calm_OnlyCoreTenIsResting()
    {
        var parked = new SampleSystemFacts().ReadParked();

        Assert.Equal(32, parked.Count);
        Assert.Equal([18, 19], Enumerable.Range(0, 32).Where(i => parked[i]));
    }

    [Fact]
    public void Hot_NothingIsResting() =>
        Assert.DoesNotContain(true, new SampleSystemFacts(hot: true).ReadParked());

    [Fact]
    public void Problem_GameModeOffAndTwoCorrectedErrors()
    {
        var facts = new SampleSystemFacts(problem: true);
        var since = Snap.T0.AddDays(-30);

        Assert.False(facts.IsGameModeOn());
        Assert.Equal(
            [new HardwareErrorEvent(since.AddDays(28), 19, 22), new HardwareErrorEvent(since.AddDays(21), 19, null)],
            facts.ReadHardwareErrors(since));
    }

    [Fact]
    public void Healthy_NoErrorsAndEverythingOn()
    {
        var facts = new SampleSystemFacts();

        Assert.True(facts.IsOptimiserRunning() && facts.IsGameBarInstalled() && facts.IsGameModeOn());
        Assert.Equal(new PowerPlan("Balanced", true), facts.ReadPowerPlan());
        Assert.Equal(new CoreCount(16, 16), facts.ReadCoreCount());
        Assert.Empty(facts.ReadHardwareErrors(Snap.T0));
    }
}
