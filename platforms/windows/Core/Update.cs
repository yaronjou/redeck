using System.Security.Cryptography;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Redeck;

/// <summary>A newer Redeck.exe: its number, the SHA-256 of the file and a line about what is new.</summary>
public sealed partial record NewVersion(Version Number, string Hash, string News)
{
    /// <summary>Reads version.json. Null when it is not newer than this one, or not understood.</summary>
    public static NewVersion? Read(JsonNode? n, Version mine)
    {
        if (!Plain().IsMatch(n.Text("version")) || !Hex().IsMatch(n.Text("sha256"))) return null;
        var v = Version.Parse(n.Text("version")); return v > new Version(mine.Major, mine.Minor, mine.Build) ? new(v, n.Text("sha256"), n.Text("news").Cut(200)) : null;
    }
    /// <summary>Writes the file, and keeps it only when it is the one that was announced.</summary>
    public async Task<bool> Save(Stream from, string file, CancellationToken stop)
    {
        try
        {
            await using (var to = File.Create(file)) await from.CopyToAsync(to, stop);
            await using (var s = File.OpenRead(file)) if (Convert.ToHexString(await SHA256.HashDataAsync(s, stop)).Equals(Hash, StringComparison.OrdinalIgnoreCase)) return true;
        }
        catch { File.Delete(file); throw; }
        File.Delete(file); return false;
    }
    [GeneratedRegex(@"^\d{1,5}\.\d{1,5}\.\d{1,5}$")] private static partial Regex Plain();
    [GeneratedRegex("^[0-9a-fA-F]{64}$")] private static partial Regex Hex();
}
