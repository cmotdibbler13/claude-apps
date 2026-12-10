namespace PcMonitor.Core;

/// <summary>Tells an old answer from a current one, so a stuck Windows call cannot leave yesterday's facts looking live.</summary>
public static class Stale
{
    /// <summary>True when the facts were read longer ago than the limit. A time in the future (the clock was put back) is not stale.</summary>
    public static bool Is(DateTimeOffset readAt, DateTimeOffset now, TimeSpan limit) => now - readAt > limit;
}
