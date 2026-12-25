using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Win32;

namespace Redeck;

/// <summary>Everything in the Start menu (the shell's own "Applications" folder: desktop programs and Store apps alike), and what it leaves out:
/// registered browsers and shortcuts to programs. A phone can open only what is listed here; it sends an id, never a path.</summary>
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
            files = more; return names = found;
        }
    }
    /// <summary>For the check: how many came from outside the Start menu's own list.</summary>
    public int Extra => files.Count;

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
        using var p = Process.Start(new ProcessStartInfo("explorer.exe", $"\"{Place(id)}\"") { UseShellExecute = false });   // Explorer brings the window to the front
        return true;
    }

    public string Program(string exe) { var key = "program:" + Path.GetFileName(exe).ToLowerInvariant(); lock (gate) programs[key] = exe; return key; }
    public byte[]? Icon(string id)
    {
        string path; lock (gate) { if (icons.TryGetValue(id, out var hit)) return hit; if (!programs.TryGetValue(id, out path!)) path = names.ContainsKey(id) || All().ContainsKey(id) ? Place(id) : ""; }
        if (path == "") return null;
        try { var png = Draw(path); if (png is not null) lock (gate) icons[id] = png; return png; } catch (Exception e) when (e is COMException or IOException) { return null; }
    }

    private static byte[]? Draw(string path)
    {
        Native.SHCreateItemFromParsingName(path, 0, typeof(Native.IShellItemImageFactory).GUID, out var o);
        const int px = 256, art = 212, edge = (px - art) / 2;   // Windows icons fill their square; the phone's keys want some air around them
        if (((Native.IShellItemImageFactory)o).GetImage(new() { W = art, H = art }, 0x4 /* the icon, no thumbnail */, out var bitmap) != 0) return null;
        var dc = Native.GetDC(0);
        try
        {
            var h = new Native.BitmapHeader { Size = Marshal.SizeOf<Native.BitmapHeader>(), Width = art, Height = -art, Planes = 1, Bits = 32 }; var small = new byte[art * art * 4]; var bits = new byte[px * px * 4];
            if (Native.GetDIBits(dc, bitmap, 0, art, small, ref h, 0) == 0) return null;
            for (var y = 0; y < art; y++) Buffer.BlockCopy(small, y * art * 4, bits, ((y + edge) * px + edge) * 4, art * 4);
            var enc = new PngBitmapEncoder(); enc.Frames.Add(BitmapFrame.Create(BitmapSource.Create(px, px, 96, 96, PixelFormats.Pbgra32, null, bits, px * 4))); using var m = new MemoryStream(); enc.Save(m); return m.ToArray();
        }
        finally { Native.ReleaseDC(0, dc); Native.DeleteObject(bitmap); }
    }
}
