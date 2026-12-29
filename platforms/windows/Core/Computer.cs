using System.Text.Json.Nodes;

namespace Redeck;

/// <summary>What the server needs from the computer it runs on. The server has already checked the phone, the lock, the feature and the fields.</summary>
public interface IComputer
{
    string Name { get; }
    string Os { get; }
    /// <summary>Unknown counts as locked.</summary>
    bool Locked { get; }
    /// <summary>{ feature: { state, reason? } }. What is missing here is hidden on the phone.</summary>
    JsonObject Features();
    /// <summary>Everything for GET /state except layout, which the server adds.</summary>
    JsonObject State();
    JsonObject DefaultLayout();
    /// <summary>Runs a route such as "POST /launch". Null means: it is not there any more.</summary>
    Task<Reply?> Act(string route, JsonObject body, CancellationToken cancel);
}

/// <summary>JSON, or a picture.</summary>
public sealed record Reply(JsonNode? Json, byte[]? Bytes = null, string Type = "application/json")
{
    public static implicit operator Reply(JsonNode j) => new(j);
    public static Reply Ok => new(new JsonObject { ["ok"] = true });
    public static Reply No(string error) => new(new JsonObject { ["ok"] = false, ["error"] = error });
}

/// <summary>The focus timer. It runs here, so every phone shows the same time.</summary>
public sealed class FocusTimer(Action ring)
{
    private readonly object gate = new();
    private string state = ""; private double total, end, left; private CancellationTokenSource? alarm;
    private static double Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() / 1000.0;

    public JsonObject? Snapshot()
    {
        lock (gate) return state == "" ? null : new() { ["state"] = state, ["total"] = total, ["left"] = state == "running" ? Math.Max(0, end - Now) : left, ["end"] = end * 1000, ["clock"] = false };
    }
    public Reply Act(string what, double? minutes)
    {
        lock (gate)
        {
            string? error = null;
            switch (what)
            {
                case "start":
                    if (minutes is not (>= 1 and <= 600)) error = "bad-length"; else if (state is "running" or "paused") error = "busy";
                    else { total = Math.Round(minutes.Value) * 60; Run(total); }
                    break;
                case "pause": if (state != "running") error = "not-now"; else { alarm?.Cancel(); left = Math.Max(0, end - Now); state = "paused"; } break;
                case "resume": if (state != "paused") error = "not-now"; else Run(left); break;
                default: alarm?.Cancel(); state = ""; break;
            }
            var r = new JsonObject { ["ok"] = error is null, ["timer"] = Snapshot() }; if (error is not null) r["error"] = error;
            return r;
        }
    }
    private void Run(double seconds)
    {
        alarm?.Cancel(); var mine = alarm = new(); end = Now + seconds; state = "running";
        _ = Task.Delay(TimeSpan.FromSeconds(seconds), mine.Token).ContinueWith(_ =>
        {
            lock (gate) { if (mine.IsCancellationRequested) return; state = "done"; left = 0; }
            ring();
        }, TaskContinuationOptions.OnlyOnRanToCompletion);
    }
}

/// <summary>Permission requests from Claude Code that wait for a phone. A request disappears when the hook stops asking.</summary>
public sealed class Approvals
{
    private sealed class Item { public required string Id; public required JsonObject Info; public double Asked; public bool? Answer; }
    private readonly List<Item> items = [];
    private static double Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    public string? Add(JsonObject j)
    {
        static string Text(JsonObject j, string k, int max) { var s = (j[k] as JsonValue)?.TryGetValue(out string? t) == true ? t : ""; return s.Length > max ? s[..max] : s; }
        if ((j["detail"] as JsonValue)?.TryGetValue(out string? detail) != true || detail!.Length > 6000) return null;   // never ask about something shown only in part
        lock (items)
        {
            Drop(); if (items.Count >= 20) return null;
            var id = Guid.NewGuid().ToString();
            items.Add(new() { Id = id, Asked = Now, Info = new() { ["id"] = id, ["at"] = Now, ["project"] = Text(j, "project", 120), ["tool"] = Text(j, "tool", 120), ["note"] = Text(j, "note", 300), ["detail"] = detail } });
            return id;
        }
    }
    /// <summary>The hook asks: allow, deny, wait or gone. An answer is given out once.</summary>
    public string Poll(string id)
    {
        lock (items)
        {
            Drop(); var i = items.Find(x => x.Id == id); if (i is null) return "gone";
            if (i.Answer is bool a) { items.Remove(i); return a ? "allow" : "deny"; }
            i.Asked = Now; return "wait";
        }
    }
    public bool Answer(string id, bool ok) { lock (items) { Drop(); var i = items.Find(x => x.Id == id && x.Answer is null); if (i is null) return false; i.Answer = ok; return true; } }
    public JsonArray Waiting() { lock (items) { Drop(); return new(items.Where(i => i.Answer is null).Select(i => (JsonNode)i.Info.DeepClone()).ToArray()); } }
    private void Drop() => items.RemoveAll(i => Now - i.Asked > 5000);
}
