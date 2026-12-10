using System.Text.Json;

namespace PcMonitor.Core;

public sealed record Settings
{
    public Limits Limits { get; init; } = new();
    public int RefreshSeconds { get; init; } = 2;
    public int HoldSeconds { get; init; } = 10;
}

/// <summary>Reads and writes the settings file. Loading never throws: anything invalid falls back to its default.</summary>
public static class SettingsStore
{
    private static readonly JsonSerializerOptions Json = new()
    {
        WriteIndented = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
        PropertyNameCaseInsensitive = true,
    };

    public static string DefaultPath { get; } = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PC Monitor", "settings.json");

    public static Settings Load(string path)
    {
        SettingsFile? file;
        try
        {
            if (!File.Exists(path)) return new Settings();
            file = JsonSerializer.Deserialize<SettingsFile>(File.ReadAllText(path), Json);
        }
        catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException or NotSupportedException)
        {
            return new Settings();
        }

        if (file is null) return new Settings();

        var defaults = new Settings();
        var d = defaults.Limits;
        var l = file.Limits;
        return new Settings
        {
            Limits = new Limits
            {
                Cpu = Valid(l?.Cpu, d.Cpu),
                Gpu = Valid(l?.Gpu, d.Gpu),
                Motherboard = Valid(l?.Motherboard, d.Motherboard),
                Memory = Valid(l?.Memory, d.Memory),
                DriveFallback = Valid(l?.DriveFallback, d.DriveFallback),
                DriveAmberMargin = l?.DriveAmberMargin is { } margin && double.IsFinite(margin) && margin >= 0
                    ? margin
                    : d.DriveAmberMargin,
            },
            RefreshSeconds = file.RefreshSeconds is >= 1 and <= 60 ? file.RefreshSeconds.Value : defaults.RefreshSeconds,
            HoldSeconds = file.HoldSeconds is >= 0 and <= 300 ? file.HoldSeconds.Value : defaults.HoldSeconds,
        };
    }

    public static void Save(string path, Settings settings)
    {
        var l = settings.Limits;
        var file = new SettingsFile
        {
            Limits = new LimitsFile
            {
                Cpu = ToFile(l.Cpu),
                Gpu = ToFile(l.Gpu),
                Motherboard = ToFile(l.Motherboard),
                Memory = ToFile(l.Memory),
                DriveFallback = ToFile(l.DriveFallback),
                DriveAmberMargin = l.DriveAmberMargin,
            },
            RefreshSeconds = settings.RefreshSeconds,
            HoldSeconds = settings.HoldSeconds,
        };

        var folder = Path.GetDirectoryName(path);
        if (!string.IsNullOrEmpty(folder)) Directory.CreateDirectory(folder);
        File.WriteAllText(path, JsonSerializer.Serialize(file, Json));
    }

    private static Limit Valid(LimitFile? file, Limit fallback)
    {
        if (file?.Amber is not { } amber || file.Red is not { } red) return fallback;
        var limit = new Limit(amber, red);
        return limit.IsValid ? limit : fallback;
    }

    private static LimitFile ToFile(Limit limit) => new() { Amber = limit.Amber, Red = limit.Red };

    // The on-disk shape. Everything is optional so a partial file loads.
    private sealed class SettingsFile
    {
        public LimitsFile? Limits { get; set; }
        public int? RefreshSeconds { get; set; }
        public int? HoldSeconds { get; set; }
    }

    private sealed class LimitsFile
    {
        public LimitFile? Cpu { get; set; }
        public LimitFile? Gpu { get; set; }
        public LimitFile? Motherboard { get; set; }
        public LimitFile? Memory { get; set; }
        public LimitFile? DriveFallback { get; set; }
        public double? DriveAmberMargin { get; set; }
    }

    private sealed class LimitFile
    {
        public double? Amber { get; set; }
        public double? Red { get; set; }
    }
}
