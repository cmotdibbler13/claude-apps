namespace PcMonitor.Core;

/// <summary>
/// What only Windows can say about the processor and its set-up. Reading is all it does.
/// Any member may throw (a refused query, an unreadable log); callers go through FactsGatherer.
/// </summary>
public interface ISystemFacts
{
    CpuTopology ReadTopology();

    /// <summary>One entry per thread, in Windows' numbering from 0; true means Windows is resting ("parking") it.</summary>
    IReadOnlyList<bool> ReadParked();

    bool IsOptimiserRunning();

    bool IsGameBarInstalled();

    bool IsGameModeOn();

    PowerPlan ReadPowerPlan();

    CoreCount ReadCoreCount();

    /// <summary>Hardware errors Windows has logged since the given time, about any hardware.</summary>
    IReadOnlyList<HardwareErrorEvent> ReadHardwareErrors(DateTimeOffset since);
}

/// <summary>The facts that are read about once a minute. Errors is null when the log could not be read.</summary>
public sealed record SlowFacts(SetupFacts Setup, IReadOnlyList<HardwareErrorEvent>? Errors)
{
    /// <summary>Nothing known: what the page is given when the last answers are too old to trust.</summary>
    public static SlowFacts Unknown { get; } = new(new SetupFacts(null, null, null, null, null), null);
}

/// <summary>
/// Reads the facts without ever throwing. A member that fails becomes null, which the page shows
/// as "not available" for that one item; everything else carries on.
/// </summary>
public static class FactsGatherer
{
    public static CpuTopology? Topology(ISystemFacts facts, Action<Exception>? report = null) =>
        Try(facts.ReadTopology, report);

    public static IReadOnlyList<bool>? Parked(ISystemFacts facts, Action<Exception>? report = null) =>
        Try(facts.ReadParked, report);

    public static SlowFacts Slow(ISystemFacts facts, DateTimeOffset now, Action<Exception>? report = null)
    {
        var setup = new SetupFacts(
            TryValue(facts.IsOptimiserRunning, report),
            TryValue(facts.IsGameBarInstalled, report),
            TryValue(facts.IsGameModeOn, report),
            Try(facts.ReadPowerPlan, report),
            Try(facts.ReadCoreCount, report));
        var since = now.AddDays(-ProcessorErrors.Days);
        return new SlowFacts(setup, Try(() => facts.ReadHardwareErrors(since), report));
    }

    private static T? Try<T>(Func<T> read, Action<Exception>? report) where T : class
    {
        try
        {
            return read();
        }
        catch (Exception ex)
        {
            Report(report, ex);
            return null;
        }
    }

    private static T? TryValue<T>(Func<T> read, Action<Exception>? report) where T : struct
    {
        try
        {
            return read();
        }
        catch (Exception ex)
        {
            Report(report, ex);
            return null;
        }
    }

    private static void Report(Action<Exception>? report, Exception ex)
    {
        try
        {
            report?.Invoke(ex);
        }
        catch (Exception)
        {
            // Reporting is best effort.
        }
    }
}
