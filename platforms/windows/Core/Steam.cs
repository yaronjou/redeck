using System.Text.RegularExpressions;

namespace Redeck;

/// <summary>The games Steam has installed, from its own small text files: one list of its folders on all drives, one file per game.</summary>
public static partial class Steam
{
    public static List<(string Id, string Name)> Games(string root)
    {
        var folders = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { Path.GetFullPath(root) }; var games = new Dictionary<string, string>();
        foreach (var (k, v) in Pairs(Path.Combine(root, "steamapps", "libraryfolders.vdf"))) if (k == "path" && Path.IsPathFullyQualified(v)) folders.Add(Path.GetFullPath(v));
        foreach (var folder in folders)
        {
            string[] files; try { files = Directory.GetFiles(Path.Combine(folder, "steamapps"), "appmanifest_*.acf"); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { continue; }   // a drive that is not there now
            foreach (var file in files)
            {
                string id = "", name = ""; var state = 0;
                foreach (var (k, v) in Pairs(file)) { if (k == "appid" && id == "") id = v; else if (k == "name" && name == "") name = v; else if (k == "stateflags") _ = int.TryParse(v, out state); }
                if (Digits().IsMatch(id) && name != "" && (state & 4) != 0 && !Tool().IsMatch(name)) games.TryAdd(id, name);   // 4: completely installed
            }
        }
        return [.. games.Select(g => (g.Key, g.Value))];
    }

    /// <summary>The game's cover, as Steam keeps it for its own library. Newer versions of Steam use a folder for each game.</summary>
    public static string? Cover(string root, string id)
    {
        var cache = Path.Combine(root, "appcache", "librarycache"); var own = Path.Combine(cache, id);
        try
        {
            foreach (var name in new[] { "library_600x900.jpg", "library_capsule.jpg", "library_header.jpg", "header.jpg" })
            {
                if (Directory.Exists(own) && Directory.EnumerateFiles(own, name, SearchOption.AllDirectories).FirstOrDefault() is { } found) return found;
                if (File.Exists(Path.Combine(cache, $"{id}_{name}"))) return Path.Combine(cache, $"{id}_{name}");
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        return null;
    }

    private static List<(string, string)> Pairs(string file)
    {
        try { using var s = new StreamReader(new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)); return [.. Pair().Matches(s.ReadToEnd()).Select(m => (m.Groups[1].Value.ToLowerInvariant(), Escaped().Replace(m.Groups[2].Value, "$1")))]; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return []; }
    }
    [GeneratedRegex(@"""([^""\r\n]+)""[ \t]+""((?:[^""\\\r\n]|\\.)*)""")] private static partial Regex Pair();
    [GeneratedRegex(@"\\(.)")] private static partial Regex Escaped();
    [GeneratedRegex(@"^\d{1,10}$")] private static partial Regex Digits();
    [GeneratedRegex(@"^(Steamworks Common Redistributables|Steam Linux Runtime|Proton )", RegexOptions.IgnoreCase)] private static partial Regex Tool();
}
