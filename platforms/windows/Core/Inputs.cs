using System.Globalization;
using System.Text.RegularExpressions;

namespace Redeck;

/// <summary>What a monitor says about its inputs (DDC/CI, code 60).</summary>
public static partial class Inputs
{
    /// <summary>The numbers in "vcp(02 60(0F 11 12) 62)" of the monitor's own description.</summary>
    public static int[] Listed(string caps)
    {
        var at = caps.IndexOf("vcp", StringComparison.OrdinalIgnoreCase); if (at < 0) return [];
        var depth = 0; var word = ""; var found = new List<int>(); var mine = false;
        foreach (var c in caps[(at + 3)..])
        {
            if (char.IsAsciiHexDigit(c)) { word += c; continue; }
            if (word != "" && depth == 2 && mine && int.TryParse(word, NumberStyles.HexNumber, null, out var n)) found.Add(n);
            if (c == '(') { if (++depth == 2) mine = word == "60"; }
            else if (c == ')') { if (--depth <= 0) break; }
            word = "";
        }
        return [.. found.Distinct()];
    }
    public static string Model(string caps) => ModelText().Match(caps) is { Success: true } m ? m.Groups[1].Value.Trim() : "";

    /// <summary>Some MSI monitors list the usual numbers but use their own: 5 HDMI 1, 6 HDMI 2, 8 USB-C were seen on one; 7 for DisplayPort is a
    /// guess. Such a monitor gives itself away: the input it shows is not one it lists.</summary>
    public static (int Id, string Name)[] Choices(int now, int[] listed)
    {
        if (listed.Length == 0) listed = [0x0F, 0x11, 0x12];
        if (now is >= 5 and <= 8 && !listed.Contains(now))
        {
            var own = listed.Select(n => (Own(n), Name(n))).Where(x => x.Item1 > 0).DistinctBy(x => x.Item1).ToList();
            if (!own.Exists(x => x.Item1 == now)) own.Add((now, now switch { 5 => "HDMI 1", 6 => "HDMI 2", 7 => "DisplayPort", _ => "USB-C" }));   // what it shows now is always there, so there is a way back
            return [.. own];
        }
        return [.. (listed.Contains(now) || now == 0 ? listed : [.. listed, now]).Select(n => (n, Name(n)))];
    }
    private static int Own(int n) => n switch { 0x11 => 5, 0x12 => 6, 0x0F => 7, 0x10 or 0x1B => 8, _ => 0 };
    private static string Name(int n) => n switch { 1 => "VGA", 2 => "VGA 2", 3 => "DVI", 4 => "DVI 2", 0x0F => "DisplayPort", 0x10 => "DisplayPort 2", 0x11 => "HDMI 1", 0x12 => "HDMI 2", 0x1B => "USB-C", _ => $"Input {n}" };
    [GeneratedRegex(@"model\(([^)]{1,40})\)", RegexOptions.IgnoreCase)] private static partial Regex ModelText();
}
