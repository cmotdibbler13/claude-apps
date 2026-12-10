using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class TrayTextTests
{
    private static IReadOnlyList<PartRow> Rows(Snapshot s) => Summarizer.Summarize(s, new Limits());

    [Fact]
    public void Tooltip_ShowsProcessorAndGraphics() =>
        Assert.Equal("Processor 63 °C · Graphics 56 °C", TrayText.Tooltip(Rows(Snap.Whitebox())));

    [Fact]
    public void Tooltip_MissingValue_IsADash() =>
        Assert.Equal("Processor – · Graphics 56 °C", TrayText.Tooltip(Rows(Snap.Whitebox().Drop("Core (Tctl/Tdie)"))));

    [Fact]
    public void Tooltip_NoRows_IsJustTheAppName() =>
        Assert.Equal("PC Monitor", TrayText.Tooltip([]));

    [Fact]
    public void Tooltip_NeverExceedsTheTrayLimit()
    {
        var text = TrayText.Tooltip(Rows(Snap.Whitebox()));

        Assert.True(text.Length <= 63);
    }

    [Theory]
    [InlineData("Processor", 10, "Processor has stayed in the red for 10 seconds.")]
    [InlineData("Drives", 30, "Drives have stayed in the red for 30 seconds.")]
    [InlineData("Graphics", 1, "Graphics has stayed in the red for 1 second.")]
    [InlineData("Motherboard", 0, "Motherboard is in the red.")]
    public void Notification(string title, int holdSeconds, string expected) =>
        Assert.Equal(expected, TrayText.Notification(title, holdSeconds));
}
