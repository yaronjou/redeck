using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json.Nodes;

namespace Redeck;

/// <summary>Which cable each monitor shows, over DDC/CI. A monitor's description takes seconds to read, so it is read once.</summary>
internal sealed class MonitorInputs
{
    /// <summary>One question to the monitors at a time, brightness included.</summary>
    public static readonly object Line = new();
    private readonly Dictionary<string, (string Name, int[] Listed)> known = [];

    private static void Each(Action<string, nint> work)
    {
        lock (Line) Native.EnumDisplayMonitors(0, 0, (m, _, _, _) =>
        {
            var i = new Native.MonitorInfoEx { Size = Marshal.SizeOf<Native.MonitorInfoEx>() };
            if (!Native.GetMonitorInfoEx(m, ref i) || !Native.GetNumberOfPhysicalMonitorsFromHMONITOR(m, out var n) || n == 0) return true;
            var a = new Native.PhysicalMonitor[n]; if (!Native.GetPhysicalMonitorsFromHMONITOR(m, n, a)) return true;
            for (var k = 0; k < n; k++)
            {
                var d = new Native.DisplayDevice { Size = Marshal.SizeOf<Native.DisplayDevice>() };   // its id names the model, so another monitor in the same socket is not mistaken for this one
                work(Native.EnumDisplayDevices(i.Device, (uint)k, ref d, 0) && d.Id != "" ? d.Id : $"{i.Device}/{k}", a[k].Handle);
            }
            Native.DestroyPhysicalMonitors(n, a); return true;
        }, 0);
    }
    private static int? Shown(nint h) => Native.GetVCPFeatureAndVCPFeatureReply(h, 0x60, 0, out var now, out _) ? (int)(now & 0xFF) : null;
    private static string Describe(nint h)
    {
        if (!Native.GetCapabilitiesStringLength(h, out var n) || n is 0 or > 65536) return "";
        var b = new byte[n]; return Native.CapabilitiesRequestAndCapabilitiesReply(h, b, n) ? Encoding.ASCII.GetString(b).TrimEnd('\0') : "";
    }

    public JsonObject List()
    {
        var list = new JsonArray(); var silent = 0;
        Each((id, h) =>
        {
            if (Shown(h) is not { } now) { silent++; return; }
            if (!known.TryGetValue(id, out var k)) { var c = Describe(h); k = (Inputs.Model(c), Inputs.Listed(c)); if (c != "") known[id] = k; }
            var name = k.Name != "" ? k.Name : $"Monitor {list.Count + 1}";
            list.Add((JsonNode)new JsonObject { ["id"] = id, ["name"] = name, ["now"] = now, ["inputs"] = new JsonArray([.. Inputs.Choices(now, k.Listed).Select(x => (JsonNode)new JsonObject { ["id"] = x.Id, ["name"] = x.Name })]) });
        });
        return new() { ["ok"] = true, ["monitors"] = list, ["silent"] = silent };
    }

    /// <summary>Only an input that the monitor offers. A monitor that shows another computer often stops listening to this one.</summary>
    public JsonObject Switch(string id, int input)
    {
        string error = "gone";
        Each((x, h) =>
        {
            if (x != id) return;
            if (Shown(h) is not { } now || !Inputs.Choices(now, known.TryGetValue(id, out var k) ? k.Listed : []).Any(c => c.Id == input)) { error = "no-input"; return; }
            error = Native.SetVCPFeature(h, 0x60, (uint)input) ? "" : "failed";
        });
        return error == "" ? new() { ["ok"] = true } : new() { ["ok"] = false, ["error"] = error };
    }
}
