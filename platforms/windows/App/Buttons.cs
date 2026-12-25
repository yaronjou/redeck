using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using System.Windows.Automation;

namespace Redeck;

/// <summary>Pressing another program's own buttons through UI Automation, without the mouse. It depends on how that program looks today.</summary>
internal static class Buttons
{
    public static List<AutomationElement> Windows(string process)
    {
        var list = new List<AutomationElement>();
        foreach (var p in Process.GetProcessesByName(process)) using (p) foreach (AutomationElement w in AutomationElement.RootElement.FindAll(TreeScope.Children, new PropertyCondition(AutomationElement.ProcessIdProperty, p.Id))) list.Add(w);
        return list;
    }
    public static bool Press(AutomationElement e)
    {
        try
        {
            if (e.TryGetCurrentPattern(InvokePattern.Pattern, out var i)) { ((InvokePattern)i).Invoke(); return true; }
            if (e.TryGetCurrentPattern(TogglePattern.Pattern, out var t)) { ((TogglePattern)t).Toggle(); return true; }
        }
        catch (Exception x) when (Gone(x)) { }
        return false;
    }
    public static bool? IsOn(AutomationElement e) => e.TryGetCurrentPattern(TogglePattern.Pattern, out var t) ? ((TogglePattern)t).Current.ToggleState == ToggleState.On : null;
    public static bool Gone(Exception x) => x is ElementNotAvailableException or ElementNotEnabledException or InvalidOperationException or COMException or TimeoutException;
}

/// <summary>The Microsoft Teams meeting: its microphone, camera, hand, sharing and leave buttons, found by the ids in Teams' own page. Teams' local
/// interface was retired in 2026. It reads only these buttons: no names, chats or titles. If Teams changes them, the panel stays hidden.</summary>
internal sealed class Teams
{
    private static readonly Dictionary<string, string> Ids = new() { ["mic"] = "microphone-button", ["camera"] = "video-button", ["hand"] = "raisehands-button", ["share"] = "share-button", ["leave"] = "hangup-button" };
    private const string Join = "prejoin-join-button";
    /// <summary>Teams tells the state only in the button's name, in its own language. English and Hebrew are known; otherwise the state is left out.</summary>
    private static readonly Dictionary<string, (string[] On, string[] Off)> Words = new()
    {
        ["mic"] = (["mute mic", "mute", "השתק"], ["unmute", "בטל השתק", "ביטול השתק"]),
        ["camera"] = (["turn camera off", "כבה מצלמה", "כיבוי מצלמה", "כבה את המצלמה"], ["turn camera on", "הפעל מצלמה", "הפעל את המצלמה", "הפעלת מצלמה"]),
        ["hand"] = (["lower", "הורד"], ["raise", "הרם"]), ["share"] = (["stop sharing", "stop presenting", "הפסק", "הפסקת"], ["share", "שתף", "שיתוף"])
    };
    private readonly object gate = new(); private Dictionary<string, AutomationElement> buttons = []; private AutomationElement? door; private double since; private string windows = ""; private int searches; private DateTime next;
    private volatile JsonObject? now;
    public double? Ready { get; private set; }
    public JsonObject? Now => now?.DeepClone().AsObject();

    public void Look()
    {
        lock (gate) try { Search(); } catch (Exception e) when (Buttons.Gone(e)) { buttons = []; door = null; Ready = null; now = null; }
    }
    private void Search()
    {
        if (buttons.TryGetValue("mic", out var mic) && Is(mic, Ids["mic"])) { Publish(); return; }
        if (door is not null && Is(door, Join)) return;
        buttons = []; door = null; Ready = null; now = null;
        // Reading Teams' windows is work for Teams too: only for a while after its windows change, and rarely otherwise.
        var list = Buttons.Windows("ms-teams"); var key = string.Join(',', list.Select(w => w.Current.NativeWindowHandle)); if (key != windows) { windows = key; searches = 0; next = default; }
        if (list.Count == 0 || DateTime.UtcNow < next) return;
        next = DateTime.UtcNow.AddSeconds(++searches < 12 ? 2 : 30);
        var any = new OrCondition([.. Ids.Values.Append(Join).Select(i => new PropertyCondition(AutomationElement.AutomationIdProperty, i))]);
        foreach (var w in list)
        {
            var found = new Dictionary<string, AutomationElement>();
            foreach (AutomationElement e in w.FindAll(TreeScope.Descendants, any)) { var id = e.Current.AutomationId; found[id == Join ? "join" : Ids.First(x => x.Value == id).Key] = e; }
            if (found.TryGetValue("join", out var j)) { door = j; Ready = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); return; }
            if (found.ContainsKey("mic") && found.ContainsKey("leave")) { buttons = found; since = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); Publish(); return; }
        }
    }
    private static bool Is(AutomationElement e, string id) { try { return e.Current.AutomationId == id; } catch (Exception x) when (Buttons.Gone(x)) { return false; } }
    private void Publish()
    {
        var s = new JsonObject { ["since"] = since, ["has"] = new JsonArray([.. buttons.Keys.Order().Select(k => (JsonNode)k)]) };
        foreach (var (name, w) in Words) if (buttons.TryGetValue(name, out var b))
            { var label = b.Current.Name.ToLowerInvariant(); if (w.Off.Any(label.StartsWith)) s[name] = false; else if (w.On.Any(label.StartsWith)) s[name] = true; }   // "unmute" contains "mute": off first
        now = s;
    }

    /// <summary>Presses one button and answers with the state after it. Sharing can only be stopped from here: starting needs a choice on the computer.</summary>
    public JsonObject Press(string name)
    {
        lock (gate)
        {
            Look(); if (now is not { } was || !buttons.TryGetValue(name, out var b)) return No("no-meeting");
            if (name == "share" && !was.Yes("share")) return No("not-sharing");
            if (!Buttons.Press(b)) return No("failed");
            for (var t = Stopwatch.StartNew(); t.ElapsedMilliseconds < 1500 && name != "leave";) { Thread.Sleep(60); Look(); if (now.Yes(name) != was.Yes(name)) break; }
            return new() { ["ok"] = true, ["meeting"] = Now };
        }
    }
    /// <summary>Presses "Join now" with the microphone and camera off. If that can't be made sure, it presses nothing.</summary>
    public JsonObject Enter()
    {
        lock (gate) try
        {
            Look(); if (door is null) return No("no-screen");
            var window = Buttons.Windows("ms-teams").Find(w => w.FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.AutomationIdProperty, Join)) is not null); if (window is null) return No("no-screen");
            var switches = window.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.IsTogglePatternAvailableProperty, true)).Cast<AutomationElement>().Where(e => e.Current.AutomationId.StartsWith("switch-")).ToList();
            if (switches.Count != 2) return No("unknown-screen");   // exactly camera and microphone; anything else is a screen this code doesn't know
            foreach (var s in switches.Where(s => Buttons.IsOn(s) != false)) { if (!Buttons.Press(s)) return No("not-muted"); for (var t = Stopwatch.StartNew(); t.ElapsedMilliseconds < 2000 && Buttons.IsOn(s) != false;) Thread.Sleep(80); }
            Thread.Sleep(150); if (switches.Any(s => Buttons.IsOn(s) != false)) return No("not-muted");
            return Buttons.Press(door) ? new() { ["ok"] = true } : No("failed");
        }
        catch (Exception e) when (Buttons.Gone(e)) { return No("no-screen"); }
    }
    /// <summary>Opens a meeting's link and goes in. A "Join now" screen that was already open could belong to another meeting, so that one is left to the user.</summary>
    public bool Open(string link)
    {
        Look(); bool busy; lock (gate) busy = door is not null || buttons.Count > 0; if (!Shell.Open(link)) return false;
        if (!busy) Task.Run(() => { for (var t = Stopwatch.StartNew(); t.Elapsed.TotalSeconds < 40; Thread.Sleep(500)) { lock (gate) { next = default; Look(); if (buttons.Count > 0) return; if (door is null) continue; } Log.Write("Teams: " + Enter().ToJsonString()); return; } });
        return true;
    }
    private static JsonObject No(string error) => new() { ["ok"] = false, ["error"] = error };
}

/// <summary>Answers a session's question by pressing the answer's own button in the Claude app. It presses only when the app shows this very session or
/// question and every answer the phone showed is there; otherwise nothing, and the user answers on the computer.</summary>
internal static class ClaudeApp
{
    private static readonly object gate = new();
    public static string Answer(string session, string link, string ask, string[] labels, int pick)
    {
        lock (gate)
        {
            var front = Native.GetForegroundWindow(); if (!Shell.Open(link)) return "not-open";
            try
            {
                for (var t = Stopwatch.StartNew(); t.Elapsed.TotalSeconds < 8;)
                {
                    Thread.Sleep(250);
                    try
                    {
                        if (Find(session, ask, labels, pick) is not { } b) continue;
                        Thread.Sleep(200); if (Find(session, ask, labels, pick) is not { } again || !Automation.Compare(b, again) || !again.Current.IsEnabled) continue;   // still there once the page has settled
                        return Buttons.Press(again) ? "sent" : "not-found";
                    }
                    catch (Exception e) when (Buttons.Gone(e)) { }
                }
                return "not-found";
            }
            finally { if (front != 0) Native.SetForegroundWindow(front); }
        }
    }
    private static AutomationElement? Find(string session, string ask, string[] labels, int pick)
    {
        var found = new List<AutomationElement>();
        foreach (var w in Buttons.Windows("claude"))
        {
            var groups = w.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.NameProperty, "Suggested next actions")); if (groups.Count == 0) continue;
            if (!(session != "" && Plain(w.Current.Name).StartsWith(Plain(session))) && w.FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.NameProperty, ask)) is null) continue;
            foreach (AutomationElement g in groups)
            {
                var all = g.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button)).Cast<AutomationElement>().Select(b => (B: b, N: Plain(b.Current.Name))).ToList();
                // A button's name is the answer, followed by its explanation when it has one.
                var match = labels.Select(l => { var exact = all.Where(b => b.N == Plain(l)).ToList(); return exact.Count > 0 ? exact : all.Where(b => b.N.StartsWith(Plain(l) + " ")).ToList(); }).ToList();
                if (match.All(m => m.Count == 1)) found.Add(match[pick][0].B);
            }
        }
        return found.Count == 1 ? found[0] : null;
    }
    private static string Plain(string s) => string.Join(' ', s.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
}
