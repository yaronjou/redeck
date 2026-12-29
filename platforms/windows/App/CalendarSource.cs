using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Text;

namespace Redeck;

/// <summary>Where the events come from: a private calendar address (ICS) that the user pasted, otherwise classic Outlook while it runs.
/// The new Outlook has no interface for other programs. Reading the address is the only thing Redeck does on the internet, and only when it is set.</summary>
internal sealed class CalendarSource(Store store, Agenda agenda)
{
    private static readonly HttpClient http = new() { Timeout = TimeSpan.FromSeconds(20), MaxResponseContentBufferSize = 20 << 20 };
    private DateTime icsAt; private string? ics; private bool outlook;
    public string Address => store.ReadSecret("calendar") is { } b ? Encoding.UTF8.GetString(b) : "";
    public string? Problem { get; private set; } = "Paste a calendar address in Redeck on the computer, or open classic Outlook";
    public bool Working => Address != "" ? ics is not null : outlook;

    /// <summary>Null when the address works and is kept, otherwise what is wrong, for the user.</summary>
    public async Task<string?> Use(string text)
    {
        text = text.Trim(); if (text.StartsWith("webcal://", StringComparison.OrdinalIgnoreCase)) text = "https" + text[6..];
        if (text == "") { store.WriteSecret("calendar", []); ics = null; await Refresh(); return null; }
        if (!Uri.TryCreate(text, UriKind.Absolute, out var u) || u.Scheme != "https") return "The address must start with https://";
        try { var body = await http.GetStringAsync(u); if (Agenda.Read(body, DateTimeOffset.Now) is null) return "This address is not a calendar. Look for the one that ends with .ics"; ics = body; icsAt = DateTime.UtcNow; store.WriteSecret("calendar", Encoding.UTF8.GetBytes(text)); await Refresh(); return null; }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { return "The calendar did not answer. Check the address."; }
    }

    public async Task Refresh()
    {
        if (Address is { Length: > 0 } a)
        {
            if (DateTime.UtcNow - icsAt > TimeSpan.FromMinutes(5)) { icsAt = DateTime.UtcNow; try { ics = await http.GetStringAsync(a); Problem = null; } catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { Problem = "The calendar address does not answer"; } }
            if (ics is not null) agenda.Set(Agenda.Read(ics, DateTimeOffset.Now) ?? []);
            return;
        }
        var p = Process.GetProcessesByName("OUTLOOK"); foreach (var x in p) x.Dispose(); if (p.Length == 0) { if (!outlook) agenda.Set([]); return; }   // never starts Outlook; keeps the last events after it closed
        try { agenda.Set(await Sta(Outlook)); outlook = true; Problem = null; } catch (Exception e) when (e is COMException or InvalidCastException or Microsoft.CSharp.RuntimeBinder.RuntimeBinderException) { Log.Write(e.Message); Problem = "Outlook did not show its calendar"; }
    }

    private static List<Meeting> Outlook()
    {
        var list = new List<Meeting>(); var type = Type.GetTypeFromProgID("Outlook.Application"); if (type is null) return list;
        dynamic app = Activator.CreateInstance(type)!;
        try
        {
            dynamic items = app.GetNamespace("MAPI").GetDefaultFolder(9).Items; items.Sort("[Start]"); items.IncludeRecurrences = true;   // 9: calendar. The order matters: sort first
            var from = DateTime.Today; string F(DateTime d) => d.ToString("g"); dynamic near = items.Restrict($"[Start] < '{F(from.AddDays(2))}' AND [End] > '{F(from)}'");
            for (dynamic? i = near.GetFirst(); i is not null && list.Count < 60; i = near.GetNext())
            {
                bool all = i.AllDayEvent; int status = i.MeetingStatus, answer = i.ResponseStatus; var away = status is 5 or 7 || answer == 4;   // cancelled, or declined
                list.Add(new(((string?)i.Subject ?? "Event").Cut(200), new DateTimeOffset((DateTime)i.StartUTC, TimeSpan.Zero), new DateTimeOffset((DateTime)i.EndUTC, TimeSpan.Zero), all, away, all || away ? null : MeetingLink.Find((string?)i.Location, (string?)i.Body)));
            }
        }
        finally { Marshal.FinalReleaseComObject(app); }
        return list;
    }
    /// <summary>Outlook wants an old-style thread.</summary>
    private static Task<T> Sta<T>(Func<T> work)
    {
        var done = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously); var t = new Thread(() => { try { done.SetResult(work()); } catch (Exception e) { done.SetException(e); } }) { IsBackground = true };
        t.SetApartmentState(ApartmentState.STA); t.Start(); return done.Task;
    }
}
