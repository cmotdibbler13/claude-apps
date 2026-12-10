using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class ProcessorErrorsTests
{
    private static readonly DateTimeOffset Now = Snap.T0.AddDays(40);

    private static HardwareErrorEvent E(double daysAgo, int id, int? apic = null) => new(Now.AddDays(-daysAgo), id, apic);

    private static ErrorSummary Sum(params HardwareErrorEvent[] events) => ProcessorErrors.Summarise(events, Now, CoreSnap.Topology());

    [Fact]
    public void Summarise_NullEvents_NotAvailable() =>
        Assert.Equal(new ErrorSummary(false, 0, 0, "not available", Level.None), ProcessorErrors.Summarise(null, Now, CoreSnap.Topology()));

    [Fact]
    public void Summarise_NoEvents_None() =>
        Assert.Equal(new ErrorSummary(true, 0, 0, "none", Level.Green), Sum());

    [Fact]
    public void Summarise_CorrectedOnly_Amber()
    {
        var s = Sum(E(2, 19), E(9, 19));

        Assert.Equal((true, 2, 0, Level.Amber), (s.Available, s.Corrected, s.Serious, s.Level));
        Assert.StartsWith("2 corrected, 0 serious — most recent ", s.Text);
    }

    [Fact]
    public void Summarise_AnySerious_Red()
    {
        var s = Sum(E(1, 18), E(3, 19));

        Assert.Equal((1, 1, Level.Red), (s.Corrected, s.Serious, s.Level));
        Assert.StartsWith("1 corrected, 1 serious — most recent ", s.Text);
    }

    [Fact]
    public void Summarise_Id29IsSerious_Id28And21AreCorrected()
    {
        var s = Sum(E(1, 29), E(2, 28), E(3, 21), E(4, 20));

        Assert.Equal((2, 2), (s.Corrected, s.Serious));
    }

    [Fact]
    public void Summarise_IgnoresOtherHardwareAndOldEvents()
    {
        Assert.Equal("none", Sum(E(1, 17), E(1, 47), E(1, 1), E(1, 16), E(31, 19), E(30.01, 18)).Text);
        Assert.Equal(1, Sum(E(30, 19)).Corrected);
    }

    [Fact]
    public void Summarise_NamesTheCoreOfTheMostRecentEvent()
    {
        var s = Sum(E(9, 19, apic: 3), E(2, 19, apic: 22));

        Assert.EndsWith(", core 12", s.Text);
    }

    [Fact]
    public void Summarise_UnknownApicId_OmitsCore()
    {
        Assert.DoesNotContain("core", Sum(E(2, 19, apic: 999)).Text);
        Assert.DoesNotContain("core", Sum(E(2, 19)).Text);
        Assert.DoesNotContain("core", ProcessorErrors.Summarise([E(2, 19, apic: 22)], Now, null).Text);
    }

    [Fact]
    public void Summarise_MostRecentIsAnIgnoredEvent_UsesTheMostRecentCountedOne()
    {
        var s = Sum(E(1, 17, apic: 2), E(5, 19, apic: 22));

        Assert.EndsWith(", core 12", s.Text);
    }

    [Fact]
    public void Summarise_FormatsTheDateInBritishStyle()
    {
        var when = new DateTimeOffset(2026, 12, 3, 10, 0, 0, TimeSpan.Zero);

        var s = ProcessorErrors.Summarise([new HardwareErrorEvent(when, 19, null)], when.AddDays(2), null);

        Assert.Equal("1 corrected, 0 serious — most recent 3 Dec", s.Text);
    }

    [Theory]
    [InlineData(18, true)]
    [InlineData(19, true)]
    [InlineData(20, true)]
    [InlineData(21, true)]
    [InlineData(28, true)]
    [InlineData(29, true)]
    [InlineData(17, false)]
    [InlineData(47, false)]
    [InlineData(1, false)]
    public void IsProcessorEvent_OnlyTheSixIds(int eventId, bool expected) =>
        Assert.Equal(expected, ProcessorErrors.IsProcessorEvent(eventId));
}
