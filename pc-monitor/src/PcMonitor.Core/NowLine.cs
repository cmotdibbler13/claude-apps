namespace PcMonitor.Core;

/// <summary>One core as the "Now" sentence sees it.</summary>
public sealed record CoreState(int Number, HalfKind Half, double? LoadPercent, bool Resting);

/// <summary>One plain sentence about what the chip is doing right now.</summary>
public static class NowLine
{
    /// <summary>A core counts as busy at this load or more.</summary>
    public const double BusyPercent = 50;

    /// <summary>"All cores working" once this share of them is busy (14 of 16).</summary>
    private const double AllWorkingShare = 0.875;

    public const string Unavailable = "Core readings are not available";
    public const string AllWorking = "All cores working — heavy work such as rendering";
    public const string CacheWorking = "Cache half working, speed half resting — a game or similar";

    /// <param name="parkingKnown">False when Windows could not say which cores are resting; the sentence then says nothing about resting.</param>
    public static string Describe(IReadOnlyList<CoreState> cores, bool parkingKnown)
    {
        if (!cores.Any(c => c.LoadPercent is not null)) return Unavailable;

        var busy = cores.Count(IsBusy);
        var resting = parkingKnown ? cores.Count(c => c.Resting) : 0;

        if (busy >= Math.Ceiling(cores.Count * AllWorkingShare))
            return resting > 0 ? $"{AllWorking}, {resting} resting" : AllWorking;

        var speedHalf = cores.Where(c => c.Half == HalfKind.Speed).ToList();
        if (parkingKnown && speedHalf.Count > 0 && speedHalf.All(c => c.Resting)
            && cores.Any(c => c.Half == HalfKind.Cache && IsBusy(c)))
            return CacheWorking;

        var sentence = busy switch
        {
            0 => "Light use",
            1 => "1 core busy",
            _ => $"{busy} cores busy",
        };
        if (!parkingKnown) return sentence;
        return resting > 0 ? $"{sentence}, {resting} resting" : $"{sentence}, nothing resting";
    }

    private static bool IsBusy(CoreState core) => core.LoadPercent >= BusyPercent;
}
