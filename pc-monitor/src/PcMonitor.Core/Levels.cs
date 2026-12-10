namespace PcMonitor.Core;

/// <summary>None means there is no value, or no judgement is made about it.</summary>
public enum Level { None = 0, Green = 1, Amber = 2, Red = 3 }

public sealed record Limit(double Amber, double Red)
{
    public bool IsValid =>
        double.IsFinite(Amber) && double.IsFinite(Red) && Amber < Red;

    public Level Classify(double? value)
    {
        if (value is not { } v || double.IsNaN(v)) return Level.None;
        if (v >= Red) return Level.Red;
        if (v >= Amber) return Level.Amber;
        return Level.Green;
    }
}

public sealed record Limits
{
    /// <summary>A drive's reported warning temperature at or below this is treated as nonsense.</summary>
    private const double LowestBelievableDriveWarning = 40;

    public Limit Cpu { get; init; } = new(80, 90);
    public Limit Gpu { get; init; } = new(78, 87);
    public Limit Motherboard { get; init; } = new(60, 75);
    public Limit Memory { get; init; } = new(55, 70);
    public Limit DriveFallback { get; init; } = new(65, 75);
    public double DriveAmberMargin { get; init; } = 10;

    /// <summary>
    /// Amber starts DriveAmberMargin below the drive's own warning temperature and red starts at it.
    /// A drive that reports no believable warning temperature gets the fallback limits.
    /// </summary>
    public Limit ForDrive(double? warningTemperature)
    {
        if (warningTemperature is not { } w || double.IsNaN(w) || w <= LowestBelievableDriveWarning)
            return DriveFallback;
        return new Limit(w - DriveAmberMargin, w);
    }
}
