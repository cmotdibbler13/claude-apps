using PcMonitor.Core;

namespace PcMonitor.App;

/// <summary>
/// Supplies the Drivers page. Drivers and the log change slowly and reading them takes a second or
/// two, so the check runs on a loop of its own, once at start and then every five minutes, and the
/// 2-second refresh only ever picks up the latest finished result.
/// </summary>
internal sealed class DriversFeed : IDisposable
{
    public static readonly TimeSpan SlowInterval = TimeSpan.FromMinutes(5);

    private readonly IDriverFacts _drivers;
    private readonly ISystemFacts _system;
    private readonly CancellationTokenSource _stop = new();
    private DriversFrame _current = DriversEngine.Waiting;

    public DriversFeed(IDriverFacts drivers, ISystemFacts system)
    {
        _drivers = drivers;
        _system = system;

        var token = _stop.Token;
        _ = Task.Run(() => PollLoop.RunAsync(Check, ErrorLog.WriteOccasionally, SlowInterval, token), token);
    }

    /// <summary>The latest finished check; "checking…" until the first one is done.</summary>
    public DriversFrame Current => Volatile.Read(ref _current);

    private Task Check()
    {
        var now = DateTimeOffset.Now;
        var facts = DriverFactsGatherer.Read(_drivers, _system, now, ErrorLog.WriteOccasionally);
        Volatile.Write(ref _current, DriversEngine.Build(facts, now, ErrorLog.WriteOccasionally));
        return Task.CompletedTask;
    }

    public void Dispose()
    {
        _stop.Cancel();
        _stop.Dispose();
    }
}
