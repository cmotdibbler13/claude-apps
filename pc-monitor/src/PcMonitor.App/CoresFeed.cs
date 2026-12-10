using PcMonitor.Core;

namespace PcMonitor.App;

/// <summary>
/// Supplies the Cores page. The quick facts (which cores are resting) are read on every refresh.
/// The slow ones (set-up checks, the error log) are read on a loop of their own, about once a
/// minute, so a slow or stuck Windows call can never hold up the 2-second refresh.
/// </summary>
internal sealed class CoresFeed : IDisposable
{
    public static readonly TimeSpan SlowInterval = TimeSpan.FromSeconds(60);

    /// <summary>A slow read still running after this long is stuck: its last answers are no longer shown as current.</summary>
    public static readonly TimeSpan SlowLimit = TimeSpan.FromMinutes(5);

    private readonly ISystemFacts _facts;
    private readonly CoresEngine _engine;
    private readonly CancellationTokenSource _stop = new();
    private SlowFacts? _slow;
    private readonly ReadWatch _slowWatch = new();
    private CpuTopology? _topology;   // written by the slow loop, read by the refresh loop
    private CpuTopology? _inUse;      // refresh loop only: the layout the engine was last given

    public CoresFeed(ISystemFacts facts, Limit cpuLimit)
    {
        _facts = facts;
        _topology = _inUse = FactsGatherer.Topology(facts, ErrorLog.WriteOccasionally);
        _engine = new CoresEngine(_inUse, cpuLimit, ErrorLog.WriteOccasionally);

        var token = _stop.Token;
        _ = Task.Run(() => PollLoop.RunAsync(ReadSlow, ErrorLog.WriteOccasionally, SlowInterval, token), token);
    }

    /// <summary>Called from the refresh loop only, one call at a time.</summary>
    public CoresFrame Tick(Frame frame, DateTimeOffset now)
    {
        var topology = Volatile.Read(ref _topology);
        if (topology is not null && !ReferenceEquals(topology, _inUse))
        {
            _engine.UseTopology(topology);
            _inUse = topology;
        }

        var slow = Volatile.Read(ref _slow);
        if (_slowWatch.IsStuck(now, SlowLimit)) slow = SlowFacts.Unknown;   // grey: never old ticks, never "checking" for ever

        return _engine.Update(frame.AllSensors, FactsGatherer.Parked(_facts, ErrorLog.WriteOccasionally), slow, now);
    }

    private Task ReadSlow()
    {
        // The chip's layout never changes, so it is read once. If that read failed or came back
        // without cache sizes, try again each minute until it works: until then the page is grey.
        _slowWatch.Begin(DateTimeOffset.UtcNow);
        try
        {
            if (!CoreLayouts.CacheKnown(Volatile.Read(ref _topology))
                && FactsGatherer.Topology(_facts, ErrorLog.WriteOccasionally) is { } topology)
            {
                Volatile.Write(ref _topology, topology);
            }

            Volatile.Write(ref _slow, FactsGatherer.Slow(_facts, DateTimeOffset.Now, ErrorLog.WriteOccasionally));
        }
        finally
        {
            _slowWatch.End();
        }
        return Task.CompletedTask;
    }

    public void Dispose()
    {
        _stop.Cancel();
        _stop.Dispose();
    }
}
