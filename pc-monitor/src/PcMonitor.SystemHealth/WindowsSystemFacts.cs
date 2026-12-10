using PcMonitor.Core;

namespace PcMonitor.SystemHealth;

/// <summary>
/// The real answers, from Windows. Reads only: nothing here changes parking, the power plan,
/// a service or a setting. A member that cannot get its answer throws, and the caller shows
/// that one item as "not available".
/// </summary>
public sealed class WindowsSystemFacts : ISystemFacts
{
    private CoreCount? _coreCount;

    public CpuTopology ReadTopology() => Topology.Read();

    public IReadOnlyList<bool> ReadParked() => CpuSets.ReadParked();

    public bool IsOptimiserRunning() => SetupReaders.IsOptimiserRunning();

    public bool IsGameBarInstalled() => SetupReaders.IsGameBarInstalled();

    public bool IsGameModeOn() => SetupReaders.IsGameModeOn();

    public PowerPlan ReadPowerPlan() => SetupReaders.ReadPowerPlan();

    /// <summary>Asked once: the number of cores cannot change while the PC is on. A failed or doubtful read is tried again next time.</summary>
    public CoreCount ReadCoreCount()
    {
        if (_coreCount is { } known) return known;
        var count = SetupReaders.ReadCoreCount();
        if (count.Enabled > 0) _coreCount = count;
        return count;
    }

    public IReadOnlyList<HardwareErrorEvent> ReadHardwareErrors(DateTimeOffset since) => WheaLog.Read(since);
}
