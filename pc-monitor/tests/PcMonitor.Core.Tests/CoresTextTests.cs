using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class CoresTextTests
{
    [Theory]
    [InlineData(4949.0, "4.9 GHz")]
    [InlineData(5650.0, "5.7 GHz")]
    [InlineData(999.0, "1.0 GHz")]
    [InlineData(3000.0, "3.0 GHz")]
    [InlineData(null, "not available")]
    public void Speed(double? mhz, string expected) => Assert.Equal(expected, CoresText.Speed(mhz));

    [Theory]
    [InlineData(12.4, "12%")]
    [InlineData(99.5, "100%")]
    [InlineData(0.0, "0%")]
    [InlineData(null, "not available")]
    public void Load(double? percent, string expected) => Assert.Equal(expected, CoresText.Load(percent));

    [Theory]
    [InlineData(48.2, "48 °C")]
    [InlineData(57.5, "58 °C")]
    [InlineData(null, "not available")]
    public void Temperature(double? celsius, string expected) => Assert.Equal(expected, CoresText.Temperature(celsius));

    [Theory]
    [InlineData(16, 16, "All 16 cores have run at full load ✓")]
    [InlineData(3, 16, "3 of 16 cores have run at full load so far")]
    [InlineData(0, 16, "0 of 16 cores have run at full load so far")]
    [InlineData(0, 0, "0 of 0 cores have run at full load so far")]
    public void FullLoad(int done, int total, string expected) => Assert.Equal(expected, CoresText.FullLoad(done, total));

    [Theory]
    [InlineData(5600.0, "Top speed 5.6 GHz")]
    [InlineData(null, "Top speed not available")]
    public void TopSpeed(double? mhz, string expected) => Assert.Equal(expected, CoresText.TopSpeed(mhz));

    [Theory]
    [InlineData(5600.0, 100.0, "highest 5.6 GHz · 100%")]
    [InlineData(5600.0, null, "highest 5.6 GHz")]
    [InlineData(null, 100.0, "highest 100%")]
    [InlineData(null, null, "")]
    public void CorePeak(double? mhz, double? load, string expected) => Assert.Equal(expected, CoresText.CorePeak(mhz, load));

    [Fact]
    public void Numbers_UseBritishFormat_WhateverTheMachineIsSetTo()
    {
        var before = System.Globalization.CultureInfo.CurrentCulture;
        try
        {
            System.Globalization.CultureInfo.CurrentCulture = System.Globalization.CultureInfo.GetCultureInfo("de-DE");
            Assert.Equal("4.9 GHz", CoresText.Speed(4949));
        }
        finally
        {
            System.Globalization.CultureInfo.CurrentCulture = before;
        }
    }
}
