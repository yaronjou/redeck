import AppKit
import ApplicationServices

/// macOS's own Sound menu in the menu bar, for what it has no interface for: AirPods' listening mode, conversation awareness and
/// spatial audio, and outputs that are not connected yet (AirPods in their case, AirPlay speakers). It opens the menu, reads or presses, and closes
/// it again, so the menu shows on the Mac for a moment. Outputs that are already connected are switched through CoreAudio instead.
enum SoundMenu {
    private static let queue = DispatchQueue(label: "soundmenu")
    private struct Entry { let device: String, section: String, name: String, on: Bool, enabled: Bool, element: AXUIElement }

    /// {ok, devices: [{name, on, detail, sections: [{name, options: [{name, on}]}]}]}
    static func read(_ done: @escaping ([String: Any]) -> Void) { queue.async { done(run(nil)) } }

    /// Presses a device (`section` and `option` empty) or one of its options, and answers with the state after it.
    static func press(device: String, section: String, option: String, _ done: @escaping ([String: Any]) -> Void) { queue.async { done(run((device, section, option))) } }

    private static func run(_ press: (device: String, section: String, option: String)?) -> [String: Any] {
        guard AXIsProcessTrusted(), let app = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.controlcenter").first else { return ["ok": false, "error": "no-access"] }
        let root = AXUIElementCreateApplication(app.processIdentifier)
        AXUIElementSetMessagingTimeout(root, 1.5)
        guard let bar = get(root, "AXExtrasMenuBar"), let item = kids(bar as! AXUIElement).first(where: { get($0, "AXIdentifier") as? String == "com.apple.menuextra.sound" }) else { return ["ok": false, "error": "no-menu"] }
        func open() -> Bool { !(get(root, kAXWindowsAttribute) as? [AXUIElement] ?? []).isEmpty }
        guard !open() else { return ["ok": false, "error": "busy"] }   // the user has Control Center open
        AXUIElementPerformAction(item, kAXPressAction as CFString)
        defer { for _ in 0..<3 where open() { AXUIElementPerformAction(item, kAXPressAction as CFString); usleep(250_000) } }
        var first = settled(root, 1.6)
        if first == nil { if !open() { AXUIElementPerformAction(item, kAXPressAction as CFString) }; first = settled(root, 3) }   // the first time after a while it can miss the press
        guard var list = first else { return ["ok": false, "error": "no-menu"] }
        if let p = press {
            guard let e = list.first(where: { $0.device == p.device && $0.section == p.section && (p.option.isEmpty || $0.name == p.option) }), e.enabled else { return ["ok": false, "error": "gone"].merging(answer(list)) { a, _ in a } }
            if !e.on {
                guard AXUIElementPerformAction(e.element, kAXPressAction as CFString) == .success else { return ["ok": false, "error": "failed"] }
                let end = Date().addingTimeInterval(p.section.isEmpty ? 6 : 2.5); var ok = false
                while Date() < end, !ok {
                    usleep(150_000); guard open() else { break }
                    list = entries(root)
                    ok = list.contains { $0.device == p.device && $0.section == p.section && (p.option.isEmpty || $0.name == p.option) && $0.on }
                }
                return answer(list).merging(["ok": ok || list.isEmpty]) { $1 }
            }
        }
        return answer(list)
    }

    private static func settled(_ root: AXUIElement, _ secs: Double) -> [Entry]? {
        let end = Date().addingTimeInterval(secs); var count = -1
        while Date() < end {
            usleep(120_000)
            let l = entries(root)
            if !l.isEmpty, l.count == count { return l }
            count = l.count
        }
        return nil
    }

    /// The menu is one flat list; a heading with a device's id starts one of its sections.
    private static func entries(_ root: AXUIElement) -> [Entry] {
        var out: [Entry] = [], section: [String: String] = [:]
        func visit(_ e: AXUIElement) -> Bool {
            if let id = get(e, "AXIdentifier") as? String, id.hasPrefix("sound-device-") {
                let device = String(id.dropFirst(13)), role = get(e, kAXRoleAttribute) as? String, name = (get(e, kAXDescriptionAttribute) as? String ?? "").trimmingCharacters(in: .whitespaces)
                if role == "AXHeading" { section[device] = name }
                else if role == kAXCheckBoxRole {
                    out.append(Entry(device: device, section: section[device] ?? "", name: name, on: (get(e, kAXValueAttribute) as? NSNumber)?.intValue == 1, enabled: (get(e, kAXEnabledAttribute) as? Bool) ?? false, element: e))
                }
                return false
            }
            return true
        }
        (get(root, kAXWindowsAttribute) as? [AXUIElement] ?? []).forEach { AXTree.walk($0, visit) }
        return out
    }

    private static func answer(_ list: [Entry]) -> [String: Any] {
        var devices: [[String: Any]] = []
        for d in list where d.section.isEmpty {
            var sections: [[String: Any]] = []
            for o in list where o.device == d.device && !o.section.isEmpty && o.enabled {
                let opt: [String: Any] = ["name": o.name, "on": o.on]
                if let i = sections.firstIndex(where: { $0["name"] as? String == o.section }) { sections[i]["options"] = (sections[i]["options"] as! [[String: Any]]) + [opt] }
                else { sections.append(["name": o.section, "options": [opt]]) }
            }
            // "Alex's AirPods Pro, 86%, 61%": the buds, then the case
            let detail = d.name.hasPrefix(d.device.trimmingCharacters(in: .whitespaces) + ", ") ? String(d.name.dropFirst(d.device.trimmingCharacters(in: .whitespaces).count + 2)) : ""
            devices.append(["name": d.device, "on": d.on, "detail": detail, "sections": sections])
        }
        return ["ok": true, "devices": devices]
    }

    private static func get(_ e: AXUIElement, _ a: String) -> CFTypeRef? { var v: CFTypeRef?; return AXUIElementCopyAttributeValue(e, a as CFString, &v) == .success ? v : nil }
    private static func kids(_ e: AXUIElement) -> [AXUIElement] { get(e, kAXChildrenAttribute) as? [AXUIElement] ?? [] }
}
