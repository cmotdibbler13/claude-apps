using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public sealed class SettingsStoreTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "PcMonitorTests", Guid.NewGuid().ToString("N"));

    private string File => Path.Combine(_dir, "nested", "settings.json");

    private void Write(string json)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(File)!);
        System.IO.File.WriteAllText(File, json);
    }

    public void Dispose()
    {
        if (Directory.Exists(_dir)) Directory.Delete(_dir, recursive: true);
    }

    [Fact]
    public void Load_MissingFile_ReturnsDefaults() =>
        Assert.Equal(new Settings(), SettingsStore.Load(File));

    [Theory]
    [InlineData("{ not json")]
    [InlineData("")]
    [InlineData("null")]
    [InlineData("[1, 2, 3]")]
    [InlineData("{\"Limits\": 5}")]
    public void Load_CorruptFile_ReturnsDefaults(string content)
    {
        Write(content);

        Assert.Equal(new Settings(), SettingsStore.Load(File));
    }

    [Fact]
    public void SaveThenLoad_RoundTrips()
    {
        var settings = new Settings
        {
            Limits = new Limits { Cpu = new Limit(70, 85), DriveAmberMargin = 5 },
            RefreshSeconds = 5,
            HoldSeconds = 30,
        };

        SettingsStore.Save(File, settings);

        Assert.Equal(settings, SettingsStore.Load(File));
    }

    [Fact]
    public void Save_WritesReadableIndentedJson()
    {
        SettingsStore.Save(File, new Settings());

        var text = System.IO.File.ReadAllText(File);
        Assert.Contains("\n", text);
        Assert.Contains("\"Cpu\"", text);
        Assert.Contains("\"Amber\": 80", text);
    }

    [Fact]
    public void Load_AmberNotBelowRed_UsesDefaultForThatLimit()
    {
        Write("""{"Limits":{"Cpu":{"Amber":95,"Red":90},"Gpu":{"Amber":70,"Red":80}}}""");

        var limits = SettingsStore.Load(File).Limits;

        Assert.Equal(new Limit(80, 90), limits.Cpu);
        Assert.Equal(new Limit(70, 80), limits.Gpu);
    }

    [Fact]
    public void Load_PartialFile_FillsTheRestWithDefaults()
    {
        Write("""{"Limits":{"Gpu":{"Amber":70,"Red":80}}}""");

        var settings = SettingsStore.Load(File);

        Assert.Equal(new Limit(70, 80), settings.Limits.Gpu);
        Assert.Equal(new Limit(80, 90), settings.Limits.Cpu);
        Assert.Equal(new Limit(65, 75), settings.Limits.DriveFallback);
        Assert.Equal(2, settings.RefreshSeconds);
        Assert.Equal(10, settings.HoldSeconds);
    }

    [Fact]
    public void Load_NullLimit_UsesDefault()
    {
        Write("""{"Limits":{"Cpu":null,"Memory":{"Amber":50,"Red":60}}}""");

        var limits = SettingsStore.Load(File).Limits;

        Assert.Equal(new Limit(80, 90), limits.Cpu);
        Assert.Equal(new Limit(50, 60), limits.Memory);
    }

    [Fact]
    public void Load_NegativeDriveMargin_UsesTen()
    {
        Write("""{"Limits":{"DriveAmberMargin":-3}}""");

        Assert.Equal(10, SettingsStore.Load(File).Limits.DriveAmberMargin);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(999)]
    [InlineData(-1)]
    public void Load_SillyRefresh_UsesTwoSeconds(int refresh)
    {
        Write($$"""{"RefreshSeconds":{{refresh}}}""");

        Assert.Equal(2, SettingsStore.Load(File).RefreshSeconds);
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(301)]
    public void Load_SillyHold_UsesTenSeconds(int hold)
    {
        Write($$"""{"HoldSeconds":{{hold}}}""");

        Assert.Equal(10, SettingsStore.Load(File).HoldSeconds);
    }

    [Fact]
    public void Load_AcceptsCommentsAndTrailingCommas()
    {
        Write("""
            {
              // hotter limit for the graphics card
              "Limits": { "Gpu": { "Amber": 80, "Red": 88 }, },
            }
            """);

        Assert.Equal(new Limit(80, 88), SettingsStore.Load(File).Limits.Gpu);
    }

    [Fact]
    public void DefaultPath_IsInAppData()
    {
        Assert.EndsWith(Path.Combine("PC Monitor", "settings.json"), SettingsStore.DefaultPath);
        Assert.StartsWith(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), SettingsStore.DefaultPath);
    }
}
