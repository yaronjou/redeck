import AppKit
import ApplicationServices

/// Answers a session's question by pressing the answer's own button in the Claude app, found through Accessibility. There is no other
/// way in: the app takes no messages from outside. It presses only when the app shows this very session with this very question,
/// and every answer the deck showed is there; otherwise it presses nothing and the user answers on the Mac.
enum ClaudeApp {
    private static let queue = DispatchQueue(label: "claudeapp")

    /// "sent" when the button was pressed; otherwise why not: "no-access", "not-open" or "not-found".
    /// `dry` looks for the button but doesn't press it.
    static func answer(session: String, url: URL, ask: String, labels: [String], pick: Int, dry: Bool = false, _ done: @escaping (String) -> Void) {
        queue.async {
            guard AXIsProcessTrusted(), labels.indices.contains(pick) else { return done("no-access") }
            // The Claude app comes forward by itself when it opens a link, so what was in front is put back afterwards.
            let front = DispatchQueue.main.sync { NSWorkspace.shared.frontmostApplication }
            defer { restore(front) }
            let opened = DispatchSemaphore(value: 0); var ok = false
            let c = NSWorkspace.OpenConfiguration(); c.activates = false
            NSWorkspace.shared.open(url, configuration: c) { _, e in ok = e == nil; opened.signal() }
            guard opened.wait(timeout: .now() + 10) == .success, ok,
                  let app = NSRunningApplication.runningApplications(withBundleIdentifier: "com.anthropic.claudefordesktop").first else { return done("not-open") }
            let root = AXUIElementCreateApplication(app.processIdentifier)
            AXUIElementSetMessagingTimeout(root, 2)
            let was = get(root, "AXManualAccessibility") as? Bool ?? false
            AXUIElementSetAttributeValue(root, "AXManualAccessibility" as CFString, kCFBooleanTrue)   // its page is described only on request
            defer { if !was { AXUIElementSetAttributeValue(root, "AXManualAccessibility" as CFString, kCFBooleanFalse) } }
            let end = Date().addingTimeInterval(8)
            while Date() < end {
                usleep(250_000)
                guard let b = button(root, session, ask, labels, pick) else { continue }
                usleep(200_000)   // the same button must still be there once the page has settled
                guard let again = button(root, session, ask, labels, pick), CFEqual(b, again), (get(b, kAXEnabledAttribute) as? Bool) == true, canPress(b) else { continue }
                if dry { return done("sent") }
                return done(AXUIElementPerformAction(b, kAXPressAction as CFString) == .success ? "sent" : "not-found")
            }
            done("not-found")
        }
    }

    private static func restore(_ app: NSRunningApplication?) {
        guard let app, let url = app.bundleURL, app.bundleIdentifier != "com.anthropic.claudefordesktop", !app.isTerminated else { return }
        let c = NSWorkspace.OpenConfiguration(); c.activates = true; c.addsToRecentItems = false
        NSWorkspace.shared.openApplication(at: url, configuration: c)
    }

    private static func button(_ root: AXUIElement, _ session: String, _ ask: String, _ labels: [String], _ pick: Int) -> AXUIElement? {
        var found: [AXUIElement] = []
        for w in get(root, kAXWindowsAttribute) as? [AXUIElement] ?? [] {
            let groups = all(w) { get($0, kAXDescriptionAttribute) as? String == "Suggested next actions" }
            guard !groups.isEmpty else { continue }
            let title = plain(get(w, kAXTitleAttribute) as? String ?? "")
            guard !session.isEmpty && title.hasPrefix(plain(session)) || !all(w, { get($0, kAXRoleAttribute) as? String == kAXStaticTextRole && plain(get($0, kAXValueAttribute) as? String ?? "") == plain(ask) }).isEmpty else { continue }
            for g in groups {
                let buttons = all(g) { get($0, kAXRoleAttribute) as? String == kAXButtonRole }.map { ($0, plain(name($0))) }
                // A button's name is the answer, followed by its explanation when it has one.
                let match = labels.map { l -> [AXUIElement] in
                    let exact = buttons.filter { $0.1 == plain(l) }
                    return (exact.isEmpty ? buttons.filter { $0.1.hasPrefix(plain(l) + " ") } : exact).map { $0.0 }
                }
                if match.allSatisfy({ $0.count == 1 }) { found.append(match[pick][0]) }
            }
        }
        return found.count == 1 ? found[0] : nil
    }

    /// The button is listed before the page listens to it. Until then a press reports success and does nothing.
    private static func canPress(_ e: AXUIElement) -> Bool {
        var n: CFArray?
        return AXUIElementCopyActionNames(e, &n) == .success && (n as? [String] ?? []).contains(kAXPressAction)
    }
    private static func plain(_ s: String) -> String { s.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ") }
    private static func get(_ e: AXUIElement, _ a: String) -> CFTypeRef? { var v: CFTypeRef?; return AXUIElementCopyAttributeValue(e, a as CFString, &v) == .success ? v : nil }
    private static func name(_ e: AXUIElement) -> String {
        for a in [kAXTitleAttribute, kAXDescriptionAttribute] { if let t = get(e, a) as? String, !t.isEmpty { return t } }
        return all(e) { get($0, kAXRoleAttribute) as? String == kAXStaticTextRole }.compactMap { get($0, kAXValueAttribute) as? String }.joined(separator: " ")
    }
    private static func all(_ e: AXUIElement, _ ok: (AXUIElement) -> Bool) -> [AXUIElement] { (ok(e) ? [e] : []) + (get(e, kAXChildrenAttribute) as? [AXUIElement] ?? []).flatMap { all($0, ok) } }
}
