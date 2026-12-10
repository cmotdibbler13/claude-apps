using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class DisplayTextTests
{
    [Theory]
    [InlineData("AMD Ryzen 9 9950X3D", "Ryzen 9 9950X3D")]
    [InlineData("AMD Ryzen 9 9950X3D 16-Core Processor", "Ryzen 9 9950X3D")]
    [InlineData("NVIDIA GeForce RTX 4060 Ti", "RTX 4060 Ti")]
    [InlineData("ASUS ROG CROSSHAIR X870E HERO", "ROG CROSSHAIR X870E HERO")]
    [InlineData("Some Other Board", "Some Other Board")]
    [InlineData("  AMD Ryzen 9 9950X3D  ", "Ryzen 9 9950X3D")]
    [InlineData("", "")]
    public void TidyModel(string name, string expected) =>
        Assert.Equal(expected, DisplayText.TidyModel(name));

    [Theory]
    [InlineData(ReadingKind.Temperature, 63.38, "63.4 °C")]
    [InlineData(ReadingKind.Temperature, 38.0, "38 °C")]
    [InlineData(ReadingKind.Fan, 2242.53, "2,243 rpm")]
    [InlineData(ReadingKind.Load, 13.77, "13.8 %")]
    [InlineData(ReadingKind.Control, 47.45, "47.5 %")]
    [InlineData(ReadingKind.Level, 99.0, "99 %")]
    [InlineData(ReadingKind.Voltage, 1.2134, "1.213 V")]
    [InlineData(ReadingKind.Power, 93.95, "94 W")]
    [InlineData(ReadingKind.Clock, 5485.0, "5,485 MHz")]
    [InlineData(ReadingKind.Other, 54.953, "54.95")]
    public void FormatSensor(ReadingKind kind, double value, string expected) =>
        Assert.Equal(expected, DisplayText.FormatSensor(kind, value));

    [Fact]
    public void FormatSensor_Missing_IsADash()
    {
        Assert.Equal("–", DisplayText.FormatSensor(ReadingKind.Temperature, null));
        Assert.Equal("–", DisplayText.FormatSensor(ReadingKind.Fan, double.NaN));
    }
}
