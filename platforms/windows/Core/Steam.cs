using System.Text.RegularExpressions;

namespace Redeck;

/// <summary>The games Steam has installed, from its own small text files: one list of its folders on all drives, one file per game.</summary>
public static partial class Steam
{
    public static List<(string Id, string Name)> Games(string root)
    {
        var games = new Dictionary<string, string>();
        foreach (var folder in Folders(root))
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

    /// <summary>The number of a game in an id: ours, or the address the Start menu uses for a game with a shortcut there.</summary>
    public static string? Number(string id) => Id().Match(id) is { Success: true } m ? m.Groups[1].Value : null;

    /// <summary>Pictures of a game, best first: the user's own cover, then what Steam keeps for its library. Its names differ by version and by language
    /// (library_600x900.jpg, 11_library_600x900.jpg, library_capsule_hebrew.jpg), and some are only a row of letters and digits.</summary>
    public static List<string> Covers(string root, string id)
    {
        var found = new List<(int Rank, long Size, string Path)>(); var cache = Path.Combine(root, "appcache", "librarycache"); var all = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, MaxRecursionDepth = 4 };
        void Look(string folder, string pattern, EnumerationOptions how, Func<string, int> rank)
        {
            try { if (Directory.Exists(folder)) foreach (var f in new DirectoryInfo(folder).EnumerateFiles(pattern, how)) if (f.Extension.ToLowerInvariant() is ".jpg" or ".jpeg" or ".png" && rank(f.Name) is var r and >= 0) found.Add((r, -f.Length, f.FullName)); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
        Look(Path.Combine(root, "userdata"), id + "p.*", all, _ => 0); Look(Path.Combine(cache, id), "*", all, Rank); Look(cache, id + "_*", new() { IgnoreInaccessible = true }, n => Rank(n[(id.Length + 1)..]));
        return [.. found.OrderBy(f => f.Rank).ThenBy(f => f.Size).ThenBy(f => f.Path, StringComparer.Ordinal).Select(f => f.Path)];
    }
    private static int Rank(string name)
    {
        name = name.ToLowerInvariant();
        return name.StartsWith("library_600x900") ? 1 : name.StartsWith("library_capsule") ? 2 : name.StartsWith("library_header") || name.StartsWith("header") ? 3 : name.Contains("blur") || name.StartsWith("logo") ? -1 : name.StartsWith("library_hero") ? 5 : 4;
    }

    /// <summary>The game's own program, for a game Steam keeps no picture of.</summary>
    public static string? Program(string root, string id)
    {
        foreach (var folder in Folders(root))
        {
            var apps = Path.Combine(folder, "steamapps"); var about = Pairs(Path.Combine(apps, $"appmanifest_{id}.acf")); string One(string key) => about.FirstOrDefault(p => p.Item1 == key).Item2 ?? "";
            var dir = One("installdir"); if (dir is "" or "." or ".." || dir.IndexOfAny(['/', '\\', ':']) >= 0) continue;
            var home = Path.Combine(apps, "common", dir); var names = new[] { Plain(One("name")), Plain(dir) };
            try
            {
                if (!Directory.Exists(home)) continue;
                var best = new DirectoryInfo(home).EnumerateFiles("*.exe", new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, MaxRecursionDepth = 4 }).Take(2000).Where(f => !Helper().IsMatch(f.Name))
                    .OrderBy(f => names.Contains(Plain(Path.GetFileNameWithoutExtension(f.Name))) ? 0 : 1).ThenBy(f => f.FullName.Count(c => c is '/' or '\\')).ThenByDescending(f => f.Length).FirstOrDefault();
                if (best is not null) return best.FullName;
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
        return null;
    }
    private static string Plain(string name) => new([.. name.ToLowerInvariant().Where(char.IsLetterOrDigit)]);
    private static HashSet<string> Folders(string root)
    {
        var folders = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { Path.GetFullPath(root) };
        foreach (var (k, v) in Pairs(Path.Combine(root, "steamapps", "libraryfolders.vdf"))) if (k == "path" && Path.IsPathFullyQualified(v)) folders.Add(Path.GetFullPath(v));
        return folders;
    }

    private static List<(string, string)> Pairs(string file)
    {
        try { using var s = new StreamReader(new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)); return [.. Pair().Matches(s.ReadToEnd()).Select(m => (m.Groups[1].Value.ToLowerInvariant(), Escaped().Replace(m.Groups[2].Value, "$1")))]; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return []; }
    }
    [GeneratedRegex(@"""([^""\r\n]+)""[ \t]+""((?:[^""\\\r\n]|\\.)*)""")] private static partial Regex Pair();
    [GeneratedRegex(@"\\(.)")] private static partial Regex Escaped();
    [GeneratedRegex(@"^steam:(?://rungameid/)?(\d{1,10})$", RegexOptions.IgnoreCase)] private static partial Regex Id();
    [GeneratedRegex(@"unins|crash|setup|redist|install|prereq|helper|report|launcher|^dx|anticheat|battleye", RegexOptions.IgnoreCase)] private static partial Regex Helper();
    [GeneratedRegex(@"^\d{1,10}$")] private static partial Regex Digits();
    [GeneratedRegex(@"^(Steamworks Common Redistributables|Steam Linux Runtime|Proton )", RegexOptions.IgnoreCase)] private static partial Regex Tool();
}
