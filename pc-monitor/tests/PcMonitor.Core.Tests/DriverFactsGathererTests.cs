using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class DriverFactsGathererTests
{
    private static readonly DateTimeOffset Now = DriverSnap.Now;

    private sealed class FakeDrivers : IDriverFacts
    {
        public HashSet<string> Throwing { get; } = [];

        public DateTimeOffset? AskedSince { get; private set; }

        private T Guard<T>(string member, T value) =>
            Throwing.Contains(member) ? throw new InvalidOperationException(member + " failed") : value;

        public IReadOnlyList<DeviceFact> ReadDevices() => Guard(nameof(ReadDevices), (IReadOnlyList<DeviceFact>)DriverSnap.Whitebox());

        public IReadOnlyList<string> ReadDriverServices() => Guard(nameof(ReadDriverServices), (IReadOnlyList<string>)DriverSnap.Services);

        public IReadOnlyList<LogEntry> ReadSystemLog(DateTimeOffset since)
        {
            AskedSince = since;
            return Guard(nameof(ReadSystemLog), (IReadOnlyList<LogEntry>)[DriverSnap.Error("disk", 7, since.AddDays(1))]);
        }

        public IReadOnlyList<DateTimeOffset> ReadCrashDumps() => Guard(nameof(ReadCrashDumps), (IReadOnlyList<DateTimeOffset>)[DriverSnap.At(7, 24)]);
    }

    /// <summary>The sample system facts, whose error log can be made unreadable.</summary>
    private sealed class FakeSystem(bool fail = false) : ISystemFacts
    {
        private readonly SampleSystemFacts _inner = new(problem: true);

        public DateTimeOffset? AskedSince { get; private set; }

        public CpuTopology ReadTopology() => _inner.ReadTopology();
        public IReadOnlyList<bool> ReadParked() => _inner.ReadParked();
        public bool IsOptimiserRunning() => _inner.IsOptimiserRunning();
        public bool IsGameBarInstalled() => _inner.IsGameBarInstalled();
        public bool IsGameModeOn() => _inner.IsGameModeOn();
        public PowerPlan ReadPowerPlan() => _inner.ReadPowerPlan();
        public CoreCount ReadCoreCount() => _inner.ReadCoreCount();

        public IReadOnlyList<HardwareErrorEvent> ReadHardwareErrors(DateTimeOffset since)
        {
            AskedSince = since;
            return fail ? throw new InvalidOperationException("log unreadable") : _inner.ReadHardwareErrors(since);
        }
    }

    [Fact]
    public void Read_AllFine_FillsEveryList_AndAsksForThirtyDays()
    {
        var drivers = new FakeDrivers();
        var system = new FakeSystem();

        var facts = DriverFactsGatherer.Read(drivers, system, Now);

        Assert.Equal(10, facts.Devices!.Count);
        Assert.Equal(DriverSnap.Services, facts.DriverServices);
        Assert.Single(facts.Log!);
        Assert.Equal([DriverSnap.At(7, 24)], facts.CrashDumps);
        Assert.Equal(2, facts.HardwareErrors!.Count);
        Assert.Equal(Now.AddDays(-30), drivers.AskedSince);
        Assert.Equal(Now.AddDays(-30), system.AskedSince);
        Assert.Equal(Now, facts.CheckedAt);
    }

    [Theory]
    [InlineData(nameof(IDriverFacts.ReadDevices))]
    [InlineData(nameof(IDriverFacts.ReadDriverServices))]
    [InlineData(nameof(IDriverFacts.ReadSystemLog))]
    [InlineData(nameof(IDriverFacts.ReadCrashDumps))]
    [InlineData(nameof(ISystemFacts.ReadHardwareErrors))]
    public void Read_OneReaderThrows_OnlyThatListIsNull(string member)
    {
        var drivers = new FakeDrivers();
        drivers.Throwing.Add(member);
        var system = new FakeSystem(fail: member == nameof(ISystemFacts.ReadHardwareErrors));
        var reported = new List<Exception>();

        var facts = DriverFactsGatherer.Read(drivers, system, Now, reported.Add);

        Assert.Equal(member == nameof(IDriverFacts.ReadDevices), facts.Devices is null);
        Assert.Equal(member == nameof(IDriverFacts.ReadDriverServices), facts.DriverServices is null);
        Assert.Equal(member == nameof(IDriverFacts.ReadSystemLog), facts.Log is null);
        Assert.Equal(member == nameof(IDriverFacts.ReadCrashDumps), facts.CrashDumps is null);
        Assert.Equal(member == nameof(ISystemFacts.ReadHardwareErrors), facts.HardwareErrors is null);
        Assert.Single(reported);
    }

    [Fact]
    public void Read_ReportingItselfThrows_StillReturnsTheFacts()
    {
        var drivers = new FakeDrivers();
        drivers.Throwing.Add(nameof(IDriverFacts.ReadDevices));

        var facts = DriverFactsGatherer.Read(drivers, new FakeSystem(), Now, _ => throw new InvalidOperationException("log full"));

        Assert.Null(facts.Devices);
        Assert.NotNull(facts.Log);
    }
}
