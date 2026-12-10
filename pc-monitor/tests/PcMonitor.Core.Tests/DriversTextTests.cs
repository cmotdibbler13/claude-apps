using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class DriversTextTests
{
    [Fact]
    public void Checked_Today_IsJustTheTime() =>
        Assert.Equal("checked 12:35", DriversText.Checked(DriverSnap.Now.AddMinutes(-5), DriverSnap.Now));

    [Fact]
    public void Checked_AnEarlierDay_NamesTheDay() =>
        Assert.Equal("checked 5 Dec 23:50", DriversText.Checked(DriverSnap.At(12, 5, 23, 50), DriverSnap.Now));

    private static readonly DateTimeOffset Now = DriverSnap.Now;

    [Fact]
    public void Dates_AreBritishAndShort()
    {
        Assert.Equal("4 Dec 23:11", DriversText.When(DriverSnap.At(12, 4, 23, 11)));
        Assert.Equal("4 Dec", DriversText.Day(DriverSnap.At(12, 4, 23, 11)));
        Assert.Equal("21 Nov 2026", DriversText.LongDay(new DateOnly(2026, 11, 21)));
    }

    [Fact]
    public void Ago_CountsCalendarDays()
    {
        Assert.Equal("today", DriversText.Ago(DriverSnap.At(12, 6, 1), Now));
        Assert.Equal("yesterday", DriversText.Ago(DriverSnap.At(12, 5, 22, 19), Now));
        Assert.Equal("2 days ago", DriversText.Ago(DriverSnap.At(12, 4, 23, 11), Now));
    }

    [Fact]
    public void Ago_FutureTime_IsToday() => Assert.Equal("today", DriversText.Ago(DriverSnap.At(12, 9), Now));

    [Fact]
    public void Span_OneDay_SameMonth_AcrossMonths()
    {
        Assert.Equal("on 17 Nov", DriversText.Span(DriverSnap.At(11, 17, 14, 37), DriverSnap.At(11, 17, 15, 1)));
        Assert.Equal("between 14 and 20 Nov", DriversText.Span(DriverSnap.At(11, 14), DriverSnap.At(11, 20)));
        Assert.Equal("between 28 Nov and 3 Dec", DriversText.Span(DriverSnap.At(11, 28), DriverSnap.At(12, 3)));
    }

    [Fact]
    public void Count_SeparatesThousands() => Assert.Equal("1,176", DriversText.Count(1176));

    [Fact]
    public void IsRecent_ExactlySevenDaysOld_IsRecent()
    {
        Assert.True(DriverWindow.IsRecent(Now.AddDays(-7), Now));
        Assert.False(DriverWindow.IsEarlier(Now.AddDays(-7), Now));
    }

    [Fact]
    public void IsRecent_FutureTime_IsRecent() => Assert.True(DriverWindow.IsRecent(Now.AddDays(2), Now));

    [Fact]
    public void IsEarlier_Bounds()
    {
        Assert.True(DriverWindow.IsEarlier(Now.AddDays(-7).AddSeconds(-1), Now));
        Assert.True(DriverWindow.IsEarlier(Now.AddDays(-30), Now));
        Assert.False(DriverWindow.IsEarlier(Now.AddDays(-30).AddSeconds(-1), Now));
        Assert.False(DriverWindow.IsRecent(Now.AddDays(-7).AddSeconds(-1), Now));
    }
}
