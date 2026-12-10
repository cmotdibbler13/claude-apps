namespace PcMonitor.Core;

/// <summary>
/// Canned Windows facts shaped like Whitebox-4, for the tests and the app's demo modes.
/// Healthy by default, with core 10 resting. hot: nothing resting. problem: Game Mode off and
/// two corrected processor errors, to show what a warning looks like.
/// </summary>
public sealed class SampleSystemFacts(bool hot = false, bool problem = false) : ISystemFacts
{
    private const int CoreCountTotal = 16;
    private const long CacheHalfL3 = 96L << 20;
    private const long SpeedHalfL3 = 32L << 20;

    public CpuTopology ReadTopology() =>
        new(Enumerable.Range(1, CoreCountTotal)
            .Select(n =>
            {
                int[] threads = [2 * (n - 1), 2 * (n - 1) + 1];
                return new CoreInfo(n, threads, n <= CoreCountTotal / 2 ? CacheHalfL3 : SpeedHalfL3, threads);
            })
            .ToList());

    public IReadOnlyList<bool> ReadParked()
    {
        var parked = new bool[CoreCountTotal * 2];
        if (!hot) parked[18] = parked[19] = true;   // core 10
        return parked;
    }

    public bool IsOptimiserRunning() => true;

    public bool IsGameBarInstalled() => true;

    public bool IsGameModeOn() => !problem;

    public PowerPlan ReadPowerPlan() => new("Balanced", true);

    public CoreCount ReadCoreCount() => new(CoreCountTotal, CoreCountTotal);

    public IReadOnlyList<HardwareErrorEvent> ReadHardwareErrors(DateTimeOffset since) =>
        problem
            ? [new HardwareErrorEvent(since.AddDays(28), 19, 22), new HardwareErrorEvent(since.AddDays(21), 19, null)]
            : [];
}
