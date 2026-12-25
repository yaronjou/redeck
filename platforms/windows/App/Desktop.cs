using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;

namespace Redeck;

/// <summary>Arranging the front windows, and the computer's load and batteries.</summary>
internal sealed class Desktop
{
    /// <summary>The user's windows, front one first. Null when there is nothing to arrange, otherwise done.</summary>
    public static bool Arrange(bool halves)
    {
        var list = new List<nint>();
        Native.EnumWindows((w, _) =>
        {
            if (!Native.IsWindowVisible(w) || Native.IsIconic(w) || Native.GetWindow(w, 4) != 0 || Native.GetWindowTextLength(w) == 0) return true;   // 4: owned by another window
            if ((Native.GetWindowLong(w, -20) & 0x80) != 0 || (Native.GetWindowLong(w, -16) & 0x40000) == 0) return true;   // tool windows, and windows that can't be resized
            if (Native.DwmGetWindowAttribute(w, 14, out int cloaked, 4) == 0 && cloaked != 0) return true;   // on another desktop, or a sleeping Store app
            Native.GetWindowThreadProcessId(w, out var pid); if (pid != Environment.ProcessId) list.Add(w); return list.Count < 2;
        }, 0);
        if (list.Count == 0) return false;
        if (!halves) return Native.ShowWindow(list[0], 3) | true;
        if (list.Count < 2) return false;
        var info = new Native.MonitorInfo { Size = Marshal.SizeOf<Native.MonitorInfo>() }; if (!Native.GetMonitorInfo(Native.MonitorFromWindow(list[0], 2), ref info)) return false;
        var a = info.Work; var mid = (a.L + a.R) / 2;
        return Put(list[1], mid, a.T, a.R, a.B) & Put(list[0], a.L, a.T, mid, a.B);
    }
    private static bool Put(nint w, int l, int t, int r, int b)
    {
        Native.ShowWindow(w, 9);   // out of full size first
        // A window is wider than it looks by its invisible frame.
        if (Native.GetWindowRect(w, out var o) && Native.DwmGetWindowAttribute(w, 9, out Native.Rect v, 16) == 0) { l -= v.L - o.L; t -= v.T - o.T; r += o.R - v.R; b += o.B - v.B; }
        return Native.SetWindowPos(w, 0, l, t, r - l, b - t, 0x14);
    }

    private long idle, busy; private double cpu;
    public JsonObject Load()
    {
        if (Native.GetSystemTimes(out var i, out var k, out var u)) { long all = k + u, da = all - busy, di = i - idle; if (busy != 0 && da > 0) cpu = Math.Clamp(100.0 * (da - di) / da, 0, 100); busy = all; idle = i; }   // kernel time contains idle time
        var m = new Native.MemoryStatus { Length = (uint)Marshal.SizeOf<Native.MemoryStatus>() }; Native.GlobalMemoryStatusEx(ref m); var d = new DriveInfo(Path.GetPathRoot(Environment.SystemDirectory)!);
        return new() { ["cpu"] = Math.Round(cpu), ["mem"] = m.Load, ["disk"] = Math.Round(100.0 * (d.TotalSize - d.AvailableFreeSpace) / d.TotalSize) };
    }
    public static JsonArray Batteries() => Native.GetSystemPowerStatus(out var p) && (p.Flag & 128) == 0 && p.Percent <= 100 ? [new JsonObject { ["name"] = Environment.MachineName, ["kind"] = "laptop", ["level"] = p.Percent, ["charging"] = p.Line == 1 }] : [];
}
