using System.Text.Json;
using System.Text.Json.Nodes;

namespace Redeck;

/// <summary>Reading files that other programs write: a missing or odd field is empty, never an error.</summary>
public static class JsonRead
{
    public static JsonNode? At(this JsonNode? n, string key) => n is JsonObject o && o.TryGetPropertyValue(key, out var v) ? v : null;
    public static string Text(this JsonNode? n, string key) => n.At(key) is JsonValue v && v.TryGetValue(out string? s) ? s : "";
    public static double? Number(this JsonNode? n, string key) => n.At(key) is JsonValue v && v.GetValueKind() == JsonValueKind.Number && double.TryParse(v.ToJsonString(), System.Globalization.CultureInfo.InvariantCulture, out var d) && double.IsFinite(d) ? d : null;
    public static bool Yes(this JsonNode? n, string key) => n.At(key) is JsonValue v && v.GetValueKind() == JsonValueKind.True;
    public static IEnumerable<JsonNode?> List(this JsonNode? n, string key) => n.At(key) as JsonArray ?? [];
    public static JsonNode? Parse(ReadOnlySpan<byte> b) { try { return JsonNode.Parse(b); } catch (JsonException) { return null; } }
    public static string Cut(this string s, int max) => s.Length > max ? s[..max] : s;
}
