using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class StaleTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 6, 12, 0, 0, TimeSpan.Zero);
    private static readonly TimeSpan Limit = TimeSpan.FromMinutes(5);

    [Fact]
    public void Is_ReadWithinTheLimit_IsFresh() => Assert.False(Stale.Is(Now.AddMinutes(-5), Now, Limit));

    [Fact]
    public void Is_ReadLongerAgo_IsStale() => Assert.True(Stale.Is(Now.AddMinutes(-5).AddSeconds(-1), Now, Limit));

    /// <summary>The clock was put back: a reading "from the future" is not proof that anything hung.</summary>
    [Fact]
    public void Is_ReadInTheFuture_IsFresh() => Assert.False(Stale.Is(Now.AddHours(1), Now, Limit));
}
