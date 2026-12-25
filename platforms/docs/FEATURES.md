# Redeck: what works where

Checked against official documentation on 2026-12-25. The phone side is one web page for every phone, so most features depend on the computer only.

- **As is**: the current Swift app does it.
- **New**: Windows needs its own code; the interface is named.
- **Fragile**: no official interface. It reads or presses another app's window and can stop after that app updates.

## Computer

The Windows column is written in `windows/` and compiles, but none of it has run on Windows yet.

| Feature | Mac | Windows | When it breaks |
|---|---|---|---|
| Layout and pages | As is | As is: the page and a JSON file | |
| Apps and icons | As is | New: Start menu shortcuts and the shell's icons | |
| Music and cover art | As is, Spotify and Music only | New: `GlobalSystemMediaTransportControlsSessionManager`, Windows 10 1809+. Covers every player that reports to Windows. The documentation lists the capability `globalMediaControl`; whether a plain EXE needs it must be tried | Media keys, without title or cover |
| Volume | As is | New: `IAudioEndpointVolume` | |
| Mixer per app | Needs DeckTools, a separate GPL-3.0 program. Without it the mixer is hidden | New: `ISimpleAudioVolume`. Built in, no extra program | |
| Choose sound output | As is: CoreAudio | **Fragile**: Windows documents reading the default output but no way to change it | Opens the Sound settings on the PC |
| AirPods listening mode | **Fragile**: the Sound menu | Not possible: no interface found | Output list only |
| Calendar and Join | As is: EventKit | New: classic Outlook through COM, or a private calendar address (ICS) the user pastes. The new Outlook has no COM | Page says what to set up |
| Teams controls | **Fragile**: Accessibility | **Fragile**: UI Automation, must be tried on Windows. Microsoft retired the local Teams API on 2026-06-30 | Panel hides |
| Claude Code sessions and API value | As is: files in `~/.claude` | New code, same files in `%USERPROFILE%\.claude`; must be checked on Windows | |
| Claude permissions | As is: the hook | Written new: `Redeck.exe --claude-hook`, without Python | Claude asks on the computer |
| Answer Claude's questions | **Fragile**: buttons of the Claude app | **Fragile**: UI Automation, must be tried | Opens the session on the computer |
| Focus timer | As is | New: runs in the program, with a sound | |
| Timer in the system clock | **Fragile**: Clock's window | Not possible for an ordinary app: `FocusSessionManager` start is a Limited Access Feature and no documented Clock address was found | Timer runs without it |
| Brightness | As is | New: WMI for the built-in screen, `SetMonitorBrightness` for external ones that support DDC/CI | Slider hides |
| Dark mode | As is | Works through a registry value. Windows documents reading the mode, not setting it | |
| Keep Awake | As is | New: `SetThreadExecutionState` | |
| Lock state, sleep display | As is | New: `WTSRegisterSessionNotification` | |
| Microphone mute | As is | New: `IAudioEndpointVolume` on the input | |
| Arrange windows | **Fragile**: the Window menu | New: `SetWindowPos` | |
| Screenshot | As is | New: the Snipping Tool address `ms-screenclip:` | |
| Focus / Do Not Disturb | As is, with a Shortcut | Not possible for an ordinary app. Hidden | |
| Notifications | Badges **fragile**; text needs Full Disk Access | `UserNotificationListener`, only for a packaged (MSIX) app with the user's consent. Hidden in a plain EXE | |
| Phone as camera and microphone | Existing, with OBS and BlackHole | Not planned: camera needs Windows 11 (`MFCreateVirtualCamera`), microphone most likely a driver | |

## Phone

| | iPhone | Android |
|---|---|---|
| The deck | Safari, saved to the home screen | Chrome, saved to the home screen |
| Encrypted connection | Once: install a profile and trust it in Settings | Once: install the CA certificate in Settings. Android then shows a network-monitoring notice |
| Full screen | From the home screen | From the home screen, after the certificate |
| Screen stays on | Wake Lock where the browser has it, otherwise Auto-Lock: Never | Wake Lock, needs the certificate |
| Rest clock, touch, sliders | Works | Same code, not tried on a real Android phone |
| Vibration | Not offered by Safari | Works in Chrome |
| Finds the computer after its address changed | Mac: by its `.local` name. Otherwise scan again | Often no `.local` names in Chrome: reserve the computer's address in the router |
