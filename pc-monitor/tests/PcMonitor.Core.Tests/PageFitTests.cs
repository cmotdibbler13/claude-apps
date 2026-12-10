using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class PageFitTests
{
    [Theory]
    [InlineData(1392, 749, 300)]   // a tall screen: the list gets its full height
    [InlineData(1032, 787, 237)]   // a 1080-high screen: whatever is left, less a small gap
    [InlineData(1032, 1000, 120)]  // hardly any room: still tall enough to read a few lines
    [InlineData(1032, 2000, 120)]
    public void ListHeight_FitsTheScreen(double screen, double rest, double expected) =>
        Assert.Equal(expected, PageFit.ListHeight(screen, rest));

    [Theory]
    [InlineData(double.NaN, 700)]
    [InlineData(1032, double.NaN)]
    [InlineData(0, 700)]
    public void ListHeight_UnknownSizes_UseTheFullHeight(double screen, double rest) =>
        Assert.Equal(PageFit.MaxList, PageFit.ListHeight(screen, rest));
}
