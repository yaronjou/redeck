using System.Text.RegularExpressions;

namespace Redeck;

/// <summary>The "join" link of a calendar event. Invitations come from other people, so only the meeting services' own addresses count,
/// and the link stays on the computer: a phone asks to join an event, never to open an address.</summary>
public sealed partial record MeetingLink(string Service, string Url)
{
    public static MeetingLink? Find(params string?[] texts)
    {
        foreach (var t in texts) foreach (Match m in Links().Matches(t ?? "")) if (From(m.Value.TrimEnd('.', ',', ';', ')', ']')) is { } l) return l;
        return null;
    }

    public static MeetingLink? From(string text)
    {
        if (!Uri.TryCreate(text.Replace("&amp;", "&"), UriKind.Absolute, out var u)) return null;
        // Outlook wraps links in its own checker: look at the address inside.
        if (u.Host.EndsWith(".safelinks.protection.outlook.com", StringComparison.OrdinalIgnoreCase) && Query(u, "url") is { } inner && !Uri.TryCreate(inner, UriKind.Absolute, out u)) return null;
        if (u.Scheme != "https" || u.UserInfo != "" || !u.IsDefaultPort) return null;
        string h = u.IdnHost.ToLowerInvariant(), p = u.AbsolutePath;
        bool Under(string d) => h == d || h.EndsWith("." + d);
        if (h is "teams.microsoft.com" or "teams.live.com" or "teams.cloud.microsoft" && (p.StartsWith("/l/meetup-join/") || p.StartsWith("/meet/"))) return new("Teams", "msteams" + u.AbsoluteUri[5..]);
        if (Under("zoom.us") && ZoomPath().Match(p) is { Success: true } z)
        {
            var q = $"action=join&confno={z.Groups[1].Value}"; foreach (var k in new[] { "pwd", "tk" }) if (Query(u, k) is { } v) q += $"&{k}={Uri.EscapeDataString(v)}";
            return new("Zoom", $"zoommtg://{h}/join?{q}");
        }
        if (h == "meet.google.com" && MeetPath().IsMatch(p)) return new("Meet", u.AbsoluteUri);
        if (Under("webex.com") && (p.Contains("/meet/") || p.Contains("/j.php") || p.Contains("/wbxmjs/"))) return new("Webex", u.AbsoluteUri);
        return null;
    }
    private static string? Query(Uri u, string name) => u.Query.TrimStart('?').Split('&').Select(x => x.Split('=', 2)).Where(x => x.Length == 2 && x[0] == name).Select(x => Uri.UnescapeDataString(x[1])).FirstOrDefault();

    [GeneratedRegex(@"https://[^\s<>""']+", RegexOptions.IgnoreCase)] private static partial Regex Links();
    [GeneratedRegex(@"^/(?:j|w)/([0-9]{9,12})$")] private static partial Regex ZoomPath();
    [GeneratedRegex(@"^/[a-z]{3}-[a-z]{4}-[a-z]{3}$")] private static partial Regex MeetPath();
}
