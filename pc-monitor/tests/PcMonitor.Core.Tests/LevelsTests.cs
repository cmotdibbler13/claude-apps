using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class LevelsTests
{
    [Theory]
    [InlineData(79.9, Level.Green)]
    [InlineData(80.0, Level.Amber)]
    [InlineData(89.9, Level.Amber)]
    [InlineData(90.0, Level.Red)]
    public void Classify_Cpu(double v, Level expected) =>
        Assert.Equal(expected, new Limits().Cpu.Classify(v));

    [Fact]
    public void Classify_NullOrNaN_IsNone()
    {
        Assert.Equal(Level.None, new Limit(80, 90).Classify(null));
        Assert.Equal(Level.None, new Limit(80, 90).Classify(double.NaN));
    }

    [Fact]
    public void ForDrive_UsesDrivesOwnWarning() =>
        Assert.Equal(new Limit(66, 76), new Limits().ForDrive(76));

    [Fact]
    public void ForDrive_Lexar() =>
        Assert.Equal(new Limit(79, 89), new Limits().ForDrive(89));

    [Theory]
    [InlineData(null)]
    [InlineData(0.0)]
    [InlineData(-5.0)]
    [InlineData(10.0)]
    [InlineData(double.NaN)]
    public void ForDrive_MissingOrNonsenseWarning_FallsBack(double? w) =>
        Assert.Equal(new Limit(65, 75), new Limits().ForDrive(w));

    [Fact]
    public void IsValid_RequiresAmberBelowRed()
    {
        Assert.True(new Limit(80, 90).IsValid);
        Assert.False(new Limit(90, 90).IsValid);
        Assert.False(new Limit(95, 90).IsValid);
    }

    [Fact]
    public void Defaults_MatchTheDesign()
    {
        var l = new Limits();
        Assert.Equal(new Limit(80, 90), l.Cpu);
        Assert.Equal(new Limit(78, 87), l.Gpu);
        Assert.Equal(new Limit(60, 75), l.Motherboard);
        Assert.Equal(new Limit(55, 70), l.Memory);
        Assert.Equal(new Limit(65, 75), l.DriveFallback);
        Assert.Equal(10, l.DriveAmberMargin);
    }
}
