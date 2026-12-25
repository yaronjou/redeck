import Foundation

/// The "join" link of a calendar event. Invitations come from other people, so only the meeting services' own addresses count,
/// and the link stays on the Mac: a deck asks to join an event, never to open an address.
struct MeetingLink: Equatable {
    let service: String, url: URL

    static func find(in texts: [String?]) -> MeetingLink? {
        for text in texts.compactMap({ $0 }) {
            guard let d = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return nil }
            for m in d.matches(in: text, range: NSRange(text.startIndex..., in: text)) { if let u = m.url, let l = MeetingLink(u) { return l } }
        }
        return nil
    }

    init?(_ found: URL) {
        var url = found
        // Outlook wraps links in its own checker: look at the address inside.
        if let h = url.host?.lowercased(), h.hasSuffix(".safelinks.protection.outlook.com"),
           let inner = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "url" })?.value.flatMap(URL.init(string:)) { url = inner }
        guard url.scheme?.lowercased() == "https", url.user == nil, url.port == nil, let host = url.host?.lowercased(),
              let c = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        func under(_ domain: String) -> Bool { host == domain || host.hasSuffix("." + domain) }
        let path = c.path
        if ["teams.microsoft.com", "teams.live.com", "teams.cloud.microsoft"].contains(host), path.hasPrefix("/l/meetup-join/") || path.hasPrefix("/meet/") {
            var t = c; t.scheme = "msteams"   // straight to the app, without a browser page in between
            guard let u = t.url else { return nil }
            service = "Teams"; self.url = u
        } else if under("zoom.us"), let id = path.range(of: "^/(j|w)/[0-9]{9,12}", options: .regularExpression).map({ path[$0].split(separator: "/").last! }) {
            var z = URLComponents(); z.scheme = "zoommtg"; z.host = host; z.path = "/join"
            z.queryItems = [URLQueryItem(name: "action", value: "join"), URLQueryItem(name: "confno", value: String(id))] + (c.queryItems ?? []).filter { $0.name == "pwd" || $0.name == "tk" }
            guard let u = z.url else { return nil }
            service = "Zoom"; self.url = u
        } else if host == "meet.google.com", path.range(of: "^/[a-z]{3}-[a-z]{4}-[a-z]{3}$", options: .regularExpression) != nil {
            service = "Meet"; self.url = url
        } else if under("webex.com"), path.contains("/meet/") || path.contains("/j.php") || path.contains("/wbxmjs/") {
            service = "Webex"; self.url = url
        } else { return nil }
    }
}
