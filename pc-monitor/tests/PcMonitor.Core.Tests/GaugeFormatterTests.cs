using System.Globalization;
using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class GaugeFormatterTests
{
    [Theory]
    [InlineData("cpu.temp", "", 63.4, "°C", "63 °C")]
    [InlineData("cpu.load", "load", 13.8, "%", "load 14%")]
    [InlineData("board.pump", "pump", 2242.0, "rpm", "pump 2,242 rpm")]
    [InlineData("gpu.fans", "fans", 0.0, "rpm", "fans off")]
    [InlineData("gpu.fans", "fans", 1200.0, "rpm", "fans 1,200 rpm")]
    [InlineData("drive:x", "Lexar 1TB", 43.0, "°C", "Lexar 1TB 43 °C")]
    [InlineData("board.memory", "memory", 39.5, "°C", "memory 40 °C")]
    public void Format(string key, string label, double value, string unit, string expected) =>
        Assert.Equal(expected, GaugeFormatter.Format(new Gauge(key, label, value, unit, Level.Green)));

    [Fact]
    public void Format_NullValue()
    {
        Assert.Equal("not available", GaugeFormatter.Format(new Gauge("cpu.temp", "", null, "°C", Level.None)));
        Assert.Equal("pump not available", GaugeFormatter.Format(new Gauge("board.pump", "pump", null, "rpm", Level.None)));
    }

    [Fact]
    public void FormatPeak()
    {
        Assert.Equal("max 71 °C", GaugeFormatter.FormatPeak(new Gauge("cpu.temp", "", 63.4, "°C", Level.Green, Peak: 71.2)));
        Assert.Equal("", GaugeFormatter.FormatPeak(new Gauge("cpu.temp", "", 63.4, "°C", Level.Green)));
    }

    [Fact]
    public void Format_DoesNotDependOnTheMachinesCulture()
    {
        var previous = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("de-DE");
            Assert.Equal("pump 2,242 rpm", GaugeFormatter.Format(new Gauge("board.pump", "pump", 2242, "rpm", Level.Green)));
        }
        finally
        {
            CultureInfo.CurrentCulture = previous;
        }
    }
}
