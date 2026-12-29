import AppKit
import ApplicationServices

/// The Microsoft Teams meeting in front of the user: its microphone, camera, raised hand and screen sharing, and a way to press
/// those buttons. Teams has no local interface any more (removed in 2026), so this finds the real buttons in the meeting window
/// through Accessibility, by their web ids, and presses them without moving the mouse or bringing the window forward.
/// It reads only these buttons: no names, chats or meeting titles.
final class Teams {
    private static let bundleID = "com.microsoft.teams2"
    private static let ids = ["mic": "microphone-button", "camera": "video-button", "hand": "raisehands-button", "share": "share-button", "leave": "hangup-button"]
    /// Teams tells the state only in the button's name, in its own language. English and Hebrew are known; otherwise the state is left out.
    private static let words: [String: (on: [String], off: [String])] = [
        "mic": (["mute mic", "mute", "השתק"], ["unmute", "בטל השתק", "ביטול השתק"]),
        "camera": (["turn camera off", "כבה מצלמה", "כיבוי מצלמה", "כבה את המצלמה"], ["turn camera on", "הפעל מצלמה", "הפעל את המצלמה", "הפעלת מצלמה"]),
        "hand": (["lower", "הורד"], ["raise", "הרם"]),
        "share": (["stop sharing", "stop presenting", "הפסק", "הפסקת"], ["share", "שתף", "שיתוף"]),
    ]

    private let queue = DispatchQueue(label: "teams")
    private let lock = NSLock()
    private var published: [String: Any]?                 // nil = no meeting
    private var timer: DispatchSourceTimer?
    private var pid: pid_t = 0, buttons: [String: AXUIElement] = [:], windows = "", nextSearch = Date.distantPast, searches = 0, started = 0.0

    private var doorway: (join: AXUIElement, switches: [AXUIElement])?     // the screen before a meeting; on the queue
    private var readySince: Double?                       // guarded by lock

    var snapshot: [String: Any]? { lock.lock(); defer { lock.unlock() }; return published }
    /// Since when Teams' "Join now" screen has been open, or nil.
    var ready: Double? { lock.lock(); defer { lock.unlock() }; return readySince }

    /// Opens a meeting's link, then goes in. When a "Join now" screen was already open it could belong to another meeting, so that
    /// one is left for the user to press.
    func open(_ link: URL, _ done: @escaping (Bool) -> Void) {
        queue.async { [self] in
            look()
            let busy = doorway != nil || !buttons.isEmpty
            let ok = DispatchQueue.main.sync { NSWorkspace.shared.open(link) }
            done(ok)
            guard ok, !busy else { return }
            let end = Date().addingTimeInterval(40)
            while Date() < end, doorway == nil, buttons.isEmpty { usleep(500_000); nextSearch = .distantPast; look() }
            if doorway != nil { print("Teams: \(enter())") }
        }
    }

    /// Presses "Join now" with the microphone and camera off. If that can't be made sure, it presses nothing.
    func join() -> [String: Any] {
        queue.sync {
            look()
            guard doorway != nil else { return ["ok": false, "error": "no-screen"] }
            let r = enter()
            return r == "joined" ? ["ok": true] : ["ok": false, "error": r]
        }
    }

    private func enter() -> String {
        guard let d = doorway else { return "no-screen" }
        // The page has exactly two switches, camera and microphone. Anything else is a screen this code doesn't know.
        func isOn(_ e: AXUIElement) -> Bool? { (Self.get(e, kAXValueAttribute) as? NSNumber).map { $0.intValue != 0 } }
        guard d.switches.count == 2 else { return "unknown-screen" }
        for s in d.switches where isOn(s) != false {
            guard waitForPress(s), AXUIElementPerformAction(s, kAXPressAction as CFString) == .success else { return "not-muted" }
            let end = Date().addingTimeInterval(2)
            while Date() < end, isOn(s) != false { usleep(80_000) }
        }
        usleep(150_000)
        guard d.switches.allSatisfy({ isOn($0) == false }) else { return "not-muted" }
        guard waitForPress(d.join), AXUIElementPerformAction(d.join, kAXPressAction as CFString) == .success else { return "failed" }
        let end = Date().addingTimeInterval(8)
        while Date() < end, buttons.isEmpty { usleep(400_000); nextSearch = .distantPast; look() }
        return "joined"
    }

    func start() {
        let t = DispatchSource.makeTimerSource(queue: queue)
        t.schedule(deadline: .now() + 2, repeating: 1)
        t.setEventHandler { [weak self] in self?.look() }
        t.resume(); timer = t
    }

    /// Presses one button and answers with the state after it. Sharing can only be stopped from here: starting needs a choice on the Mac.
    func press(_ name: String) -> [String: Any] {
        queue.sync {
            look()
            // Teams swaps its meeting window (large, small, screen sharing) and an old button can still answer: look for this one again.
            if let b = buttons[name], Self.id(b) != Self.ids[name] { searchAgain() }
            guard var button = buttons[name], let was = snapshot else { return ["ok": false, "error": "no-meeting"] }
            if name == "share", was["share"] as? Bool != true { return ["ok": false, "error": "not-sharing"] }
            var r = waitForPress(button) ? AXUIElementPerformAction(button, kAXPressAction as CFString) : .actionUnsupported
            if r != .success {
                print("Teams: \(name) did not take the press (\(r.rawValue)), looking for it again")
                searchAgain()
                // No answer in time can also mean that the press worked and the window is closing.
                guard let b = buttons[name] else { return name == "leave" ? ["ok": true, "teams": NSNull()] : ["ok": false, "error": "no-meeting"] }
                button = b; r = waitForPress(button) ? AXUIElementPerformAction(button, kAXPressAction as CFString) : .actionUnsupported
            }
            guard r == .success else { print("Teams: \(name) failed again (\(r.rawValue))"); return ["ok": false, "error": "failed"] }
            let end = Date().addingTimeInterval(1.5)
            repeat { usleep(60_000); look() } while Date() < end && name != "leave" && snapshot?[name] as? Bool == was[name] as? Bool
            if name == "mic" || name == "camera", let old = was[name] as? Bool, snapshot?[name] as? Bool == old {
                print("Teams: \(name) was pressed and did not change"); return ["ok": false, "error": "failed"]
            }
            return ["ok": true, "teams": snapshot ?? NSNull()]
        }
    }

    // MARK: On the queue

    /// True once the button takes presses. Until then a press reports success and does nothing.
    private func waitForPress(_ e: AXUIElement) -> Bool {
        let end = Date().addingTimeInterval(1.2)
        repeat {
            var a: CFArray?
            if AXUIElementCopyActionNames(e, &a) == .success, (a as? [String] ?? []).contains(kAXPressAction) { return true }
            usleep(40_000)
        } while Date() < end
        return false
    }

    /// Forgets the buttons and finds them now, as the same meeting.
    private func searchAgain() {
        let since = started
        buttons = [:]; windows = ""; searches = 0; nextSearch = .distantPast
        look()
        if !buttons.isEmpty { started = since; publish() }
    }

    private func look() {
        guard AXIsProcessTrusted(), let app = NSRunningApplication.runningApplications(withBundleIdentifier: Self.bundleID).first else { pid = 0; return leave() }
        let root = AXUIElementCreateApplication(app.processIdentifier)
        AXUIElementSetMessagingTimeout(root, 1)
        if pid != app.processIdentifier {
            pid = app.processIdentifier; buttons = [:]; windows = ""
        }
        // Teams builds its page's controls only for assistive tools that ask. Other apps (window managers) switch this off again, and then
        // the buttons are still listed but a press does nothing.
        if Self.get(root, "AXEnhancedUserInterface") as? Bool != true { AXUIElementSetAttributeValue(root, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue) }
        if let mic = buttons["mic"], let out = buttons["leave"], Self.id(mic) == Self.ids["mic"], Self.id(out) == Self.ids["leave"] { return publish() }
        if let d = doorway { if Self.id(d.join) == Self.joinID { return } else { setDoorway(nil); searches = 0; nextSearch = .distantPast } }
        if !buttons.isEmpty { buttons = [:]; nextSearch = .distantPast; searches = 0 }
        // Walking Teams' windows is work for Teams too: only for a while after its windows change, and rarely otherwise.
        let list = Self.get(root, kAXWindowsAttribute) as? [AXUIElement] ?? []
        let now = list.map { "\(CFHash($0))" }.sorted().joined(separator: ",")
        if now != windows { windows = now; searches = 0; nextSearch = .distantPast }
        guard Date() >= nextSearch else { return leave() }
        searches += 1; nextSearch = Date().addingTimeInterval(searches < 12 ? 2 : 30)
        for w in list {
            var found: [String: AXUIElement] = [:], switches: [AXUIElement] = [], left = 4000
            Self.walk(w, 0, &left, &found, &switches)
            if let j = found["join"] { leave(); return setDoorway((j, switches)) }
            if found["mic"] != nil, found["leave"] != nil { buttons = found; started = Date().timeIntervalSince1970 * 1000; return publish() }
        }
        leave()
    }

    private static let joinID = "prejoin-join-button"
    private func setDoorway(_ d: (join: AXUIElement, switches: [AXUIElement])?) {
        doorway = d; lock.lock(); readySince = d == nil ? nil : Date().timeIntervalSince1970 * 1000; lock.unlock()
    }
    private func leave() { buttons = [:]; if doorway != nil { setDoorway(nil) }; lock.lock(); published = nil; lock.unlock() }

    private func publish() {
        if doorway != nil { setDoorway(nil) }
        var s: [String: Any] = ["since": started]
        for (name, w) in Self.words {
            guard let b = buttons[name] else { continue }
            let label = Self.label(b).lowercased()
            // "Unmute" contains "mute": the off words are tried first.
            if w.off.contains(where: label.hasPrefix) { s[name] = false } else if w.on.contains(where: label.hasPrefix) { s[name] = true }
        }
        s["has"] = buttons.keys.sorted()
        lock.lock(); published = s; lock.unlock()
    }

    private static func get(_ e: AXUIElement, _ a: String) -> CFTypeRef? { var v: CFTypeRef?; return AXUIElementCopyAttributeValue(e, a as CFString, &v) == .success ? v : nil }
    private static func id(_ e: AXUIElement) -> String { get(e, "AXDOMIdentifier") as? String ?? "" }
    private static func label(_ e: AXUIElement) -> String {
        if let d = get(e, kAXDescriptionAttribute) as? String, !d.isEmpty { return d }
        return get(e, kAXTitleAttribute) as? String ?? ""
    }
    private static func walk(_ e: AXUIElement, _ depth: Int, _ left: inout Int, _ found: inout [String: AXUIElement], _ switches: inout [AXUIElement]) {
        left -= 1
        guard left > 0, depth < 60, found.count < ids.count else { return }
        let i = id(e)
        if i == joinID { found["join"] = e; return }
        if i.hasPrefix("switch-"), get(e, kAXRoleAttribute) as? String == "AXCheckBox" { switches.append(e); return }
        if !i.isEmpty, let name = ids.first(where: { $0.value == i })?.key { found[name] = e; return }
        for c in get(e, kAXChildrenAttribute) as? [AXUIElement] ?? [] { walk(c, depth + 1, &left, &found, &switches) }
    }
}
