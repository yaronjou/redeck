using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Win32;

namespace Redeck;

/// <summary>Everything in the Start menu (the shell's own "Applications" folder: desktop programs and Store apps alike), and what it leaves out:
/// registered browsers, shortcuts to programs and Steam's games. A phone can open only what is listed here; it sends an id, never a path.</summary>
internal sealed class Apps
{
    private readonly object gate = new(); private Dictionary<string, string> names = [], files = []; private DateTime readAt;
    private readonly Dictionary<string, byte[]> icons = []; private readonly Dictionary<string, string> programs = [];   // programs: icons of the mixer's rows

    public Dictionary<string, string> All()
    {
        lock (gate)
        {
            if (DateTime.UtcNow - readAt < TimeSpan.FromMinutes(2)) return names;
            readAt = DateTime.UtcNow; var found = new Dictionary<string, string>();
            Native.SHCreateItemFromParsingName("shell:AppsFolder", 0, typeof(Native.IShellItem).GUID, out var folder);
            ((Native.IShellItem)folder).BindToHandler(0, new("94f60519-2850-4924-aa5a-d15e84868039"), typeof(Native.IEnumShellItems).GUID, out var list);
            while (((Native.IEnumShellItems)list).Next(1, out var item, out var got) == 0 && got == 1 && item is not null)
            {
                string name, id; try { item.GetDisplayName(0, out name); item.GetDisplayName(0x80018001, out id); } catch (Exception e) when (e is COMException or ArgumentException or IOException) { continue; }   // one odd entry must not hide the others
                if (id.StartsWith("http", StringComparison.OrdinalIgnoreCase) || name.Contains("uninstall", StringComparison.OrdinalIgnoreCase)) continue;
                found.TryAdd(id, name);
            }
            var more = new Dictionary<string, string>(); var have = found.Values.ToHashSet(StringComparer.OrdinalIgnoreCase);
            foreach (var (name, path) in Elsewhere(have)) if (have.Add(name)) { found["file:" + name] = name; more["file:" + name] = path; }
            games = 0; foreach (var (id, name) in SteamRoot() is { } root ? Steam.Games(root) : []) if (have.Add(name)) { found["steam:" + id] = name; more["steam:" + id] = "steam://rungameid/" + id; games++; }
            files = more; return names = found;
        }
    }
    /// <summary>For the check: how many came from outside the Start menu's own list.</summary>
    public int Extra => files.Count;
    public int Games => games; private int games;

    private static string? SteamRoot()
    {
        using var mine = Registry.CurrentUser.OpenSubKey(@"Software\Valve\Steam"); using var all = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\WOW6432Node\Valve\Steam");
        return new[] { mine?.GetValue("SteamPath") as string, all?.GetValue("InstallPath") as string }.FirstOrDefault(p => !string.IsNullOrEmpty(p) && Directory.Exists(p));
    }

    /// <summary>A browser installed for one folder only, or a program with just a desktop icon, is not in the shell's list.</summary>
    private static List<(string Name, string Path)> Elsewhere(HashSet<string> have)
    {
        var list = new List<(string, string)>();
        foreach (var (hive, view) in new[] { (RegistryHive.CurrentUser, RegistryView.Default), (RegistryHive.LocalMachine, RegistryView.Registry64), (RegistryHive.LocalMachine, RegistryView.Registry32) })
            try
            {
                using var root = RegistryKey.OpenBaseKey(hive, view); using var all = root.OpenSubKey(@"SOFTWARE\Clients\StartMenuInternet"); if (all is null) continue;
                foreach (var key in all.GetSubKeyNames())
                {
                    using var k = all.OpenSubKey(key); using var c = k?.OpenSubKey(@"shell\open\command"); if (c?.GetValue(null) is not string command) continue;
                    var exe = command.StartsWith('"') ? command.Split('"')[1] : command; var name = k!.GetValue(null) as string is { Length: > 0 } n ? n : key;
                    if (name != "Internet Explorer" && key != "IEXPLORE.EXE" && exe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) && File.Exists(exe)) list.Add((name, exe));
                }
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException) { }
        if (Type.GetTypeFromProgID("WScript.Shell") is not { } type) return list;
        dynamic shell = Activator.CreateInstance(type)!;
        try
        {
            foreach (var f in new[] { Environment.SpecialFolder.DesktopDirectory, Environment.SpecialFolder.CommonDesktopDirectory, Environment.SpecialFolder.StartMenu, Environment.SpecialFolder.CommonStartMenu })
            {
                var folder = Environment.GetFolderPath(f); if (folder == "" || !Directory.Exists(folder)) continue;
                var deep = f is Environment.SpecialFolder.StartMenu or Environment.SpecialFolder.CommonStartMenu;
                foreach (var link in Directory.EnumerateFiles(folder, "*.lnk", new EnumerationOptions { RecurseSubdirectories = deep, IgnoreInaccessible = true }))
                {
                    var name = Path.GetFileNameWithoutExtension(link); if (have.Contains(name) || name.Contains("uninstall", StringComparison.OrdinalIgnoreCase)) continue;
                    try { string target = shell.CreateShortcut(link).TargetPath; if (target.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) && File.Exists(target)) list.Add((name, link)); }
                    catch (Exception e) when (e is COMException or IOException or ArgumentException) { }
                }
            }
        }
        finally { Marshal.ReleaseComObject(shell); }
        return list;
    }
    /// <summary>Where the shell finds it.</summary>
    private string Place(string id) { lock (gate) return files.TryGetValue(id, out var f) ? f : "shell:AppsFolder\\" + id; }
    public JsonObject List() => new() { ["selected"] = new JsonArray(), ["all"] = new JsonArray([.. All().OrderBy(a => a.Value, StringComparer.CurrentCultureIgnoreCase).Select(a => (JsonNode)new JsonObject { ["id"] = a.Key, ["name"] = a.Value })]) };
    public string? Named(params string[] wanted) => wanted.Select(w => All().FirstOrDefault(a => a.Value.Equals(w, StringComparison.OrdinalIgnoreCase)).Key).FirstOrDefault(k => k is not null);

    public bool Open(string id)
    {
        if (!All().ContainsKey(id) || id.Contains('"')) return false;
        if (Steam.Number(id) is { } game) return Shell.Open("steam://rungameid/" + game);
        using var p = Process.Start(new ProcessStartInfo("explorer.exe", $"\"{Place(id)}\"") { UseShellExecute = false });   // Explorer brings the window to the front
        return true;
    }

    public string Program(string exe) { var key = "program:" + Path.GetFileName(exe).ToLowerInvariant(); lock (gate) programs[key] = exe; return key; }
    /// <summary>large: for a page with fewer and bigger keys.</summary>
    public byte[]? Icon(string id, bool large = false)
    {
        var px = large ? 440 : 256; var key = px + id;
        string path; lock (gate) { if (icons.TryGetValue(key, out var hit)) return hit; if (!programs.TryGetValue(id, out path!)) path = names.ContainsKey(id) || All().ContainsKey(id) ? Place(id) : ""; }
        if (path == "") return null;
        try
        {
            byte[]? png = null;
            if (Steam.Number(id) is { } game && SteamRoot() is { } root)
            {
                foreach (var cover in Steam.Covers(root, game)) if ((png = Cover(cover, px)) is not null) break;
                if (png is null) return Draw(Steam.Program(root, game) ?? Path.Combine(root, "steam.exe"), px);   // not kept: Steam may fetch the cover later
            }
            png ??= Draw(path, px); if (png is not null) lock (gate) icons[key] = png; return png;
        }
        catch (Exception e) when (e is COMException or IOException) { return null; }
    }

    /// <summary>A square of the picture, with round corners, as large as the other icons.</summary>
    private static byte[]? Cover(string file, int px)
    {
        int art = px * 53 / 64, edge = (px - art) / 2; var round = art * .217;
        try
        {
            using var s = File.OpenRead(file); var f = BitmapDecoder.Create(s, BitmapCreateOptions.None, BitmapCacheOption.OnLoad).Frames[0]; var side = Math.Min(f.PixelWidth, f.PixelHeight); if (side < 64) return null;   // Steam's tiny list icon: the program's own is sharper
            var part = new CroppedBitmap(f, new((f.PixelWidth - side) / 2, (f.PixelHeight - side) / 3, side, side)); var small = new FormatConvertedBitmap(new TransformedBitmap(part, new ScaleTransform((double)art / side, (double)art / side)), PixelFormats.Pbgra32, null, 0);
            int w = Math.Min(art, small.PixelWidth), h = Math.Min(art, small.PixelHeight); var bits = new byte[px * px * 4]; small.CopyPixels(new(0, 0, w, h), bits, px * 4, (edge * px + edge) * 4);
            for (var y = 0; y < h; y++) for (var x = 0; x < w; x++)
            {
                double dx = Math.Max(0, Math.Max(round - x - .5, x + .5 - (w - round))), dy = Math.Max(0, Math.Max(round - y - .5, y + .5 - (h - round))), keep = Math.Clamp(round - Math.Sqrt(dx * dx + dy * dy) + .5, 0, 1);
                if (keep < 1) for (var c = 0; c < 4; c++) { var at = ((y + edge) * px + edge + x) * 4 + c; bits[at] = (byte)(bits[at] * keep); }
            }
            var enc = new PngBitmapEncoder(); enc.Frames.Add(BitmapFrame.Create(BitmapSource.Create(px, px, 96, 96, PixelFormats.Pbgra32, null, bits, px * 4))); using var m = new MemoryStream(); enc.Save(m); return m.ToArray();
        }
        catch (Exception e) when (e is IOException or NotSupportedException or ArgumentException or FormatException or UnauthorizedAccessException or COMException) { return null; }
    }

    private static byte[]? Draw(string path, int px)
    {
        Native.SHCreateItemFromParsingName(path, 0, typeof(Native.IShellItemImageFactory).GUID, out var o);
        int art = px * 53 / 64, edge = (px - art) / 2;   // Windows icons fill their square; the phone's keys want some air around them
        if (((Native.IShellItemImageFactory)o).GetImage(new() { W = art, H = art }, 0x4 /* the icon, no thumbnail */, out var bitmap) != 0) return null;
        var dc = Native.GetDC(0);
        try
        {
            var h = new Native.BitmapHeader { Size = Marshal.SizeOf<Native.BitmapHeader>(), Width = art, Height = -art, Planes = 1, Bits = 32 }; var small = new byte[art * art * 4]; var bits = new byte[px * px * 4];
            if (Native.GetDIBits(dc, bitmap, 0, (uint)art, small, ref h, 0) == 0) return null;
            for (var y = 0; y < art; y++) Buffer.BlockCopy(small, y * art * 4, bits, ((y + edge) * px + edge) * 4, art * 4);
            var enc = new PngBitmapEncoder(); enc.Frames.Add(BitmapFrame.Create(BitmapSource.Create(px, px, 96, 96, PixelFormats.Pbgra32, null, bits, px * 4))); using var m = new MemoryStream(); enc.Save(m); return m.ToArray();
        }
        finally { Native.ReleaseDC(0, dc); Native.DeleteObject(bitmap); }
    }
}
