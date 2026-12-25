using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;
using QRCoder;

namespace Redeck;

/// <summary>The look of both windows: dark, with few and large elements.</summary>
internal abstract class Dialog : Window
{
    protected static readonly Brush Soft = new SolidColorBrush(Color.FromArgb(0xB8, 255, 255, 255)), Card = new SolidColorBrush(Color.FromArgb(0x1C, 255, 255, 255)), Warm = new SolidColorBrush(Color.FromRgb(0xFF, 0xB0, 0x6B)), Good = new SolidColorBrush(Color.FromRgb(0x9D, 0xB8, 0x9C));
    protected Dialog(string title, double w, double h)
    {
        Title = title; Width = w; Height = h; ResizeMode = ResizeMode.CanMinimize; WindowStartupLocation = WindowStartupLocation.CenterScreen; Foreground = Brushes.White; FontFamily = new("Segoe UI Variable Text, Segoe UI"); FontSize = 17; UseLayoutRounding = true;
        Background = new RadialGradientBrush(Color.FromRgb(0x22, 0x25, 0x2C), Color.FromRgb(0x05, 0x05, 0x07)) { Center = new(.5, 0), GradientOrigin = new(.5, 0), RadiusX = 1, RadiusY = .95 };
        SourceInitialized += (_, _) => { var on = 1; _ = Native.DwmSetWindowAttribute(new WindowInteropHelper(this).Handle, 20, ref on, 4); };   // a dark title bar
    }
    protected static TextBlock Say(string s, double size, Brush? color = null, bool bold = false) => new() { Text = s, FontSize = size, Foreground = color ?? Brushes.White, FontWeight = bold ? FontWeights.SemiBold : FontWeights.Normal, TextWrapping = TextWrapping.Wrap, FontFamily = size > 24 ? new("Segoe UI Variable Display, Segoe UI") : new("Segoe UI Variable Text, Segoe UI") };
    protected static Button Pill(string text, Action click)
    {
        var face = new FrameworkElementFactory(typeof(Border)); face.SetValue(Border.CornerRadiusProperty, new CornerRadius(24)); face.SetValue(Border.BackgroundProperty, new TemplateBindingExtension(Control.BackgroundProperty));
        var label = new FrameworkElementFactory(typeof(ContentPresenter)); label.SetValue(HorizontalAlignmentProperty, HorizontalAlignment.Center); label.SetValue(VerticalAlignmentProperty, VerticalAlignment.Center); face.AppendChild(label);
        var b = new Button { Content = text, Height = 48, MinWidth = 120, Background = Brushes.White, Foreground = Brushes.Black, FontWeight = FontWeights.SemiBold, Template = new(typeof(Button)) { VisualTree = face }, HorizontalAlignment = HorizontalAlignment.Left }; b.Click += (_, _) => click(); return b;
    }
}

/// <summary>The QR code a phone scans. The code changes by itself before it runs out.</summary>
internal sealed class AddPhone : Dialog
{
    private readonly Server server; private readonly Border card = new() { Width = 300, Height = 300, CornerRadius = new(38), Background = Brushes.White, Padding = new(28) }; private readonly TextBlock title, text, note, typed; private readonly DispatcherTimer renew = new() { Interval = TimeSpan.FromSeconds(100) };

    public AddPhone(Server s) : base("Redeck", 780, 440)
    {
        server = s; title = Say("Add a phone", 34, bold: true); text = Say("Point the phone’s camera at the code. The phone and this computer must be on the same Wi-Fi.", 18, Soft); text.Margin = new(0, 10, 0, 0);
        note = Say("If Windows asks about network access, choose Allow. Redeck answers only devices in your home.", 15, Soft); note.Margin = new(0, 18, 0, 0);
        typed = Say("", 16); typed.Margin = new(0, 18, 0, 0);
        var words = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Width = 320, Margin = new(52, 0, 0, 0), Children = { title, text, typed, note } };
        Content = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center, Children = { card, words } };
        renew.Tick += (_, _) => Draw(); renew.Start(); Closed += (_, _) => renew.Stop(); Draw();
    }
    private void Draw()
    {
        if (Home.Address() is null) { title.Text = "No network"; text.Text = "Connect this computer to your home Wi-Fi. The code appears here by itself."; card.Child = null; typed.Text = ""; renew.Interval = TimeSpan.FromSeconds(3); return; }
        renew.Interval = TimeSpan.FromSeconds(100); title.Text = "Add a phone"; text.Text = "Point the phone’s camera at the code. The phone and this computer must be on the same Wi-Fi.";
        using var g = new QRCodeGenerator(); using var d = g.CreateQrCode(server.Link(), QRCodeGenerator.ECCLevel.M); var m = d.ModuleMatrix; const int edge = 4; var n = m.Count - 2 * edge; var shape = new GeometryGroup { FillRule = FillRule.Nonzero };   // the library adds an empty edge of 4; the white card is that edge here
        for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (m[y + edge][x + edge]) shape.Children.Add(new RectangleGeometry(new Rect(x, y, 1.02, 1.02)));
        var code = server.Phones.Typed; typed.Text = $"From the Mac’s deck, type:\n{Home.Names().LastOrDefault()}\n{code[..4]}-{code[4..]}";
        shape.Freeze(); card.Child = new Viewbox { Child = new System.Windows.Shapes.Path { Data = shape, Fill = Brushes.Black, Width = n, Height = n } };
    }
    public void Paired(string? name)
    {
        if (name is null || server.Phones.Open) return;   // a phone was removed, not added
        renew.Stop(); title.Text = $"{name} is connected"; text.Text = "On the phone, open the browser’s share or menu button and choose Add to Home Screen. The deck then fills the screen."; note.Text = ""; typed.Text = ""; card.Background = Card;
        card.Child = new Viewbox { Margin = new(46), Child = new System.Windows.Shapes.Path { Data = Geometry.Parse("M4,13 L10,19 L21,6"), Stroke = Good, StrokeThickness = 2.4, StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round, StrokeLineJoin = PenLineJoin.Round, Width = 25, Height = 25 } };
    }
}

internal sealed class CalendarWindow : Dialog
{
    public CalendarWindow(CalendarSource source) : base("Redeck", 640, 420)
    {
        var box = new TextBox { Text = source.Address, FontSize = 16, Height = 48, VerticalContentAlignment = VerticalAlignment.Center, Padding = new(14, 0, 14, 0), Background = Card, Foreground = Brushes.White, CaretBrush = Brushes.White, BorderThickness = new(0), Margin = new(0, 22, 0, 0) };
        var result = Say("", 15, Warm); result.Margin = new(0, 12, 0, 0); result.MinHeight = 24; Button save = null!;
        save = Pill("Save", async () => { save.IsEnabled = false; var bad = await source.Use(box.Text); save.IsEnabled = true; result.Foreground = bad is null ? Good : Warm; result.Text = bad ?? (box.Text.Trim() == "" ? "Removed." : "The calendar works."); });
        var text = Say("Paste the private address of your calendar. In Google Calendar it is in the calendar’s settings, under “Secret address in iCal format”. In Outlook on the web: Settings, Shared calendars, Publish. With classic Outlook open, nothing is needed here.", 16, Soft); text.Margin = new(0, 8, 0, 0);
        Content = new StackPanel { Margin = new(44, 0, 44, 0), VerticalAlignment = VerticalAlignment.Center, Children = { Say("Calendar", 32, bold: true), text, box, result, save } };
    }
}

/// <summary>Connects Discord once. Discord opens its local interface only to an application's own people, so the user makes one; it stays private.</summary>
internal sealed class DiscordWindow : Dialog
{
    public DiscordWindow(Discord discord) : base("Redeck", 720, 640)
    {
        static TextBox Field(string text) => new() { Text = text, FontSize = 16, Height = 44, VerticalContentAlignment = VerticalAlignment.Center, Padding = new(14, 0, 14, 0), Background = Card, Foreground = Brushes.White, CaretBrush = Brushes.White, BorderThickness = new(0), Margin = new(0, 5, 0, 12) };
        var id = Field(discord.App); var key = new PasswordBox { FontSize = 16, Height = 44, VerticalContentAlignment = VerticalAlignment.Center, Padding = new(14, 0, 14, 0), Background = Card, Foreground = Brushes.White, CaretBrush = Brushes.White, BorderThickness = new(0), Margin = new(0, 5, 0, 0) };
        var result = Say(discord.Ready ? "Discord is connected." : "", 15, discord.Ready ? Good : Warm); result.Margin = new(0, 12, 0, 10); result.MinHeight = 24; Button save = null!;
        save = Pill("Connect", async () =>
        {
            save.IsEnabled = false; result.Foreground = Soft; result.Text = "Look at Discord and choose Authorize…"; var bad = await discord.Use(id.Text, key.Password); save.IsEnabled = true;
            result.Foreground = bad is null ? Good : Warm; result.Text = bad ?? "Discord is connected. Join a voice channel and look at your phone."; if (bad is null) key.Clear();
        });
        var page = Pill("Open Discord’s page", () => Shell.Open("https://discord.com/developers/applications")); page.Background = Card; page.Foreground = Brushes.White; page.MinWidth = 210; page.Margin = new(12, 0, 0, 0);
        var steps = Say($"1.  Open Discord’s page and choose New Application. Any name works, for example My Redeck.\n2.  Open OAuth2 there. Under Redirects add  {Discord.Redirect}  and save.\n3.  Copy the Client ID and the Client Secret from that page to here.", 16, Soft); steps.Margin = new(0, 10, 0, 20); steps.LineHeight = 25;
        Content = new StackPanel { Margin = new(44, 0, 44, 0), VerticalAlignment = VerticalAlignment.Center, Children = { Say("Discord calls", 32, bold: true), steps, Say("Client ID", 14, Soft), id, Say("Client Secret. It stays on this computer, encrypted.", 14, Soft), key, result, new StackPanel { Orientation = Orientation.Horizontal, Children = { save, page } } } };
    }
}
