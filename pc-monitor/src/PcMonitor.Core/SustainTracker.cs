namespace PcMonitor.Core;

/// <summary>
/// Turns a jumpy current level into a sustained one: the sustained level only rises once the
/// current level has stayed at or above the new level for the whole hold time, and only falls
/// once it has stayed at or below it for the whole hold time. A brief spike changes nothing.
/// </summary>
public sealed class SustainTracker(TimeSpan hold)
{
    private readonly List<(DateTimeOffset Time, Level Level)> _samples = [];
    private bool _seeded;

    public Level Sustained { get; private set; } = Level.None;

    public Level Update(Level current, DateTimeOffset now)
    {
        // If the clock has been set back, the old samples say nothing about the new timeline.
        if (_samples.Count > 0 && now < _samples[^1].Time) _samples.Clear();

        _samples.Add((now, current));

        if (!_seeded)
        {
            // Start from what we see, except that amber and red must still be held to count.
            _seeded = true;
            Sustained = current > Level.Green ? Level.Green : current;
        }

        // The window is everything newer than (now - hold), plus the sample that was in force
        // when the window opened. Without such a sample we have not watched for long enough.
        var windowStart = now - hold;
        var anchor = _samples.FindLastIndex(s => s.Time <= windowStart);
        if (anchor < 0) return Sustained;
        _samples.RemoveRange(0, anchor);

        var lowest = _samples.Min(s => s.Level);
        var highest = _samples.Max(s => s.Level);
        if (lowest > Sustained) Sustained = lowest;
        else if (highest < Sustained) Sustained = highest;

        return Sustained;
    }
}
