using System.Diagnostics;
using System.Text.Json.Nodes;

namespace Redeck;

/// <summary>This Windows computer, for the server.</summary>
internal sealed class WindowsComputer(Store store, Screen screen, Action ring) : IComputer
{
    private static readonly string Home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
    private readonly Apps apps = new(); private readonly Desktop desktop = new(); private readonly Teams teams = new(); private readonly Agenda agenda = new(); private readonly ClaudeCode claude = new(Home); private readonly Usage usage = new(Home, store); private readonly FocusTimer timer = new(ring);
    private Sound? sound; private Music? music; private CalendarSource? calendar;
    public Discord Discord { get; } = DiscordLink.Make(store);
    private readonly MonitorInputs inputs = new();
    private Sound Mixer => sound ??= new(apps);
    public CalendarSource Calendar => calendar ??= new(store, agenda);
    public string Name => Environment.MachineName;
    public string Os => "windows";
    public bool Locked => screen.Locked;

    public void Start()
    {
        music = new(apps); _ = music.Start();
        Every(3, () => { if (claude.Installed) claude.Watch(); return Task.CompletedTask; });
        Every(1, () => { teams.Look(); return Task.CompletedTask; });
        Every(1, Discord.Look);
        Every(60, Calendar.Refresh);
        Every(120, () => { apps.All(); return Task.CompletedTask; });
    }
    private static void Every(int seconds, Func<Task> work) => _ = Task.Run(async () => { while (true) { try { await work(); } catch (Exception e) { Log.Write(e); } await Task.Delay(TimeSpan.FromSeconds(seconds)); } });

    private JsonObject features = []; private long featuresAt; private readonly object asking = new();
    /// <summary>Asked with every request, so it is worked out at most every two seconds.</summary>
    public JsonObject Features() { lock (asking) { if (featuresAt == 0 || Environment.TickCount64 - featuresAt > 2000) { features = Ask(); featuresAt = Environment.TickCount64; } return features.DeepClone().AsObject(); } }
    private JsonObject Ask()
    {
        var f = new JsonObject(); void On(string n, bool there = true, string? setup = null) { if (there) f[n] = setup is null ? new JsonObject { ["state"] = "on" } : new JsonObject { ["state"] = "setup", ["reason"] = setup }; }
        foreach (var n in new[] { "apps", "dark", "awake", "display", "windows", "screenshot", "timer", "status", "inputs" }) On(n);
        var hears = Sound.Volume() is not null; foreach (var n in new[] { "volume", "outputs", "mixer" }) On(n, hears);   // a computer without any speaker
        On("music", music?.Problem is null); On("micmute", Sound.MicMuted() is not null); On("brightness", screen.Brightness is not null); On("meeting", Discord.Ready || apps.All().Values.Any(v => v.StartsWith("Microsoft Teams")));
        On("calendar", true, Calendar.Working ? null : Calendar.Problem ?? "Set up a calendar on the computer"); On("sessions", claude.Installed); On("usage", claude.Installed); On("approvals", claude.Installed);
        return f;
    }

    public JsonObject State()
    {
        var c = new JsonObject { ["dark"] = Screen.Dark, ["awake"] = screen.Awake, ["perf"] = desktop.Load() };
        if (Sound.Volume() is { } v) c["volume"] = v; if (Sound.MicMuted() is { } m) c["micMuted"] = m; if (Sound.OutputName() is { } o) c["output"] = o; if (screen.Brightness is { } b) c["brightness"] = b;
        var s = new JsonObject
        {
            ["now"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), ["zone"] = DateTimeOffset.Now.Offset.TotalMinutes, ["asleep"] = screen.Asleep, ["timer"] = timer.Snapshot(), ["name"] = Name, ["dark"] = Screen.Dark, ["music"] = music?.Now() ?? [],
            ["controls"] = c, ["batteries"] = Desktop.Batteries(), ["calendar"] = Calendar.Working ? agenda.Snapshot() : new JsonObject { ["status"] = "setup", ["events"] = new JsonArray() }
        };
        if (teams.Now is { } t) s["meeting"] = t; else if (Discord.Now is { } d) s["meeting"] = d; else if (teams.Ready is { } r) s["teamsReady"] = r;
        return s;
    }

    public async Task<Reply?> Act(string route, JsonObject b, CancellationToken cancel) => route switch
    {
        "GET /apps" => apps.List(),
        "GET /icon" => apps.Icon(b.Text("id"), b.Number("px") == 440) is { } i ? new Reply(null, i, "image/png") : (Reply?)null,
        "POST /launch" => apps.Open(b.Text("id")) ? Reply.Ok : null,
        "GET /music" => await music!.Feed.Wait(b.Number("v"), cancel),
        "GET /artwork" => music!.Art(),
        "POST /media" => new JsonObject { ["ok"] = await music!.Act(b.Text("cmd")) },
        "GET /mixer" => Mixer.Mixer(),
        "POST /mixer" => Mixer.SetMixer(b.Text("id"), b.Text("action") == "mute", b.Number("value") ?? 0),
        "GET /outputs" => Sound.Outputs(),
        "POST /outputs" => b.Text("section") == "" ? Sound.SetOutput(b.Text("device")) : Reply.No("gone"),
        "POST /control" => Control(b.Text("cmd"), b.Number("value")),
        "POST /join" => agenda.Link(b.Text("key")) is { } l ? new Reply(new JsonObject { ["ok"] = l.Service == "Teams" ? await Task.Run(() => teams.Open(l.Url), cancel) : Shell.Open(l.Url), ["service"] = l.Service }) : null,
        "POST /meeting" when b.Text("press") != "join" && teams.Now is null && Discord.Now is not null => await Discord.Press(b.Text("press")),
        "GET /inputs" => await Task.Run(inputs.List, cancel),
        "POST /inputs" => await Task.Run(() => inputs.Switch(b.Text("monitor"), (int)(b.Number("input") ?? 0)), cancel),
        "GET /channels" => await Discord.Channels(),
        "POST /channels" => await Discord.Move(b.Text("id")),
        "POST /meeting" => await Task.Run(() => b.Text("press") == "join" ? teams.Enter() : teams.Press(b.Text("press")), cancel),
        "GET /sessions" => claude.Snapshot(),
        "POST /session" => await Task.Run(() => Session(b), cancel),
        "GET /usage" => new Reply(usage.Snapshot()),
        "POST /timer" => timer.Act(b.Text("do"), b.Number("minutes")),
        "POST /notifications/clear" => Reply.Ok,
        _ => null
    };

    private Reply Control(string cmd, double? value)
    {
        switch (cmd)
        {
            case "volume": return value is { } v && Sound.SetVolume(v) ? Reply.Ok : Reply.No("no-output");
            case "brightness": if (value is { } w) screen.SetBrightness(w); break;
            case "dark": Screen.ToggleDark(); break;
            case "awake": screen.ToggleAwake(); break;
            case "micmute": return Sound.ToggleMic() ? Reply.Ok : Reply.No("no-microphone");
            case "leftright" or "fill": return Desktop.Arrange(cmd == "leftright") ? Reply.Ok : Reply.No("no-window");
            case "screenshot": return Shell.Open("ms-screenclip://capture/image?rectangle&user-agent=Redeck") ? Reply.Ok : Reply.No("failed");
            case "sleepdisplay": Task.Run(screen.Sleep); break;
            case "wake": Screen.Wake(); break;
            case "output": return Sound.SetOutput(null);
        }
        return Reply.Ok;
    }

    private JsonObject Session(JsonObject b)
    {
        static JsonObject R(string r) => new() { ["ok"] = r == "sent", ["result"] = r };
        var pid = (int)(b.Number("pid") ?? 0); if (claude.Find(pid) is not { } s) return R("changed");
        if (b.Text("do") == "dismiss") { claude.Dismiss(pid); return new() { ["ok"] = true }; }
        if (ClaudeCode.Link(s) is not { } link) return R("not-open");
        if (b.Text("do") == "open") { var ok = Shell.Open(link); if (ok) claude.Opened(pid); return new() { ["ok"] = ok }; }
        if (claude.Question(s, b.Text("key"), (int)(b.Number("pick") ?? -1)) is not { } q) return R("changed");
        var r = ClaudeApp.Answer(s.Name, link, q.Ask, q.Labels, q.Pick); if (r != "sent") return R(r);
        for (var t = Stopwatch.StartNew(); t.Elapsed.TotalSeconds < 8; Thread.Sleep(200)) if (claude.Find(pid)?.Status != "idle") return R("sent");
        return R("unsure");
    }

    /// <summary>The first layout, with this computer's own programs. Afterwards the user arranges it on the phone.</summary>
    public JsonObject DefaultLayout()
    {
        static JsonObject At(JsonObject o, int x, int y) { o["pos"] = new JsonArray(x, y); return o; }
        static JsonObject W(string w, string s, int x, int y) => At(new() { ["t"] = "w", ["w"] = w, ["s"] = s }, x, y);
        static JsonObject A(string a, int x, int y, bool wide = false) { var o = At(new() { ["t"] = "action", ["a"] = a }, x, y); if (wide) o["s"] = "s"; return o; }
        JsonObject? P(int x, int y, params string[] names) => apps.Named(names) is { } id ? At(new() { ["t"] = "app", ["path"] = id, ["name"] = apps.All()[id] }, x, y) : null;
        static JsonObject Page(string id, string name, string icon, params JsonObject?[] items) => new() { ["id"] = id, ["name"] = name, ["icon"] = icon, ["items"] = new JsonArray([.. items.Where(i => i is not null)]) };
        string[] music = ["Spotify", "Apple Music", "iTunes", "TIDAL", "YouTube Music", "Media Player"], web = ["Google Chrome", "Microsoft Edge", "Firefox", "Brave", "Opera"], mail = ["Outlook", "Outlook (classic)", "Outlook (new)", "Thunderbird", "Mail"], chat = ["WhatsApp", "Slack", "Telegram", "Telegram Desktop", "Discord"], code = ["Visual Studio Code", "Cursor", "Claude", "Terminal", "Windows Terminal", "Notepad"], teams = ["Microsoft Teams", "Microsoft Teams (work or school)", "Zoom Workplace", "Zoom"];
        return new()
        {
            ["v"] = 1, ["theme"] = "night", ["wallpaper"] = "graphite", ["accent"] = "#6D8A6C", ["glass"] = true, ["notifications"] = new JsonObject { ["enabled"] = false },
            ["devices"] = new JsonObject
            {
                ["phone"] = new JsonObject
                {
                    ["gridV"] = 2, ["density"] = "comfortable", ["labels"] = true, ["dock"] = new JsonObject { ["on"] = false, ["items"] = new JsonArray() },
                    ["pages"] = new JsonArray(
                        Page("main", "Main", "house", W("music", "l", 0, 0), W("volume", "w", 0, 2), P(4, 0, music), P(5, 0, web), P(6, 0, code), P(4, 1, chat), P(5, 1, mail), P(6, 1, "File Explorer"), claude.Installed ? W("claudecode", "b", 4, 2) : W("timer", "s", 4, 2)),
                        Page("ai", "AI", "sparkles", W("claudecode", "n", 0, 0), W("usage", "g", 3, 0)),
                        Page("audio", "Audio", "headphones", W("mixer", "g", 0, 0), W("volume", "v", 4, 0), A("audioout", 5, 0, true), A("micmute", 5, 1, true), P(5, 2, music), P(6, 2, "Settings")),
                        Page("day", "Day", "calendar", W("calendar", "x", 0, 0), P(5, 0, mail), P(6, 0, teams), P(5, 1, web), P(6, 1, chat), W("timer", "s", 5, 2)),
                        Page("computer", "Controls", "desktop", A("sleep", 0, 0, true), A("awake", 2, 0, true), A("dark", 4, 0), A("leftright", 0, 1), A("fill", 1, 1), A("screenshot", 2, 1), P(3, 1, "Settings"), P(4, 1, "File Explorer"), A("rest", 0, 2, true), A("audioout", 2, 2, true), A("micmute", 4, 2), W("brightness", "v", 5, 0), W("volume", "v", 6, 0)))
                }
            }
        };
    }
}
