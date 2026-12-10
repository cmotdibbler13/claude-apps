using System.Globalization;

namespace PcMonitor.Core;

/// <summary>Reads the crash code Windows writes into its "unexpected shutdown" entry.</summary>
public static class BugcheckText
{
    /// <summary>
    /// 0 means no crash (the power simply went); any other number is a blue-screen crash. Windows
    /// writes the code unsigned, in decimal or as 0x…, and some real codes are too big for a signed
    /// number: those still come back non-zero. Null when there is no usable number.
    /// </summary>
    public static int? Parse(string? text)
    {
        text = text?.Trim();
        if (string.IsNullOrEmpty(text)) return null;

        var hex = text.StartsWith("0x", StringComparison.OrdinalIgnoreCase);
        return ulong.TryParse(
            hex ? text.AsSpan(2) : text.AsSpan(), hex ? NumberStyles.HexNumber : NumberStyles.None,
            CultureInfo.InvariantCulture, out var code)
            ? code == 0 ? 0 : code <= int.MaxValue ? (int)code : int.MaxValue
            : null;
    }
}
