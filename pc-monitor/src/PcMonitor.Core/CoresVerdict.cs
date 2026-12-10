namespace PcMonitor.Core;

/// <summary>The Cores page's headline. Level None is the grey "could not tell" state; Detail is one sentence of advice.</summary>
public sealed record Verdict(Level Level, string Text, string? Detail);

public static class CoresVerdict
{
    public const string Working = "Working as designed";
    public const string CheckSetup = "Check set-up";
    public const string Checking = "Checking…";
    public const string CouldNotCheck = "Could not check everything";

    /// <summary>
    /// The worst state wins: serious errors, then a failed tick, then corrected errors, then
    /// "could not check", and green only when everything was actually read and is fine.
    /// </summary>
    /// <param name="firstCheckDone">False until the first read of the set-up and the error log has finished.</param>
    public static Verdict Decide(IReadOnlyList<SetupTick> ticks, ErrorSummary errors, bool firstCheckDone)
    {
        if (errors.Serious > 0)
            return new Verdict(Level.Red, Count(errors.Serious, "serious"), null);

        if (ticks.FirstOrDefault(t => t.State == TickState.Fail) is { } failed)
            return new Verdict(Level.Amber, CheckSetup, failed.Advice);

        if (errors.Corrected > 0)
            return new Verdict(Level.Amber, Count(errors.Corrected, "corrected"), null);

        if (!firstCheckDone)
            return new Verdict(Level.None, Checking, null);

        if (!errors.Available || ticks.Any(t => t.State == TickState.Unavailable))
            return new Verdict(Level.None, CouldNotCheck, null);

        return new Verdict(Level.Green, Working, null);
    }

    private static string Count(int n, string kind) => n == 1 ? $"1 {kind} error logged" : $"{n} {kind} errors logged";
}
