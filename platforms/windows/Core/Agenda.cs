using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using Ical.Net.CalendarComponents;
using Ical.Net.DataTypes;

namespace Redeck;

public sealed record Meeting(string Title, DateTimeOffset Start, DateTimeOffset End, bool AllDay, bool Away, MeetingLink? Link, string Color = "#3e8ed0")
{
    public string Key => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes($"{Title}|{Start.ToUnixTimeSeconds()}|{End.ToUnixTimeSeconds()}")))[..16];
}

/// <summary>Today's and tomorrow's events, from a source the program chooses.</summary>
public sealed class Agenda
{
    private volatile Meeting[] now = [];
    public void Set(IEnumerable<Meeting> list) => now = [.. list.Where(m => m.End > DateTimeOffset.Now).OrderBy(m => m.AllDay ? 0 : 1).ThenBy(m => m.Start).DistinctBy(m => m.Key).Take(14)];
    public MeetingLink? Link(string key) => Array.Find(now, m => m.Key == key && m.End > DateTimeOffset.Now)?.Link;
    public JsonObject Snapshot() => new()
    {
        ["status"] = "ok",
        ["events"] = new JsonArray([.. now.Where(m => m.End > DateTimeOffset.Now).Select(m => (JsonNode)new JsonObject { ["key"] = m.Key, ["title"] = m.Title, ["start"] = m.Start.ToUnixTimeMilliseconds(), ["end"] = m.End.ToUnixTimeMilliseconds(), ["allDay"] = m.AllDay, ["away"] = m.Away, ["color"] = m.Color, ["join"] = m.Link?.Service ?? "" })])
    };

    /// <summary>Reads a calendar file (ICS), with repeating events written out, from the start of today to the end of tomorrow. Null: this is no calendar.</summary>
    public static List<Meeting>? Read(string ics, DateTimeOffset now)
    {
        var from = new DateTimeOffset(now.Date, now.Offset); var to = from.AddDays(2); var list = new List<Meeting>();
        Ical.Net.Calendar? cal; try { cal = Ical.Net.Calendar.Load(ics); } catch (Exception e) when (e is System.Runtime.Serialization.SerializationException or FormatException or ArgumentException) { return null; }
        if (cal is null) return null;
        foreach (var o in cal.GetOccurrences<CalendarEvent>(new CalDateTime(from.UtcDateTime.AddDays(-1), "UTC")).TakeWhile(o => Time(o.Period.StartTime) < to))
        {
            if (o.Source is not CalendarEvent e) continue;
            var start = Time(o.Period.StartTime); var end = o.Period.EffectiveEndTime is { } x ? Time(x) : start;
            if (end <= from) continue;
            list.Add(new((e.Summary ?? "Event").Cut(200), start, end, e.IsAllDay, e.Status == "CANCELLED", e.IsAllDay || e.Status == "CANCELLED" ? null : MeetingLink.Find(e.Url?.ToString(), e.Location, e.Properties.FirstOrDefault(p => p.Name == "X-GOOGLE-CONFERENCE")?.Value?.ToString(), e.Properties.FirstOrDefault(p => p.Name == "X-MICROSOFT-SKYPETEAMSMEETINGURL")?.Value?.ToString(), e.Description)));
        }
        return list;
    }
    private static DateTimeOffset Time(CalDateTime t) => t.IsUtc || t.TzId is not null ? new DateTimeOffset(t.AsUtc, TimeSpan.Zero) : new DateTimeOffset(DateTime.SpecifyKind(t.Value, DateTimeKind.Local));
}
