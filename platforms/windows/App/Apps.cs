using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace Redeck;

/// <summary>Everything in the Start menu (the shell's own "Applications" folder: desktop programs and Store apps alike). A phone can open
/// only what is listed there; it sends an id, never a path.</summary>
internal sealed class Apps
{
    private readonly object gate = new(); private Dictionary<string, string> names = []; private DateTime readAt;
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
            return names = found;
        }
    }
    public JsonObject List() => new() { ["selected"] = new JsonArray(), ["all"] = new JsonArray([.. All().OrderBy(a => a.Value, StringComparer.CurrentCultureIgnoreCase).Select(a => (JsonNode)new JsonObject { ["id"] = a.Key, ["name"] = a.Value })]) };
    public string? Named(params string[] wanted) => wanted.Select(w => All().FirstOrDefault(a => a.Value.Equals(w, StringComparison.OrdinalIgnoreCase)).Key).FirstOrDefault(k => k is not null);

    public bool Open(string id)
    {
        if (!All().ContainsKey(id) || id.Contains('"')) return false;
        using var p = Process.Start(new ProcessStartInfo("explorer.exe", $"\"shell:AppsFolder\\{id}\"") { UseShellExecute = false });   // Explorer brings the window to the front
        return true;
    }

    public string Program(string exe) { var key = "program:" + Path.GetFileName(exe).ToLowerInvariant(); lock (gate) programs[key] = exe; return key; }
    public byte[]? Icon(string id)
    {
        string path; lock (gate) { if (icons.TryGetValue(id, out var hit)) return hit; if (!programs.TryGetValue(id, out path!)) path = names.ContainsKey(id) || All().ContainsKey(id) ? "shell:AppsFolder\\" + id : ""; }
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
