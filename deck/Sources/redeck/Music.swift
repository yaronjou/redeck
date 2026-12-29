import AppKit

/// Now playing + transport controls for Spotify and Apple Music, via AppleScript.
/// (The private MediaRemote framework would cover every player, but recent macOS
/// restricts it to Apple-entitled apps; AppleScript works for the two players that matter here.)
/// Any other player (a browser, Podcasts…) is controlled with the Mac's media keys instead.
final class Music {
    private let queue = DispatchQueue(label: "music")   // AppleScript calls run here, one at a time
    private let lock = NSLock()                          // guards current/art for readers on other queues
    private var current: [String: Any] = [:]
    private var artID = ""
    private var art: Data?
    private var timer: DispatchSourceTimer?
    private let commands = DispatchQueue(label: "music.commands")   // a key press never waits behind the regular look
    private var changedAt = Date.distantPast             // guarded by lock: the last word from the player itself
    private(set) var version = 0                         // guarded by lock: changes with everything a deck shows at once
    var onChange: (() -> Void)?

    /// Both players announce every track change, play and pause themselves: no need to wait for the next look.
    private func listen() {
        for (name, app) in [("com.spotify.client.PlaybackStateChanged", "Spotify"), ("com.apple.Music.playerInfo", "Music")] {
            DistributedNotificationCenter.default().addObserver(forName: Notification.Name(name), object: nil, queue: nil) { [weak self] n in
                guard let self, let i = n.userInfo, let state = i["Player State"] as? String, let title = i["Name"] as? String else { return }
                self.lock.lock()
                self.changedAt = Date()
                let playing = state.lowercased() == "playing"
                // A paused player must not cover the one that is playing.
                if !playing, self.current["playing"] as? Bool == true, self.current["app"] as? String != app { self.lock.unlock(); return }
                var c = self.current["app"] as? String == app ? self.current : ["app": app]
                if c["title"] as? String != title { c["hasArt"] = false }
                c["playing"] = playing; c["title"] = title; c["artist"] = i["Artist"] as? String ?? ""; c["album"] = i["Album"] as? String ?? ""
                if let id = i["Track ID"] as? String { c["id"] = id }
                if let p = (i["Playback Position"] as? NSNumber)?.doubleValue { c["position"] = p } else if c["hasArt"] as? Bool == false { c["position"] = 0.0 }
                if let d = ((i["Duration"] ?? i["Total Time"]) as? NSNumber)?.doubleValue { c["duration"] = d / 1000 }
                self.current = c; self.version += 1
                self.lock.unlock()
                self.onChange?()
                self.queue.async { self.refresh() }   // the artwork and the rest
            }
        }
    }

    func versioned() -> (version: Int, music: [String: Any]) { lock.lock(); defer { lock.unlock() }; return (version, current) }

    func start() {
        listen()
        let t = DispatchSource.makeTimerSource(queue: queue)
        t.schedule(deadline: .now(), repeating: 2)
        t.setEventHandler { [weak self] in self?.refresh() }
        t.resume()
        timer = t
    }

    func snapshot() -> [String: Any] { lock.lock(); defer { lock.unlock() }; return current }
    func artwork() -> Data? { lock.lock(); defer { lock.unlock() }; return art }
    private func set(_ update: () -> Void) { lock.lock(); update(); lock.unlock() }

    /// One script per player, run only while that player is open: a script that names Spotify
    /// doesn't even compile on a Mac without Spotify installed, which used to hide Apple Music too.
    private static let players: [(bundle: String, script: String)] = [
        ("com.spotify.client", """
        tell application "Spotify"
          set t to current track
          return "Spotify" & tab & (player state as text) & tab & (name of t) & tab & (artist of t) & tab & (album of t) & tab & ((duration of t) / 1000) & tab & player position & tab & (artwork url of t) & tab & (id of t) & tab & sound volume
        end tell
        """),
        ("com.apple.Music", """
        tell application "Music"
          set t to current track
          return "Music" & tab & (player state as text) & tab & (name of t) & tab & (artist of t) & tab & (album of t) & tab & (duration of t) & tab & player position & tab & "" & tab & (persistent ID of t) & tab & sound volume
        end tell
        """),
    ]

    /// Prefers whichever app is actually playing; if neither is, shows the paused one.
    private func refresh() {
        let began = Date()
        let found = Music.players
            .filter { !NSRunningApplication.runningApplications(withBundleIdentifier: $0.bundle).isEmpty }
            .compactMap { Music.osascript($0.script)?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .map { $0.components(separatedBy: "\t") }
            .filter { $0.count >= 9 }
        lock.lock(); let late = changedAt > began, had = !current.isEmpty; lock.unlock()
        if late { return queue.async { self.refresh() } }   // the player changed while it was being asked: ask again
        guard let f = found.first(where: { $0[1] == "playing" }) ?? found.first else { if had { set { current = [:]; version += 1 }; onChange?() }; return }
        let num = { (s: String) in Double(s.replacingOccurrences(of: ",", with: ".")) ?? 0 }
        let id = f[8]
        var info: [String: Any] = ["app": f[0], "playing": f[1] == "playing", "title": f[2], "artist": f[3], "album": f[4],
                                   "duration": num(f[5]), "position": num(f[6]), "id": id]
        if f.count > 9 { info["volume"] = num(f[9]) / 100 }
        let newTrack = id != artID
        if newTrack { artID = id; set { art = nil } }
        var changed = false
        set {
            info["hasArt"] = art != nil
            changed = ["id", "title", "playing", "hasArt", "app"].contains { "\(current[$0] ?? "")" != "\(info[$0] ?? "")" }
            current = info; if changed { version += 1 }
        }
        if changed { onChange?() }
        if newTrack { fetchArtwork(app: f[0], url: f[7], id: id) }
    }

    private func fetchArtwork(app: String, url: String, id: String) {
        if app == "Spotify", let u = URL(string: url) {
            URLSession.shared.dataTask(with: u) { [weak self] data, _, _ in
                guard let self, let data else { return }
                self.queue.async { if self.artID == id { self.set { self.art = data; self.current["hasArt"] = true; self.version += 1 }; self.onChange?() } }
            }.resume()
        } else if app == "Music" {
            // Apple Music only hands out artwork as raw data; write it to a file and read it back.
            let file = NSTemporaryDirectory() + "redeck-art"
            let script = """
            tell application "Music" to set d to raw data of artwork 1 of current track
            set f to open for access (POSIX file "\(file)") with write permission
            set eof f to 0
            write d to f
            close access f
            """
            if Music.osascript(script) != nil, let data = FileManager.default.contents(atPath: file), !data.isEmpty {
                set { art = data; current["hasArt"] = true; version += 1 }
                onChange?()
            }
        }
    }

    /// cmd: playpause | next | previous | volumeup | volumedown. Playback goes to the app shown on the deck,
    /// or, when neither Spotify nor Music is playing anything, to whatever player the media keys reach.
    func control(_ cmd: String) {
        commands.async {
            if cmd == "volumeup" || cmd == "volumedown" {
                let step = cmd == "volumeup" ? "+ 6" : "- 6"
                _ = Music.osascript("set volume output volume ((output volume of (get volume settings)) \(step))")
                return
            }
            let verb = ["playpause": "playpause", "next": "next track", "previous": "previous track"][cmd]
            guard let verb else { return }
            guard let app = self.snapshot()["app"] as? String else {
                DispatchQueue.main.async { MediaKey.press(cmd) }
                return
            }
            if !Music.send(cmd, to: app) { _ = Music.osascript("tell application \"\(app)\" to \(verb)") }
        }
    }

    /// The same Apple event the script would send, without starting a process for it (that takes a quarter of a second or more).
    private static func send(_ cmd: String, to app: String) -> Bool {
        let code: (String) -> FourCharCode = { $0.utf8.reduce(0) { $0 << 8 | FourCharCode($1) } }
        guard let id = ["playpause": "PlPs", "next": "Next", "previous": "Prev"][cmd], ["Spotify", "Music"].contains(app) else { return false }
        // The running copy itself: sent to the bundle ID, Spotify acts on nothing and the reply never comes, so each press took 3 seconds.
        guard let running = NSRunningApplication.runningApplications(withBundleIdentifier: app == "Spotify" ? "com.spotify.client" : "com.apple.Music").first else { return false }
        let target = NSAppleEventDescriptor(processIdentifier: running.processIdentifier)
        let e = NSAppleEventDescriptor(eventClass: code(app == "Spotify" ? "spfy" : "hook"), eventID: code(id), targetDescriptor: target,
                                       returnID: AEReturnID(kAutoGenerateReturnID), transactionID: AETransactionID(kAnyTransactionID))
        return (try? e.sendEvent(options: [.waitForReply, .neverInteract], timeout: 1)) != nil
    }

    private var pendingVolume: Double?   // guarded by lock

    /// Sets the player's own volume (0–1). Dragging sends many values: only the newest waiting one is applied.
    func setVolume(_ value: Double) {
        let v = max(0, min(1, value))
        lock.lock()
        let idle = pendingVolume == nil
        pendingVolume = v
        if !current.isEmpty { current["volume"] = v }
        lock.unlock()
        guard idle else { return }
        queue.async {
            self.lock.lock()
            let newest = self.pendingVolume; self.pendingVolume = nil
            let app = self.current["app"] as? String
            self.lock.unlock()
            guard let newest, let app else { return }
            _ = Music.osascript("tell application \"\(app)\" to set sound volume to \(Int((newest * 100).rounded()))")
        }
    }

    func openPlayer() {
        let app = (snapshot()["app"] as? String) ?? "Music"
        _ = Music.osascript("tell application \"\(app)\" to activate")
    }

    static func osascript(_ source: String) -> String? {
        // Time out: the first call can sit behind macOS's "allow to control Spotify?" prompt.
        guard let data = Stats.run("/usr/bin/osascript", ["-e", source], timeout: 5) else { return nil }
        return String(data: data, encoding: .utf8)
    }
}

/// The Mac's play/pause, next and previous keys, which macOS sends to whichever app is playing.
/// Posting them needs the Accessibility permission Redeck already asks for.
enum MediaKey {
    static func press(_ cmd: String) {
        let codes: [String: Int] = ["playpause": 16, "next": 17, "previous": 18]   // NX_KEYTYPE_PLAY, _NEXT, _PREVIOUS
        guard let code = codes[cmd] else { return }
        for down in [true, false] {
            let state = down ? 0xa : 0xb
            let event = NSEvent.otherEvent(with: .systemDefined, location: .zero,
                                           modifierFlags: NSEvent.ModifierFlags(rawValue: UInt(state << 8)),
                                           timestamp: 0, windowNumber: 0, context: nil,
                                           subtype: 8, data1: (code << 16) | (state << 8), data2: -1)
            event?.cgEvent?.post(tap: .cghidEventTap)
        }
    }
}
