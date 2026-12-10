using PcMonitor.Core;

namespace PcMonitor.Core.Tests;

public class BugcheckTextTests
{
    [Theory]
    [InlineData("0", 0)]
    [InlineData(" 0 ", 0)]
    [InlineData("26", 26)]
    [InlineData("0x1a", 26)]
    [InlineData("0X0000001A", 26)]
    public void Parse_OrdinaryCodes(string text, int expected) => Assert.Equal(expected, BugcheckText.Parse(text));

    /// <summary>Windows writes the code as an unsigned number; the big ones (0xC000021A) are real crashes too.</summary>
    [Theory]
    [InlineData("3221226010")]
    [InlineData("0xC000021A")]
    [InlineData("3735936685")]
    public void Parse_CodesAboveTheSignedRange_AreStillACrash(string text)
    {
        var code = BugcheckText.Parse(text);

        Assert.NotNull(code);
        Assert.NotEqual(0, code);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("  ")]
    [InlineData("power")]
    [InlineData("0x")]
    public void Parse_NothingUsable_IsNull(string? text) => Assert.Null(BugcheckText.Parse(text));
}
