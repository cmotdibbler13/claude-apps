namespace PcMonitor.Core;

public readonly record struct ValueRange(double? Min, double? Max);

/// <summary>Remembers the lowest and highest value seen for each key since the app started.</summary>
public sealed class RangeTracker
{
    private readonly Dictionary<string, ValueRange> _ranges = [];

    /// <summary>A null or NaN value leaves the range unchanged.</summary>
    public ValueRange Observe(string key, double? value)
    {
        _ranges.TryGetValue(key, out var range);
        if (value is { } v && !double.IsNaN(v))
        {
            range = new ValueRange(
                range.Min is { } min ? Math.Min(min, v) : v,
                range.Max is { } max ? Math.Max(max, v) : v);
            _ranges[key] = range;
        }
        return range;
    }
}
