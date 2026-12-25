import AppKit
import ApplicationServices

/// The one timer of all decks. It lives here, so every deck shows the same time and a reload loses nothing.
///
/// It also runs in the Mac's Clock app, when that is possible: Clock has no interface for other apps, and its wheels can't be
/// turned through Accessibility, but its buttons can be pressed in the background. So a timer starts there from Clock's own
/// "Recent" list (or from the length its wheels already show). Any other length runs here only, with a sound at the end.
/// While Clock is open its timer is also followed: started, paused or cancelled on the Mac shows on the decks too.
final class ClockTimer {
    private enum Phase: String, Codable { case running, paused, done }
    private struct Now: Codable { var phase: Phase, total: Double, end: Double, left: Double, clock: Bool }   // seconds; end in Unix time
    private enum Seen { case idle, running(Double), paused(Double) }

    private static let bundleID = "com.apple.clock"
    private let queue = DispatchQueue(label: "clocktimer")
    private let lock = NSLock()
    private var now: Now? { didSet { lock.lock(); published = now; lock.unlock(); keep() } }   // on the queue
    private var published: Now?
    private var timer: DispatchSourceTimer?, quietUntil = Date.distantPast, beat = 0

    /// For the decks; nil when there is no timer.
    var snapshot: [String: Any]? {
        lock.lock(); let n = published; lock.unlock()
        guard let n else { return nil }
        let left = n.phase == .running ? max(0, n.end - Date().timeIntervalSince1970) : n.left
        return ["state": n.phase.rawValue, "total": n.total, "left": left, "end": n.end * 1000, "clock": n.clock]
    }

    /// Saved, so restarting Redeck doesn't lose a running timer.
    private func keep() { UserDefaults.standard.set(now.flatMap { try? JSONEncoder().encode($0) }, forKey: "timer") }

    func start() {
        queue.sync {
            guard let d = UserDefaults.standard.data(forKey: "timer"), let n = try? JSONDecoder().decode(Now.self, from: d) else { return }
            if n.phase == .paused || n.phase == .running && n.end > Date().timeIntervalSince1970 { now = n }
        }
        let t = DispatchSource.makeTimerSource(queue: queue)
        t.schedule(deadline: .now() + 1, repeating: 1)
        t.setEventHandler { [weak self] in self?.tick() }
        t.resume(); timer = t
    }

    /// start (with minutes), pause, resume or stop. Stop also puts away a timer that ran out.
    func act(_ what: String, minutes: Int?) -> [String: Any] {
        queue.sync {
            tick()
            switch what {
            case "start":
                guard let m = minutes, (1...600).contains(m) else { return answer("bad-length") }
                if let n = now, n.phase != .done { return answer("busy") }
                let total = Double(m * 60)
                now = Now(phase: .running, total: total, end: Date().timeIntervalSince1970 + total, left: total, clock: false)
                if let pressed = startInClock(m * 60) { now?.clock = true; now?.end = pressed + total }
            case "pause", "resume":
                guard var n = now, n.phase == (what == "pause" ? .running : .paused) else { return answer("not-now") }
                if n.clock, !press("PauseResumeButton", until: { if case .running = $0 { return what == "resume" }; if case .paused = $0 { return what == "pause" }; return false }) { return answer("clock") }
                let t = Date().timeIntervalSince1970
                if what == "pause" { n.left = max(0, n.end - t); n.phase = .paused } else { n.end = t + n.left; n.phase = .running }
                now = n
                if what == "resume", n.clock { queue.async { self.align() } }
            case "stop":
                if let n = now, n.clock, n.phase != .done, !press("CancelButton", until: { if case .idle = $0 { return true }; return false }) { return answer("clock") }
                now = nil
            default: return answer("unknown")
            }
            quietUntil = Date().addingTimeInterval(1.5)
            return answer(nil)
        }
    }

    private func answer(_ error: String?) -> [String: Any] {
        var r: [String: Any] = ["ok": error == nil, "timer": snapshot ?? NSNull()]
        if let error { r["error"] = error }
        return r
    }

    // MARK: On the queue

    private func tick() {
        beat += 1
        let t = Date().timeIntervalSince1970
        if var n = now, n.phase == .running, n.end <= t {
            n.phase = .done; n.left = 0; now = n
            if !n.clock { ring(3) }   // Clock rings by itself
        }
        if let n = now, n.phase == .done, t - n.end > 600 { now = nil }
        guard beat % 2 == 0, Date() > quietUntil, let seen = look() else { return }
        switch seen {
        case .running(let left):
            if let n = now, n.phase == .done, left < 2 || t - n.end < 3 { return }   // still the one that just ran out
            if now == nil || now!.phase == .done { now = Now(phase: .running, total: (left / 60).rounded(.up) * 60, end: t + left, left: left, clock: true); align() }
            else if var n = now, n.clock, n.phase == .paused || abs(n.end - t - left) > 1.6 { n.phase = .running; n.end = t + left; now = n; align() }
        case .paused(let left):
            if now == nil { now = Now(phase: .paused, total: (left / 60).rounded(.up) * 60, end: 0, left: left, clock: true) }
            else if var n = now, n.clock, n.phase != .done { n.phase = .paused; n.left = left; now = n }
        case .idle:
            if let n = now, n.clock, n.phase == .paused || n.phase == .running && n.end - t > 2.5 { now = nil }   // cancelled on the Mac
        }
    }

    /// Clock shows the nearest whole second, so the exact time left is known only when its text changes: half a second above the new one.
    private func align() {
        guard let w = window, var n = now, n.clock, n.phase == .running,
              let text = Self.first(w, { Self.get($0, kAXRoleAttribute) as? String == kAXStaticTextRole && Self.seconds(Self.name($0)) != nil }) else { return }
        let was = Self.seconds(Self.name(text)), limit = Date().addingTimeInterval(1.3)
        while Date() < limit {
            usleep(15_000)
            guard let s = Self.seconds(Self.name(text)) else { return }
            if s != was { n.end = Date().timeIntervalSince1970 + s + 0.5; now = n; return }
        }
    }

    private func ring(_ times: Int) {
        guard times > 0 else { return }
        DispatchQueue.main.async { NSSound(named: "Glass")?.play() }
        queue.asyncAfter(deadline: .now() + 1.2) { [weak self] in self?.ring(times - 1) }
    }

    // MARK: The Clock app

    private var app: NSRunningApplication? { NSRunningApplication.runningApplications(withBundleIdentifier: Self.bundleID).first }
    private var window: AXUIElement? {
        guard AXIsProcessTrusted(), let app else { return nil }
        let root = AXUIElementCreateApplication(app.processIdentifier)
        AXUIElementSetMessagingTimeout(root, 1)
        return (Self.get(root, kAXWindowsAttribute) as? [AXUIElement])?.first
    }

    /// The timer Clock shows, or nil when that can't be told: closed, on another tab, or with more than one timer.
    private func look() -> Seen? {
        guard let w = window else { return nil }
        let buttons = Self.all(w) { Self.id($0) == "PauseResumeButton" }
        guard buttons.count == 1 else { return nil }
        if Self.first(w, { Self.id($0) == "TimePicker" }) != nil { return .idle }
        guard let left = Self.all(w, { Self.get($0, kAXRoleAttribute) as? String == kAXStaticTextRole }).compactMap({ Self.seconds(Self.name($0)) }).first else { return nil }
        return Self.name(buttons[0]) == "Resume" ? .paused(left) : .running(left)
    }

    private func press(_ id: String, until good: (Seen) -> Bool) -> Bool {
        guard let w = ready(), let b = Self.first(w, { Self.id($0) == id }), AXUIElementPerformAction(b, kAXPressAction as CFString) == .success else { return false }
        return wait(good) != nil
    }

    private func wait(_ good: (Seen) -> Bool) -> Seen? {
        let end = Date().addingTimeInterval(3)
        while Date() < end { usleep(150_000); if let s = look(), good(s) { return s } }
        return nil
    }

    /// Clock's window on its Timers tab, opened behind the other windows when needed.
    private func ready() -> AXUIElement? {
        guard AXIsProcessTrusted() else { return nil }
        if window == nil, let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: Self.bundleID) {
            let c = NSWorkspace.OpenConfiguration(); c.activates = false; c.addsToRecentItems = false
            NSWorkspace.shared.openApplication(at: url, configuration: c)
        }
        let end = Date().addingTimeInterval(5)
        while Date() < end {
            if let w = window {
                if Self.first(w, { Self.id($0) == "PauseResumeButton" }) != nil { return w }
                // The four tabs are World Clock, Alarms, Stopwatch, Timers, in this order.
                let tabs = Self.all(w) { Self.get($0, kAXRoleAttribute) as? String == kAXRadioButtonRole }
                if tabs.count == 4 { AXUIElementPerformAction(tabs[3], kAXPressAction as CFString) }
            }
            usleep(250_000)
        }
        return nil
    }

    /// Starts this length in Clock and answers with the moment it was pressed, or nil when Clock can't start it.
    private func startInClock(_ secs: Int) -> Double? {
        // Just opened, Clock shows its window before the lengths and a timer that is already running.
        var button: AXUIElement?
        let cold = app == nil, end = Date().addingTimeInterval(cold ? 8 : 2)
        if cold { guard ready() != nil else { return nil }; usleep(1_200_000) }
        repeat {
            guard let w = ready() else { return nil }
            if let s = look() { guard case .idle = s else { return nil }; button = startButton(w, Double(secs)) }
            if button == nil { usleep(250_000) }
        } while button == nil && Date() < end
        let pressed = Date().timeIntervalSince1970
        guard let button, AXUIElementPerformAction(button, kAXPressAction as CFString) == .success,
              wait({ if case .running = $0 { return true }; return false }) != nil else { return nil }
        return pressed
    }

    private func startButton(_ w: AXUIElement, _ secs: Double) -> AXUIElement? {
        if let p = Self.first(w, { Self.id($0) == "TimePicker" }), Self.seconds(Self.get(p, kAXValueAttribute) as? String ?? "") == secs {
            return Self.first(w) { Self.id($0) == "PauseResumeButton" }
        }
        guard let row = Self.first(w, { e in Self.id(e).hasPrefix("recent-timer") && Self.first(e, { Self.seconds(Self.name($0)) == secs }) != nil }) else { return nil }
        let play = Self.all(row) { Self.get($0, kAXRoleAttribute) as? String == kAXButtonRole }.last   // the first one deletes the row
        return play.map(Self.name) == "play" ? play : nil
    }

    private static func get(_ e: AXUIElement, _ a: String) -> CFTypeRef? { var v: CFTypeRef?; return AXUIElementCopyAttributeValue(e, a as CFString, &v) == .success ? v : nil }
    private static func id(_ e: AXUIElement) -> String { get(e, "AXIdentifier") as? String ?? "" }
    private static func name(_ e: AXUIElement) -> String { get(e, kAXDescriptionAttribute) as? String ?? "" }
    private static func all(_ e: AXUIElement, _ ok: (AXUIElement) -> Bool) -> [AXUIElement] { (ok(e) ? [e] : []) + (get(e, kAXChildrenAttribute) as? [AXUIElement] ?? []).flatMap { all($0, ok) } }
    private static func first(_ e: AXUIElement, _ ok: (AXUIElement) -> Bool) -> AXUIElement? {
        if ok(e) { return e }
        for c in get(e, kAXChildrenAttribute) as? [AXUIElement] ?? [] { if let r = first(c, ok) { return r } }
        return nil
    }
    /// "29:58" or "1:00:00" in seconds.
    private static func seconds(_ s: String) -> Double? {
        let p = s.split(separator: ":", omittingEmptySubsequences: false).map { Int($0) }
        guard (2...3).contains(p.count), !p.contains(nil) else { return nil }
        return Double(p.reduce(0) { $0 * 60 + $1! })
    }
}
