using System.Diagnostics;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Redeck;

/// <summary>Running Claude Code sessions. Claude Code writes one file per session to .claude/sessions (busy, waiting or idle); the
/// session's transcript in .claude/projects adds its cost, last words and question. These files are Claude Code's own and can change.</summary>
public sealed partial class ClaudeCode(string home)
{
    public sealed record Session(int Pid, JsonNode Info) { public string Status => Info.Text("status"); public double Since => Info.Number("statusUpdatedAt") ?? Info.Number("updatedAt") ?? 0; public string Name => Info.Text("name"); }
    private sealed record Tail(double Cost, string Last, JsonObject? Question);
    private const double Old = 12 * 3600_000.0;
    private readonly object gate = new();
    private readonly Dictionary<string, (DateTime At, Tail Tail)> cache = []; private readonly Dictionary<int, double> working = [], putAway = []; private readonly Dictionary<int, (double At, double Worked)> finished = [];
    private static double Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    private string Sessions => Path.Combine(home, ".claude", "sessions");
    public bool Installed => Directory.Exists(Sessions);
    /// <summary>For tests.</summary>
    public Func<int, bool> Alive = pid => { try { using var p = Process.GetProcessById(pid); return !p.HasExited; } catch (Exception e) when (e is ArgumentException or InvalidOperationException) { return false; } catch (System.ComponentModel.Win32Exception) { return true; } };

    public List<Session> All()
    {
        if (!Installed) return [];
        var list = new List<Session>();
        foreach (var f in Directory.EnumerateFiles(Sessions, "*.json")) if (Bytes(f) is { } b && JsonRead.Parse(b) is JsonObject j && j.Number("pid") is > 0 and < int.MaxValue and var pid && Alive((int)pid)) list.Add(new((int)pid, j));
        return list;
    }
    private static byte[]? Bytes(string f) { try { using var s = new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete); var m = new MemoryStream(); s.CopyTo(m); return m.ToArray(); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; } }

    /// <summary>Notices sessions that finish, whether or not a phone looks. Call it every few seconds.</summary>
    public void Watch() => Watch(All());
    private void Watch(List<Session> all)
    {
        lock (gate)
        {
            foreach (var s in all)
                if (s.Status == "busy") { finished.Remove(s.Pid); working.TryAdd(s.Pid, s.Since); }
                else if (s.Status == "idle" && working.Remove(s.Pid, out var from)) finished[s.Pid] = (s.Since, Math.Max(0, s.Since - from) / 1000);
            var pids = all.Select(s => s.Pid).ToHashSet();
            foreach (var k in working.Keys.Except(pids).ToArray()) working.Remove(k);
            foreach (var k in putAway.Keys.Except(pids).ToArray()) putAway.Remove(k);
            foreach (var k in finished.Where(f => !pids.Contains(f.Key) || Now - f.Value.At > Old).Select(f => f.Key).ToArray()) finished.Remove(k);
        }
    }

    /// <summary>The Claude app's own link to a session, or null for one that runs in a terminal.</summary>
    public static string? Link(Session s) => HostId().IsMatch(s.Info.Text("hostSessionId")) ? "claude://claude.ai/epitaxy/" + s.Info.Text("hostSessionId") : null;
    public Session? Find(int pid) => All().Find(s => s.Pid == pid);
    public void Opened(int pid) { lock (gate) finished.Remove(pid); }
    public void Dismiss(int pid) { var s = Find(pid); lock (gate) { finished.Remove(pid); if (s is not null) putAway[pid] = s.Since; } }

    /// <summary>The question and its pressable answers, when it is still the one the phone showed.</summary>
    public (string Ask, string[] Labels, int Pick)? Question(Session s, string key, int pick)
    {
        var q = s.Status == "idle" && key != "" ? Read(s.Info.Text("sessionId")).Question : null;
        if (q is null || q.Text("key") != key) return null;
        var answers = q.List("answers").ToList(); if (pick < 0 || pick >= answers.Count || !answers[pick].Yes("can")) return null;
        var can = answers.Where(a => a.Yes("can")).ToList(); return (q.Text("ask"), [.. can.Select(a => a.Text("label"))], can.IndexOf(answers[pick]));
    }

    public JsonObject Snapshot()
    {
        var all = All(); Watch(all); var now = Now; var rows = new List<(int Rank, double Since, JsonObject Row)>();
        foreach (var s in all)
        {
            var cwd = Drive().Replace(s.Info.Text("cwd").Replace('\\', '/'), ""); var t = Read(s.Info.Text("sessionId")); double put; (double At, double Worked) done; bool isPut, isDone;
            lock (gate) { isPut = putAway.TryGetValue(s.Pid, out put); isDone = finished.TryGetValue(s.Pid, out done); }
            var name = s.Name != "" ? s.Name : cwd.Contains("/scratch-workspaces/") ? "No folder" : cwd.TrimEnd('/').Split('/')[^1];
            var row = new JsonObject { ["pid"] = s.Pid, ["name"] = name, ["cwd"] = cwd, ["status"] = s.Status, ["waitingFor"] = s.Info.Text("waitingFor"), ["since"] = s.Since, ["started"] = s.Info.Number("startedAt") ?? 0, ["app"] = s.Info.Text("entrypoint") == "claude-desktop" ? "desktop" : "terminal", ["cost"] = t.Cost, ["last"] = t.Last, ["canOpen"] = Link(s) is not null };
            var asks = t.Question is not null && s.Status != "busy" && now - s.Since < Old && !(isPut && put == s.Since);
            if (asks) row["question"] = t.Question!.DeepClone();
            isDone &= s.Status == "idle"; if (isDone) { row["finished"] = done.At; row["worked"] = done.Worked; }
            rows.Add((s.Status == "waiting" ? 0 : s.Status == "busy" ? 3 : asks ? 1 : isDone ? 2 : 4, s.Since, row));
        }
        return new() { ["sessions"] = new JsonArray([.. rows.OrderBy(r => r.Rank).ThenByDescending(r => r.Since).Select(r => (JsonNode)r.Row)]), ["usage"] = Limits() };
    }

    /// <summary>Plan limits as Claude Code last fetched them. Nothing is sent anywhere.</summary>
    private JsonObject Limits()
    {
        var c = Bytes(Path.Combine(home, ".claude.json")) is { } b ? JsonRead.Parse(b).At("cachedUsageUtilization") : null;
        return new() { ["at"] = c.Number("fetchedAtMs") ?? 0, ["limits"] = new JsonArray([.. c.At("utilization").List("limits").Select(l => (JsonNode)new JsonObject { ["group"] = l.Text("group"), ["model"] = l.At("scope").At("model").Text("display_name"), ["percent"] = l.Number("percent") ?? 0, ["resets"] = l.Text("resets_at") })]) };
    }

    private Tail Read(string id)
    {
        var none = new Tail(0, "", null); var root = Path.Combine(home, ".claude", "projects");
        if (!SessionId().IsMatch(id) || !Directory.Exists(root)) return none;
        var path = Directory.EnumerateDirectories(root).Select(d => Path.Combine(d, id + ".jsonl")).FirstOrDefault(File.Exists); if (path is null) return none;
        var at = File.GetLastWriteTimeUtc(path); lock (gate) if (cache.TryGetValue(path, out var hit) && hit.At == at) return hit.Tail;
        double cost = 0; var last = ""; JsonObject? question = null; var looking = true; var answered = new HashSet<string>();
        foreach (var line in End(path, 400_000).Reverse())
        {
            if (cost != 0 && last != "" && !looking) break;
            if (JsonRead.Parse(Encoding.UTF8.GetBytes(line)) is not JsonObject j) continue;
            var type = j.Text("type"); if (cost == 0 && type == "cost-state") cost = j.Number("totalCostUSD") ?? 0;
            if (j.Yes("isSidechain") || type is not ("user" or "assistant")) continue;
            var raw = j.At("message").At("content"); var content = raw as JsonArray ?? (raw is JsonValue v && v.TryGetValue(out string? s) ? [new JsonObject { ["type"] = "text", ["text"] = s }] : []);
            if (type == "user")
            {
                if (!looking) continue;
                foreach (var block in content)
                {
                    if (block.Text("tool_use_id") is { Length: > 0 } a) answered.Add(a);
                    // The app and Claude Code also write to this side; their notes begin with a tag.
                    var text = block.Text("text").Trim(); if ((block.Text("type") == "image" || text != "" && !text.StartsWith('<')) && !j.Yes("isMeta") && !j.Yes("isCompactSummary")) looking = false;
                }
                continue;
            }
            foreach (var block in content.Reverse())
            {
                if (last == "" && block.Text("type") == "text") last = block.Text("text").Trim().Replace('\n', ' ').Cut(220);
                if (!looking || block.Text("type") != "tool_use" || block.At("input") is not JsonObject input) continue;
                if (block.Text("name").EndsWith("__wrap_up")) { looking = false; question = Ask(block.Text("id"), input.Text("ask"), input.List("actions"), "line", input.Text("recap")); }   // how the Claude app ends a turn
                else if (block.Text("name") == "AskUserQuestion" && !answered.Contains(block.Text("id"))) { looking = false; var q = input.List("questions").FirstOrDefault(); question = Ask("", q.Text("question"), q.List("options"), "description", ""); }
            }
        }
        var t = new Tail(cost, last, question); lock (gate) cache[path] = (at, t); return t;
    }
    private static JsonObject? Ask(string key, string ask, IEnumerable<JsonNode?> answers, string line, string recap)
    {
        ask = ask.Trim(); if (ask == "") return null;
        // An app action (commit, open a pull request…) has a button with the app's own words: that one stays on the computer.
        var list = answers.Take(4).Select(a => (L: a.Text("label") is { Length: > 0 } l ? l : a.Text("action"), A: a)).Where(x => x.L != "")
            .Select(x => (JsonNode)new JsonObject { ["label"] = x.L.Cut(60), ["line"] = x.A.Text(line).Cut(160), ["can"] = key != "" && x.A.At("action") is null && x.L.Length <= 60 });
        return new() { ["key"] = key, ["ask"] = ask.Cut(400), ["answers"] = new JsonArray([.. list]), ["recap"] = recap.Cut(400) };
    }
    private static string[] End(string path, long size)
    {
        try
        {
            using var s = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete); s.Seek(Math.Max(0, s.Length - size), SeekOrigin.Begin);
            using var r = new StreamReader(s, Encoding.UTF8); return r.ReadToEnd().Split('\n', StringSplitOptions.RemoveEmptyEntries);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return []; }
    }

    [GeneratedRegex("^local_[0-9a-f-]{36}$")] private static partial Regex HostId();
    [GeneratedRegex("^[A-Za-z0-9-]{1,80}$")] private static partial Regex SessionId();
    [GeneratedRegex("^[A-Za-z]:(?=/)")] private static partial Regex Drive();
}
