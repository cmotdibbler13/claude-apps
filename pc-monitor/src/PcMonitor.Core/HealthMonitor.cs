namespace PcMonitor.Core;

/// <param name="Overall">The worst sustained level across all parts.</param>
/// <param name="StatusText">The headline: "All normal", or which parts need attention.</param>
/// <param name="NewlyRed">Parts whose sustained level has just become red (notify once each).</param>
public sealed record HealthState(Level Overall, string StatusText, IReadOnlyList<PartId> NewlyRed);

/// <summary>Decides the headline and when to notify, from the rows' levels over time.</summary>
public sealed class HealthMonitor(TimeSpan hold)
{
    private static readonly PartId[] Parts = Enum.GetValues<PartId>();

    private readonly Dictionary<PartId, SustainTracker> _trackers =
        Parts.ToDictionary(p => p, _ => new SustainTracker(hold));

    private readonly Dictionary<PartId, string> _titles = Parts.ToDictionary(p => p, p => p.ToString());

    /// <summary>Parts that have already notified and have not been back to green since.</summary>
    private readonly HashSet<PartId> _notified = [];

    public HealthState Update(IReadOnlyList<PartRow> rows, DateTimeOffset now)
    {
        var newlyRed = new List<PartId>();
        var needingAttention = new List<string>();
        var overall = Level.None;

        foreach (var part in Parts)
        {
            var row = rows.FirstOrDefault(r => r.Part == part);
            if (row is not null) _titles[part] = row.Title;

            var sustained = _trackers[part].Update(row?.Level ?? Level.None, now);
            if (sustained > overall) overall = sustained;
            if (sustained >= Level.Amber) needingAttention.Add(_titles[part]);

            if (sustained == Level.Red)
            {
                if (_notified.Add(part)) newlyRed.Add(part);
            }
            else if (sustained <= Level.Green)
            {
                _notified.Remove(part);
            }
        }

        var text = overall switch
        {
            Level.None => "No sensors available",
            Level.Green => "All normal",
            _ => Join(needingAttention) + (needingAttention.Count == 1 ? " needs attention" : " need attention"),
        };

        return new HealthState(overall, text, newlyRed);
    }

    private static string Join(IReadOnlyList<string> names) => names.Count switch
    {
        0 => "",
        1 => names[0],
        _ => string.Join(", ", names.Take(names.Count - 1)) + " and " + names[^1],
    };
}
