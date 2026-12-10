using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class FactsGathererTests
{
    private static readonly DateTimeOffset Now = Snap.T0;

    /// <summary>The sample facts, with chosen members made to fail the way a Windows call can.</summary>
    private sealed class FakeFacts : ISystemFacts
    {
        private readonly SampleSystemFacts _inner = new();

        public HashSet<string> Throwing { get; } = [];

        public DateTimeOffset? AskedSince { get; private set; }

        private T Guard<T>(string member, Func<T> read) =>
            Throwing.Contains(member) ? throw new InvalidOperationException(member + " failed") : read();

        public CpuTopology ReadTopology() => Guard(nameof(ReadTopology), _inner.ReadTopology);
        public IReadOnlyList<bool> ReadParked() => Guard(nameof(ReadParked), _inner.ReadParked);
        public bool IsOptimiserRunning() => Guard(nameof(IsOptimiserRunning), _inner.IsOptimiserRunning);
        public bool IsGameBarInstalled() => Guard(nameof(IsGameBarInstalled), _inner.IsGameBarInstalled);
        public bool IsGameModeOn() => Guard(nameof(IsGameModeOn), _inner.IsGameModeOn);
        public PowerPlan ReadPowerPlan() => Guard(nameof(ReadPowerPlan), _inner.ReadPowerPlan);
        public CoreCount ReadCoreCount() => Guard(nameof(ReadCoreCount), _inner.ReadCoreCount);

        public IReadOnlyList<HardwareErrorEvent> ReadHardwareErrors(DateTimeOffset since)
        {
            AskedSince = since;
            return Guard(nameof(ReadHardwareErrors), () => _inner.ReadHardwareErrors(since));
        }
    }

    [Fact]
    public void Slow_AllReadable_CarriesEveryFact()
    {
        var slow = FactsGatherer.Slow(new FakeFacts(), Now);

        Assert.Equal(new SetupFacts(true, true, true, new PowerPlan("Balanced", true), new CoreCount(16, 16)), slow.Setup);
        Assert.NotNull(slow.Errors);
        Assert.Empty(slow.Errors);
    }

    [Fact]
    public void Slow_OneReaderThrows_OnlyThatItemIsNull()
    {
        var facts = new FakeFacts { Throwing = { nameof(ISystemFacts.IsGameModeOn) } };
        var reported = new List<Exception>();

        var slow = FactsGatherer.Slow(facts, Now, reported.Add);

        Assert.Equal(new SetupFacts(true, true, null, new PowerPlan("Balanced", true), new CoreCount(16, 16)), slow.Setup);
        Assert.NotNull(slow.Errors);
        Assert.Equal("IsGameModeOn failed", Assert.Single(reported).Message);
    }

    [Fact]
    public void Slow_EveryReaderThrows_EverythingNull_AndNothingEscapes()
    {
        var facts = new FakeFacts();
        foreach (var member in typeof(ISystemFacts).GetMethods()) facts.Throwing.Add(member.Name);

        var slow = FactsGatherer.Slow(facts, Now);

        Assert.Equal(new SetupFacts(null, null, null, null, null), slow.Setup);
        Assert.Null(slow.Errors);
    }

    [Fact]
    public void Slow_EventLogThrows_ErrorsNull_SetupIntact()
    {
        var facts = new FakeFacts { Throwing = { nameof(ISystemFacts.ReadHardwareErrors) } };

        var slow = FactsGatherer.Slow(facts, Now);

        Assert.Null(slow.Errors);
        Assert.Equal(true, slow.Setup.OptimiserRunning);
    }

    [Fact]
    public void Slow_AsksForThirtyDaysBack()
    {
        var facts = new FakeFacts();

        FactsGatherer.Slow(facts, Now);

        Assert.Equal(Now.AddDays(-30), facts.AskedSince);
    }

    [Fact]
    public void Slow_AReportThatThrows_DoesNotEscape()
    {
        var facts = new FakeFacts { Throwing = { nameof(ISystemFacts.ReadPowerPlan) } };

        var slow = FactsGatherer.Slow(facts, Now, _ => throw new InvalidOperationException("logging failed"));

        Assert.Null(slow.Setup.PowerPlan);
    }

    [Fact]
    public void Topology_Throws_Null() =>
        Assert.Null(FactsGatherer.Topology(new FakeFacts { Throwing = { nameof(ISystemFacts.ReadTopology) } }));

    [Fact]
    public void Topology_Readable_IsPassedOn() =>
        Assert.Equal(16, FactsGatherer.Topology(new FakeFacts())!.Cores.Count);

    [Fact]
    public void Parked_Throws_Null() =>
        Assert.Null(FactsGatherer.Parked(new FakeFacts { Throwing = { nameof(ISystemFacts.ReadParked) } }));

    [Fact]
    public void Parked_Readable_IsPassedOn() =>
        Assert.Equal(32, FactsGatherer.Parked(new FakeFacts())!.Count);
}
