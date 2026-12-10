namespace PcMonitor.Core;

/// <summary>
/// Notices a slow read that never comes back. Only a read that is still running counts: a long gap
/// between reads (the PC was asleep) is not a fault, and the last answers still stand.
/// Safe to use from two threads: one begins and ends reads, the other asks.
/// </summary>
public sealed class ReadWatch
{
    private long _startedTicks;   // UTC ticks when the running read began; 0 when none is running

    public void Begin(DateTimeOffset now) => Volatile.Write(ref _startedTicks, now.UtcTicks);

    public void End() => Volatile.Write(ref _startedTicks, 0);

    public bool IsStuck(DateTimeOffset now, TimeSpan limit)
    {
        var started = Volatile.Read(ref _startedTicks);
        return started != 0 && Stale.Is(new DateTimeOffset(started, TimeSpan.Zero), now, limit);
    }
}

/// <summary>
/// Keeps count while a long list is read one item at a time. A few unreadable items may be left
/// out; if nothing could be read, or too many could not, the whole read is not to be trusted and
/// must fail, so the page says "not available" instead of "no errors".
/// </summary>
public sealed class SkipTally(int allowed = 5)
{
    private int _kept;
    private int _skipped;
    private Exception? _first;

    public void Kept() => _kept++;

    public void Skipped(Exception cause)
    {
        _skipped++;
        _first ??= cause;
    }

    public void Check()
    {
        if (_skipped > allowed || (_skipped > 0 && _kept == 0))
            throw new InvalidOperationException($"{_skipped} entries could not be read ({_kept} could).", _first);
    }
}
