# The deck

A fork of [OldPhoneDeck](https://github.com/GLAUCOMA82/OldPhoneDeck). Its own README is in [UPSTREAM-README.md](UPSTREAM-README.md) and explains the Command Center, the page for old phones, the webcam and the USB mode.

## Build and connect

You need macOS 14 or later and the Xcode Command Line Tools (`xcode-select --install`).

1. Run `./make-app.sh`. It builds Redeck.app and signs it with a certificate made on your Mac.
   **Do you already use OldPhoneDeck?** Redeck has its own app, settings folder (`~/.redeck`) and certificate, but both listen on ports 8045 to 8048. Quit one before you open the other.
2. Move Redeck.app to Applications and open it. Keep this folder: the app loads the deck's pages from it.
3. In the menu bar choose **Connect a Device**. Scan the first QR code, install the profile, and trust it in Settings › General › About › Certificate Trust Settings. Then scan the second code and add the page to the Home Screen.

## What this fork adds

| Addition | Needs |
|---|---|
| Glass design for the phone, larger controls, a rest clock | An iPhone with Face ID |
| Questions of Claude Code sessions, answered from the phone | The Claude desktop app, Accessibility |
| Permission requests of Claude Code | The hook below |
| What your Claude work would cost through the API | Claude Code's transcripts on this Mac. The price table is in `Usage.swift` |
| Teams panel, and Join from the calendar | Teams, Accessibility, Calendars |
| Focus timer that also runs in Clock | Automation, and a length that is in Clock's Recents |
| Sound output and AirPods modes | The Sound icon in the menu bar, Accessibility |
| A slider for each app, Keep Awake | The separate mixer app, see [`../mixer`](../mixer) |

Off on purpose: typing and mouse control from the phone (only with `--screen`), weather and the automatic speed test, because they ask servers outside your network.

## Permission requests

Add this to `~/.claude/settings.json`, with the real path:

```json
{
  "hooks": {
    "PermissionRequest": [
      { "hooks": [{ "type": "command", "command": "/path/to/deck/claude-hook/approve.py", "timeout": 120 }] }
    ]
  }
}
```

The hook decides nothing by itself. If no deck is open, the Mac is locked or nobody answers, Claude Code asks on the Mac as usual.

## Known limits

- Buttons in Teams, Claude, Clock and the Sound menu are found by name, in English and partly in Hebrew. Other languages need their names added in `Teams.swift`, `ClaudeApp.swift`, `ClockTimer.swift` and `SoundMenu.swift`.
- The link that opens a Claude session is not a documented interface and can change.
- Apple's SF Symbols are drawn by your Mac while the app runs. No symbol is stored in this repository, because Apple allows them only in interfaces on its own devices.
