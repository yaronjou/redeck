using System.Text.Json;
using System.Text.Json.Nodes;

namespace Redeck;

/// <summary>protocol/v1.json: the routes, what each needs, and what a locked computer may say.</summary>
public sealed class Contract
{
    public sealed record Route(string Method, string Path, bool Open, bool Always, string[] WhenLocked, string? Feature, JsonObject? Body, JsonObject? Query)
    {
        public string Key => $"{Method} {Path[3..]}";
    }

    public static readonly Contract V1 = new();
    public readonly Route[] Routes;
    public readonly Dictionary<string, string> Commands;
    public readonly HashSet<string> LockedState;
    public readonly int Version, BodyBytes, PairSeconds, PairAttempts;

    private Contract()
    {
        var j = JsonNode.Parse(Files.Read("v1.json")!)!;
        Version = (int)j["version"]!; BodyBytes = (int)j["limits"]!["bodyBytes"]!; PairSeconds = (int)j["limits"]!["pairSeconds"]!; PairAttempts = (int)j["limits"]!["pairAttempts"]!;
        Commands = j["commands"]!.AsObject().ToDictionary(c => c.Key, c => (string)c.Value!);
        LockedState = j["lockedState"]!.AsArray().Select(n => (string)n!).ToHashSet();
        Routes = j["routes"]!.AsArray().Select(r => new Route((string)r!["m"]!, (string)r["p"]!, r["open"] is not null, r["whenLocked"] is JsonValue v && v.GetValueKind() == JsonValueKind.True,
            r["whenLocked"] is JsonArray a ? a.Select(n => (string)n!).ToArray() : [], (string?)r["feature"], r["body"] as JsonObject, r["query"] as JsonObject)).ToArray();
    }

    /// <summary>The name of the first field that is missing or has the wrong kind, or null when all is well.</summary>
    public static string? Wrong(JsonObject? rules, JsonObject given)
    {
        foreach (var (name, rule) in rules ?? [])
        {
            var has = given.TryGetPropertyValue(name, out var v) && v is not null;
            if (rule is JsonArray choices) { if (!has || v!.GetValueKind() != JsonValueKind.String || !choices.Any(c => (string)c! == (string)v!)) return name; continue; }
            var kind = (string)rule!;
            if (!has) { if (kind.EndsWith('?')) continue; return name; }
            var k = v!.GetValueKind();
            var ok = kind.TrimEnd('?') switch
            {
                "string" => k == JsonValueKind.String && ((string)v!).Length < 4096,
                "number" => k == JsonValueKind.Number,
                "boolean" => k is JsonValueKind.True or JsonValueKind.False,
                "object" => k == JsonValueKind.Object,
                _ => false
            };
            if (!ok) return name;
        }
        return null;
    }
}

/// <summary>Files carried inside the program: the contract and the phone's page.</summary>
public static class Files
{
    public static byte[]? Read(string name)
    {
        using var s = typeof(Files).Assembly.GetManifestResourceStream(name);
        if (s is null) return null;
        var m = new MemoryStream(); s.CopyTo(m); return m.ToArray();
    }
}
