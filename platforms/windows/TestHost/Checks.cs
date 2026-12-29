using System.Diagnostics;
using System.Text;
using System.Text.Json.Nodes;

namespace Redeck;

/// <summary>dotnet run --project windows/TestHost -- check: the parts that don't need Windows, with invented files.</summary>
static class Checks
{
    private static int bad;
    private static void Is(object? got, object? want, string what) { var ok = Equals(got, want); if (!ok) bad++; Console.WriteLine($"{(ok ? "ok  " : "FAIL")} {what}{(ok ? "" : $": got {got}, want {want}")}"); }

    public static async Task<int> Run()
    {
        var dir = Directory.CreateTempSubdirectory("redeck-check-").FullName;
        try { Links(); Monitors(); Games(Path.Combine(dir, "steam"), Path.Combine(dir, "drive two")); await Updates(dir); Calendar(); Sessions(Path.Combine(dir, "home")); Usage(Path.Combine(dir, "home"), Path.Combine(dir, "u")); await Timer(); await HookTrip(Path.Combine(dir, "h")); await Call(Path.Combine(dir, "d")); } finally { Directory.Delete(dir, true); }
        Console.WriteLine(bad == 0 ? "All good" : $"{bad} failed"); return bad;
    }

    private static void Games(string root, string other)
    {
        static void Put(string folder, string id, string name, int state) { Directory.CreateDirectory(Path.Combine(folder, "steamapps")); File.WriteAllText(Path.Combine(folder, "steamapps", $"appmanifest_{id}.acf"), $"\"AppState\"\n{{\n\t\"appid\"\t\t\"{id}\"\n\t\"name\"\t\t\"{name}\"\n\t\"StateFlags\"\t\t\"{state}\"\n\t\"UserConfig\"\n\t{{\n\t\t\"name\"\t\t\"other\"\n\t}}\n}}\n"); }
        Is(Steam.Games(root).Count, 0, "no Steam, no games"); Put(root, "11", "Paper Kites", 4); Put(root, "228980", "Steamworks Common Redistributables", 4); Put(root, "12", "Half Loaded", 1026); Put(other, "13", "The \\\"Quiet\\\" Harbour", 6);
        File.WriteAllText(Path.Combine(root, "steamapps", "libraryfolders.vdf"), $"\"libraryfolders\"\n{{\n\t\"1\"\n\t{{\n\t\t\"path\"\t\t\"{other.Replace("\\", "\\\\")}\"\n\t}}\n\t\"2\"\n\t{{\n\t\t\"path\"\t\t\"{(root + "-gone").Replace("\\", "\\\\")}\"\n\t}}\n}}\n");
        Is(string.Join(", ", Steam.Games(root).OrderBy(g => g.Id).Select(g => g.Id + " " + g.Name)), "11 Paper Kites, 13 The \"Quiet\" Harbour", "installed Steam games on every drive");
        Is(Steam.Covers(root, "11").Count, 0, "no cover yet"); var cache = Path.Combine(root, "appcache", "librarycache"); var deep = Path.Combine(cache, "11", "ab12"); Directory.CreateDirectory(deep); File.WriteAllText(Path.Combine(cache, "13_library_600x900.jpg"), ""); File.WriteAllText(Path.Combine(deep, "library_600x900.jpg"), "");
        Is((Path.GetFileName(Path.GetDirectoryName(Steam.Covers(root, "11")[0])), Path.GetFileName(Steam.Covers(root, "13")[0])), ("ab12", "13_library_600x900.jpg"), "their covers, new and old places");
        string First(string id, params string[] files) { foreach (var f in files) { var at = Path.Combine(cache, id, f); Directory.CreateDirectory(Path.GetDirectoryName(at)!); File.WriteAllText(at, new string('x', f.Length)); } return string.Join(" ", Steam.Covers(root, id).Select(Path.GetFileName)); }
        Is(First("21", "logo_hebrew.png", "library_hero_blur.jpg", "library_hero.jpg", "library_header_hebrew.jpg", "library_600x900_hebrew.jpg"), "library_600x900_hebrew.jpg library_header_hebrew.jpg library_hero.jpg", "a cover in another language, no logo or blur");
        Is(First("22", "c1/library_header.jpg", "c2/library_capsule_english.jpg"), "library_capsule_english.jpg library_header.jpg", "the newer name of a cover"); Is(First("23", "0a1b.jpg", "0a1b2c3d4e5f.jpg"), "0a1b2c3d4e5f.jpg 0a1b.jpg", "covers named by letters and digits, the largest first");
        var mine = Path.Combine(root, "userdata", "7", "config", "grid"); Directory.CreateDirectory(mine); File.WriteAllText(Path.Combine(mine, "11p.png"), ""); File.WriteAllText(Path.Combine(mine, "111p.png"), ""); Is(Path.GetFileName(Steam.Covers(root, "11")[0]), "11p.png", "the user's own cover comes first");
        Is(string.Join(",", new[] { "steam:11", "steam://rungameid/11", "steam://open/games", "file:x" }.Select(x => Steam.Number(x) ?? "-")), "11,11,-,-", "a game with a shortcut in the Start menu is the same game");
        void Exe(string path, int size) { path = Path.Combine(root, "steamapps", "common", path); Directory.CreateDirectory(Path.GetDirectoryName(path)!); File.WriteAllText(path, new string('x', size)); }
        void Dir(string id, string name, string dir) => File.WriteAllText(Path.Combine(root, "steamapps", $"appmanifest_{id}.acf"), $"\"AppState\"\n{{\n\t\"appid\"\t\t\"{id}\"\n\t\"name\"\t\t\"{name}\"\n\t\"StateFlags\"\t\t\"4\"\n\t\"installdir\"\t\t\"{dir}\"\n}}\n");
        Dir("31", "Tin Boats", "TinBoats"); Exe("TinBoats/UnityCrashHandler64.exe", 90); Exe("TinBoats/tools.exe", 50); Exe("TinBoats/bin/Tin Boats.exe", 5); Is(Path.GetFileName(Steam.Program(root, "31")), "Tin Boats.exe", "a game without a cover: its own program");
        Dir("32", "Loft", "Loft"); Exe("Loft/deep/er/big.exe", 90); Exe("Loft/play.exe", 5); Is(Path.GetFileName(Steam.Program(root, "32")), "play.exe", "or the nearest one"); Dir("33", "Bad", ".."); Is(Steam.Program(root, "33") ?? Steam.Program(root, "99"), null, "never outside the game's folder");
    }

    private static async Task Updates(string dir)
    {
        var file = Path.Combine(dir, "new.exe"); var good = Encoding.UTF8.GetBytes("a new version"); var hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(good)); var mine = new Version(0, 1, 9, 0);
        NewVersion? Read(string v, string h) => NewVersion.Read(new JsonObject { ["version"] = v, ["sha256"] = h, ["news"] = "x" }, mine);
        var n = Read("0.1.10", hash); Is(n?.Number, new Version(0, 1, 10), "a newer version is seen"); Is(Read("0.1.9", hash) ?? Read("0.1.8", hash) ?? Read("../1", hash) ?? Read("0.2.0", "no") ?? NewVersion.Read(null, mine), null, "the same, older or strange ones are not");
        Is(await n!.Save(new MemoryStream(good), file, default) && File.Exists(file), true, "the announced file is kept"); Is(await n.Save(new MemoryStream([1, 2]), file, default) || File.Exists(file), false, "any other file is thrown away");
    }

    private static void Monitors()
    {
        const string caps = "(prot(monitor)type(LCD)model(Demo 27)cmds(01 02 03)vcp(02 10 14(05 08 0B)60(0F 11 12)62 8D(01 02)DF)mccs_ver(2.2))"; static string Show((int Id, string Name)[] c) => string.Join(", ", c.Select(x => $"{x.Id} {x.Name}"));
        Is(string.Join(" ", Inputs.Listed(caps)), "15 17 18", "a monitor's inputs"); Is(Inputs.Model(caps), "Demo 27", "and its name"); Is(Inputs.Listed("vcp(60 62)").Length + Inputs.Listed("").Length + Inputs.Listed("vcp(60(").Length, 0, "a monitor that says nothing useful");
        Is(Show(Inputs.Choices(15, [15, 17, 18])), "15 DisplayPort, 17 HDMI 1, 18 HDMI 2", "the usual numbers"); Is(Show(Inputs.Choices(5, [17, 18, 15])), "5 HDMI 1, 6 HDMI 2, 7 DisplayPort", "a monitor with its own numbers"); Is(Show(Inputs.Choices(8, [])), "7 DisplayPort, 5 HDMI 1, 6 HDMI 2, 8 USB-C", "one with its own numbers that lists nothing: the input it shows is there"); Is(Show(Inputs.Choices(27, [15, 17])), "15 DisplayPort, 17 HDMI 1, 27 USB-C", "the input it shows is always there");
    }

    private static void Links()
    {
        Is(MeetingLink.Find("Join: https://us02web.zoom.us/j/12345678901?pwd=aB1.")?.Url, "zoommtg://us02web.zoom.us/join?action=join&confno=12345678901&pwd=aB1", "Zoom link opens the app");
        Is(MeetingLink.Find("https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0?context=1")?.Url, "msteams://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0?context=1", "Teams link opens the app");
        Is(MeetingLink.Find("https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fmeet.google.com%2Fabc-defg-hij&data=x")?.Service, "Meet", "Outlook's wrapped link");
        foreach (var x in new[] { "https://evil.com/zoom.us/j/12345678901", "https://zoom.us.evil.com/j/12345678901", "http://zoom.us/j/12345678901", "https://teams.microsoft.com/other", "https://user@meet.google.com/abc-defg-hij", "file:///c:/x.exe" }) Is(MeetingLink.Find(x), null, "refuses " + x);
    }

    private static void Calendar()
    {
        var now = new DateTimeOffset(2026, 12, 24, 9, 0, 0, TimeZoneInfo.Local.GetUtcOffset(new DateTime(2026, 12, 24, 9, 0, 0)));
        const string ics = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:x\r\nBEGIN:VEVENT\r\nUID:1\r\nDTSTAMP:20260101T000000Z\r\nDTSTART:20260105T100000Z\r\nDTEND:20260105T103000Z\r\nRRULE:FREQ=DAILY\r\nSUMMARY:Stand-up\r\nLOCATION:https://meet.google.com/abc-defg-hij\r\nEND:VEVENT\r\n"
            + "BEGIN:VEVENT\r\nUID:2\r\nDTSTAMP:20260101T000000Z\r\nDTSTART;TZID=Asia/Jerusalem:20261224T130000\r\nDTEND;TZID=Asia/Jerusalem:20261224T140000\r\nSUMMARY:ארוחת צהריים\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:3\r\nDTSTAMP:20260101T000000Z\r\nDTSTART;VALUE=DATE:20261225\r\nSUMMARY:Holiday\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:4\r\nDTSTAMP:20260101T000000Z\r\nDTSTART:20270301T100000Z\r\nDTEND:20270301T110000Z\r\nSUMMARY:Far away\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
        var list = Agenda.Read(ics, now)!;
        Is(list.Count(m => m.Title == "Stand-up"), 2, "a daily event appears today and tomorrow"); Is(list.First(m => m.Title == "Stand-up").Link?.Service, "Meet", "its meeting link is found");
        Is(list.First(m => m.Title == "ארוחת צהריים").Start.ToUniversalTime(), new DateTimeOffset(2026, 12, 24, 11, 0, 0, TimeSpan.Zero), "a time zone is understood");
        Is(list.Count(m => m.Title == "Holiday" && m.AllDay), 1, "an all-day event appears once"); Is(list.Any(m => m.Title == "Far away"), false, "later events are left out");
        Is(Agenda.Read("not a calendar", now), null, "a file that is no calendar is recognised");
    }

    private static void Sessions(string home)
    {
        double now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); Directory.CreateDirectory(home + "/.claude/sessions"); Directory.CreateDirectory(home + "/.claude/projects/p");
        void File1(string status, double since) => File.WriteAllText(home + "/.claude/sessions/7.json", new JsonObject { ["pid"] = 7, ["sessionId"] = "abc-1", ["cwd"] = @"C:\Users\me\Work\shop", ["status"] = status, ["statusUpdatedAt"] = since, ["hostSessionId"] = "local_00000000-0000-0000-0000-000000000000" }.ToJsonString());
        string Line(string type, params JsonNode[] content) => new JsonObject { ["type"] = type, ["message"] = new JsonObject { ["content"] = new JsonArray(content) } }.ToJsonString();
        File.WriteAllText(home + "/.claude/projects/p/abc-1.jsonl", Line("user", new JsonObject { ["type"] = "text", ["text"] = "Do it" }) + "\n" + Line("assistant", new JsonObject { ["type"] = "text", ["text"] = "Done.\nAll of it" },
            new JsonObject { ["type"] = "tool_use", ["id"] = "k1", ["name"] = "mcp__x__wrap_up", ["input"] = new JsonObject { ["ask"] = "Which version?", ["recap"] = "Ready", ["actions"] = new JsonArray(new JsonObject { ["label"] = "2.4" }, new JsonObject { ["action"] = "commit" }) } }) + "\nbroken{\n");
        var c = new ClaudeCode(home) { Alive = p => p == 7 };
        File1("busy", now - 60000); c.Watch(); File1("idle", now); var s = c.Snapshot()["sessions"]![0]!;
        Is(s.Text("name"), "shop", "a session is named after its folder"); Is(s.Text("cwd"), "/Users/me/Work/shop", "a Windows folder reads like the others"); Is(s.Number("worked"), 60.0, "a finished session is noticed");
        Is(s.Text("last"), "Done. All of it", "the last words"); Is(s["question"].Text("ask"), "Which version?", "the question"); Is(s.Yes("canOpen"), true, "it can be opened");
        var one = c.Find(7)!; Is(c.Question(one, "k1", 0)?.Labels.Length, 1, "only its own answers can be pressed"); Is(c.Question(one, "k1", 1), null, "an app action can't"); Is(c.Question(one, "old", 0), null, "an older question can't");
        c.Dismiss(7); Is(c.Snapshot()["sessions"]![0]!["question"], null, "a dismissed question stays away");
    }

    private static void Usage(string home, string data)
    {
        string Answer(string id, int o) => new JsonObject { ["type"] = "assistant", ["timestamp"] = DateTimeOffset.UtcNow.ToString("O"), ["message"] = new JsonObject { ["id"] = id, ["model"] = "claude-opus-5-6", ["usage"] = new JsonObject { ["input_tokens"] = 1000000, ["output_tokens"] = o } } }.ToJsonString() + "\n";
        var f = home + "/.claude/projects/p/u.jsonl"; File.WriteAllText(f, Answer("a", 10) + Answer("a", 1000000) + Answer("b", 0) + "{\"type\":\"assistant\",\"output_tokens\"");
        var u = new Usage(home, new Store(data)); u.Refresh(); var d = u.Snapshot()["day"]!;
        Is(Math.Round(d.Number("usd")!.Value, 3), 28.0, "an answer written twice counts once"); Is(d.Number("answers"), 2.0, "two answers");
        File.AppendAllText(f, "\n" + Answer("c", 0)); u.Refresh(); Is(Math.Round(u.Snapshot()["day"].Number("usd")!.Value, 3), 32.0, "only the new end is added");
    }

    private static async Task Timer()
    {
        var rang = 0; var t = new FocusTimer(() => rang++);
        Is(t.Act("pause", null).Json.Text("error"), "not-now", "nothing to pause"); Is(t.Act("start", 0).Json.Text("error"), "bad-length", "a bad length");
        t.Act("start", 1); Is(t.Snapshot().Text("state"), "running", "it runs"); Is(t.Act("start", 1).Json.Text("error"), "busy", "one at a time"); t.Act("pause", null); await Task.Delay(50); Is(t.Snapshot().Text("state"), "paused", "it waits"); t.Act("stop", null); Is(t.Snapshot(), null, "it stops"); Is(rang, 0, "no sound");
    }

    /// <summary>A made-up Discord on a local connection: a call on a server with two voice channels and a text channel.</summary>
    private static async Task Call(string data)
    {
        var port = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0); port.Start(); bool mute = false, deaf = false; string? at = "11"; var saved = false; var asked = ""; var visits = 0;
        async Task Serve(System.Net.Sockets.TcpClient c)
        {
            using var s = c.GetStream();
            async Task Send(int kind, JsonNode j) { var t = Encoding.UTF8.GetBytes(j.ToJsonString()); await s.WriteAsync((byte[])[.. BitConverter.GetBytes(kind), .. BitConverter.GetBytes(t.Length), .. t]); }
            try
            {
                while (true)
                {
                    var h = new byte[8]; await s.ReadExactlyAsync(h); var b = new byte[BitConverter.ToInt32(h, 4)]; await s.ReadExactlyAsync(b); var j = JsonRead.Parse(b); var kind = BitConverter.ToInt32(h, 0);
                    if (kind == 0) { visits++; await Send(1, new JsonObject { ["cmd"] = "DISPATCH", ["evt"] = "READY", ["data"] = new JsonObject() }); continue; }
                    if (kind == 4) { asked += " pong"; continue; }
                    var a = j.At("args"); JsonNode? d = new JsonObject(); string? error = null;
                    switch (j.Text("cmd"))
                    {
                        case "AUTHORIZE": if (!saved) { error = "OAuth2 Error: invalid_request: Missing \"redirect_uri\" in request."; break; } d = new JsonObject { ["code"] = "c0de" }; await Send(3, new JsonObject()); break;
                        case "AUTHENTICATE": if (a.Text("access_token") != "good") error = "Invalid token"; break;
                        case "GET_SELECTED_VOICE_CHANNEL": d = at is null ? null : new JsonObject { ["id"] = at, ["name"] = at == "11" ? "Lounge" : "Games", ["guild_id"] = "1" }; await Send(1, new JsonObject { ["evt"] = "SOMETHING", ["nonce"] = null }); break;
                        case "GET_VOICE_SETTINGS": d = new JsonObject { ["mute"] = mute, ["deaf"] = deaf }; break;
                        case "SET_VOICE_SETTINGS": if (a.At("mute") is not null) mute = a.Yes("mute"); if (a.At("deaf") is not null) deaf = a.Yes("deaf"); break;
                        case "GET_CHANNELS": d = new JsonObject { ["channels"] = new JsonArray(new JsonObject { ["id"] = "10", ["name"] = "general", ["type"] = 0 }, new JsonObject { ["id"] = "11", ["name"] = "Lounge", ["type"] = 2 }, new JsonObject { ["id"] = "12", ["name"] = "Games", ["type"] = 2 }) }; break;
                        case "SELECT_VOICE_CHANNEL": if (a.Yes("force")) at = a.At("channel_id") is null ? null : a.Text("channel_id"); break;
                    }
                    await Send(1, new JsonObject { ["cmd"] = j.Text("cmd"), ["nonce"] = j.Text("nonce"), ["evt"] = error is null ? null : "ERROR", ["data"] = error is null ? d : new JsonObject { ["code"] = 4009, ["message"] = error } });
                }
            }
            catch (IOException) { }
        }
        _ = Task.Run(async () => { while (true) _ = Serve(await port.AcceptTcpClientAsync()); });
        var there = true; string token = "good"; var forms = new List<string>();
        async Task<Stream?> Open() { if (!there) return null; var c = new System.Net.Sockets.TcpClient(); await c.ConnectAsync(System.Net.IPAddress.Loopback, ((System.Net.IPEndPoint)port.LocalEndpoint).Port); return c.GetStream(); }
        Task<JsonNode?> Token(Dictionary<string, string> f) { forms.Add(f["grant_type"]); return Task.FromResult<JsonNode?>(new JsonObject { ["access_token"] = token, ["refresh_token"] = "r", ["expires_in"] = 604800 }); }
        var store = new Store(data); var x = new Discord(store, Open, Token); const string id = "1234567890123456789", key = "abcdefghijklmnopqrstuvwxyz";
        Is(x.Ready, false, "Discord is not connected at first"); Is(await x.Use("abc", key) is null, false, "a wrong Client ID is noticed");
        there = false; Is(await x.Use(id, key), "Discord is not open on this computer.", "Discord is closed"); there = true;
        Is((await x.Use(id, key))?.Contains("under Redirects"), true, "a missing redirect is explained"); saved = true;
        Is(await x.Use(id, key), null, "it connects"); await x.Look(); Is(x.Now.Text("channel"), "Lounge", "the call is seen"); Is(asked, " pong", "a ping is answered"); Is(x.Now.Yes("mic"), true, "the microphone is on");
        var began = x.Now.Number("since"); Is((await x.Press("mic")).At("meeting").Yes("mic"), false, "mute"); Is(mute, true, "really muted"); await x.Press("deaf"); Is(deaf, true, "deafen");
        await x.Press("mic"); Is((mute, deaf), (false, false), "the microphone also ends deafened");
        Is((await x.Channels()).List("channels").Count(), 2, "voice channels only"); Is((await x.Move("10")).Text("error"), "no-channel", "a text channel is refused"); Is((await x.Move("12")).At("meeting").Text("channel"), "Games", "moves"); Is(x.Now.Number("since"), began, "still the same call");
        Is((await x.Press("leave")).Yes("ok"), true, "leaves"); Is(x.Now, null, "the panel goes away"); at = "11";
        var again = new Discord(store, Open, Token); await again.Look(); Is(again.Now.Text("channel"), "Lounge", "remembered after a restart"); Is(forms.Count, 1, "without asking for a new token");
        Is(Encoding.UTF8.GetString(File.ReadAllBytes(Path.Combine(data, "discord.bin"))).Contains("good"), true, "kept in the secret file"); port.Stop();
    }

    private static async Task HookTrip(string data)
    {
        var pc = new Nothing(); await using var s = new Server(pc, new Store(data), 41000 + Random.Shared.Next(2000) * 2, false); await s.Start();
        async Task<string> Ask() { var o = new MemoryStream(); await Hook.Run(data, new MemoryStream(Encoding.UTF8.GetBytes("{\"tool_name\":\"Bash\",\"cwd\":\"C:\\\\Work\\\\shop\",\"tool_input\":{\"command\":\"npm test\"}}")), o); return Encoding.UTF8.GetString(o.ToArray()); }
        Is(await Ask(), "", "without a phone the hook stays silent");
        s.Phones.Begin(); var shortCode = s.Phones.Typed; Is(shortCode.Length, 8, "a code to type"); Is(s.Phones.Pair(shortCode, "x", "").Error, null, "it pairs"); Is(s.Phones.Pair(shortCode, "x", "").Error, "closed", "once");
        var token = s.Phones.Pair(s.Phones.Begin(), "x", "").Token; using var http = new HttpClient { BaseAddress = new($"http://127.0.0.1:{s.Port + 1}") }; http.DefaultRequestHeaders.Authorization = new("Bearer", token); await http.GetStringAsync("/v1/state");
        foreach (var ok in new[] { true, false })
        {
            var asking = Ask(); JsonNode? w = null; for (var t = Stopwatch.StartNew(); w is null && t.Elapsed.TotalSeconds < 3; await Task.Delay(50)) w = s.Approvals.Waiting().FirstOrDefault();
            if (ok) { Is(w.Text("detail"), "npm test", "the phone sees the whole command"); Is(w.Text("project"), "Work / shop", "and where"); }
            s.Approvals.Answer(w.Text("id"), ok); Is(JsonRead.Parse(Encoding.UTF8.GetBytes(await asking)).At("hookSpecificOutput").At("decision").Text("behavior"), ok ? "allow" : "deny", $"the answer {(ok ? "allow" : "deny")} comes back");
        }
        http.DefaultRequestHeaders.Add("X-Redeck-Hook", "wrong"); Is((int)(await http.GetAsync("/local/approval?id=x")).StatusCode, 403, "a wrong hook code is refused");
        pc.Locked = true; Is(await Ask(), "", "a locked computer asks nobody");
    }
}
