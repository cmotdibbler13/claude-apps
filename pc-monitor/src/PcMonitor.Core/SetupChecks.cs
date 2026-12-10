namespace PcMonitor.Core;

public sealed record PowerPlan(string Name, bool IsBalanced);

public sealed record CoreCount(int Enabled, int Total);

/// <summary>What Windows says about the set-up this chip needs. Null means that fact could not be read.</summary>
public sealed record SetupFacts(
    bool? OptimiserRunning,
    bool? GameBarInstalled,
    bool? GameModeOn,
    PowerPlan? PowerPlan,
    CoreCount? CoreCount);

/// <summary>NotNeeded: this chip does not need the check. Unavailable: the answer could not be read.</summary>
public enum TickState { Pass, Fail, NotNeeded, Unavailable }

/// <summary>One yes/no line of the set-up panel. Advice is what to do about it, and is only set on a Fail.</summary>
public sealed record SetupTick(string Key, TickState State, string Text, string? Advice);

/// <summary>The four checks that answer "is the chip set up to use itself properly?"</summary>
public static class SetupChecks
{
    /// <param name="hasCacheHalf">
    /// False for a chip without a bigger-cache half: nothing has to steer games anywhere, so the
    /// optimiser and Game Mode are not needed. Null when the chip's layout could not be read: the
    /// two checks are then "not available", never "not needed".
    /// </param>
    public static IReadOnlyList<SetupTick> Evaluate(SetupFacts? facts, bool? hasCacheHalf) =>
    [
        Optimiser(facts?.OptimiserRunning, hasCacheHalf),
        GameMode(facts?.GameBarInstalled, facts?.GameModeOn, hasCacheHalf),
        Power(facts?.PowerPlan),
        Cores(facts?.CoreCount),
    ];

    private static SetupTick Optimiser(bool? running, bool? hasCacheHalf)
    {
        const string key = "optimiser";
        if (hasCacheHalf == false) return new(key, TickState.NotNeeded, "AMD cache optimiser not needed", null);
        if (hasCacheHalf is null) running = null;
        return running switch
        {
            true => new(key, TickState.Pass, "AMD cache optimiser running", null),
            false => new(key, TickState.Fail, "AMD cache optimiser not running",
                "AMD's cache optimiser is not running. Reinstall the AMD chipset driver."),
            null => new(key, TickState.Unavailable, "AMD cache optimiser: not available", null),
        };
    }

    private static SetupTick GameMode(bool? gameBarInstalled, bool? gameModeOn, bool? hasCacheHalf)
    {
        const string key = "gamemode";
        if (hasCacheHalf == false) return new(key, TickState.NotNeeded, "Game Mode not needed", null);
        if (hasCacheHalf is null) return new(key, TickState.Unavailable, "Game Mode: not available", null);
        if (gameBarInstalled == false)
            return new(key, TickState.Fail, "Xbox Game Bar not installed",
                "Xbox Game Bar is not installed; games may use the wrong half.");
        if (gameModeOn == false)
            return new(key, TickState.Fail, "Game Mode off", "Turn on Game Mode in Windows Settings › Gaming.");
        if (gameBarInstalled == true && gameModeOn == true)
            return new(key, TickState.Pass, "Game Mode on", null);
        return new(key, TickState.Unavailable, "Game Mode: not available", null);
    }

    private static SetupTick Power(PowerPlan? plan)
    {
        const string key = "power";
        if (plan is null) return new(key, TickState.Unavailable, "Power plan: not available", null);
        if (plan.IsBalanced) return new(key, TickState.Pass, "Balanced power plan", null);
        return new(key, TickState.Fail, $"{plan.Name} power plan",
            $"Windows is on the {plan.Name} power plan. AMD recommends Balanced for this chip.");
    }

    private static SetupTick Cores(CoreCount? count)
    {
        const string key = "cores";
        if (count is null) return new(key, TickState.Unavailable, "Cores enabled: not available", null);
        var text = $"{count.Enabled} of {count.Total} cores enabled";
        return count.Enabled >= count.Total
            ? new(key, TickState.Pass, text, null)
            : new(key, TickState.Fail, text, $"Only {count.Enabled} of {count.Total} cores are enabled. Check the BIOS.");
    }
}
