using System.Text.RegularExpressions;

namespace PcMonitor.Core;

/// <summary>Short, unique labels for drives: "Lexar 1TB", "Solidigm (D:)".</summary>
public static partial class DriveNamer
{
    [GeneratedRegex(@"^\d+(TB|GB)$", RegexOptions.IgnoreCase)]
    private static partial Regex Capacity();

    /// <returns>Hardware Id → label.</returns>
    public static IReadOnlyDictionary<string, string> Label(IEnumerable<HardwareInfo> drives)
    {
        var list = drives.ToList();
        var basic = list.Select(d => ShortName(d.Name)).ToList();
        var result = new Dictionary<string, string>();

        for (var i = 0; i < list.Count; i++)
        {
            var label = basic[i];
            var sameLabel = Enumerable.Range(0, list.Count).Where(j => basic[j] == label).ToList();
            if (sameLabel.Count > 1)
            {
                var letters = list[i].DriveLetters;
                label += string.IsNullOrWhiteSpace(letters)
                    ? $" #{sameLabel.IndexOf(i) + 1}"
                    : $" ({letters.Trim()})";
            }
            result[list[i].Id] = label;
        }

        return result;
    }

    private static string ShortName(string name)
    {
        var words = name.Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (words.Length == 0) return "Drive";

        var brand = char.ToUpperInvariant(words[0][0]) + words[0][1..].ToLowerInvariant();
        var capacity = words.Skip(1).LastOrDefault(w => Capacity().IsMatch(w));
        return capacity is null ? brand : $"{brand} {capacity.ToUpperInvariant()}";
    }
}
