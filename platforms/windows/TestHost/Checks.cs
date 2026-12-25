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
        try { Links(); Calendar(); Sessions(Path.Combine(dir, "home")); Usage(Path.Combine(dir, "home"), Path.Combine(dir, "u")); await Timer(); await HookTrip(Path.Combine(dir, "h")); } finally { Directory.Delete(dir, true); }
        Console.WriteLine(bad == 0 ? "All good" : $"{bad} failed"); return bad;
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
