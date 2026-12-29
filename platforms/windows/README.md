# Redeck for Windows

One program, `Redeck.exe`, about 85 MB. No installation and no administrator rights. It sits next to the clock, shows a code for the phone, serves the page and controls the computer.

**State: it runs on Windows, in an automatic test on GitHub's machines (Windows Server 2025, build 26100, the same generation as Windows 11 24H2). It has also been paired with a real iPhone from a home PC, where the deck, adding apps, Discord calls and switching a monitor's input were used.**

| Worked on Windows, 2026-12-25 | Not tried |
|---|---|
| Start, the window with the code, pairing, encryption, restart | The firewall question |
| Apps, icons and opening them | Volume, mixer, sound outputs, microphone: the machine has no sound |
| What plays, its cover, play and pause | Teams buttons, answering Claude's questions |
| Dark mode, Keep Awake, screen off and on, two windows side by side, full screen | Brightness |
| Lock: nothing private is shown and actions are refused | Classic Outlook and a calendar address |
| Claude Code sessions and API value, from made-up files | Claude Code's real files on Windows, Open at Login, Screenshot |

The test is `.github/workflows/windows.yml`. It opens `Redeck.exe`, reads the code from a picture of the screen and acts like a phone.

    windows/build.sh          # makes windows/build/Redeck.exe
    windows/build.sh test     # what can be tested without Windows

Needs Node 24+ and the .NET 10 SDK. Works on a Mac, on Linux and in Git Bash on Windows.

| Folder | What |
|---|---|
| `Core/` | Server, pairing, certificates and everything that doesn't need Windows |
| `App/` | The Windows parts, the menu next to the clock, two windows |
| `TestHost/` | The same server with a computer that controls nothing, for the tests |

Settings are in `%LOCALAPPDATA%\Redeck`. The certificate key and the calendar address are encrypted for the Windows account.
Redeck listens on ports 8190 (encrypted) and 8191 (setup page and certificate), for private addresses only. It goes to the internet for updates once they are set up (github.com, nothing about the user is sent), and for the calendar address and Discord's sign-in if the user sets them up.

## Next to a Mac

The Mac's deck on the phone gets a **Windows** button after its pages, and the PC's deck has a **Mac** button there.

1. In Redeck on the PC, choose Add Phone. Point the phone's Camera at the code and follow the steps once, so the phone trusts this PC.
2. In the Mac's deck, hold a key, press **+**, then **Controls**, then **Windows PC**. Type the PC's name, then the 8-character code. Both are in the Add Phone window.

From then on the **Windows** button is there. To take it away, clear the name (**Change name**, when the PC is off).

The phone talks to each computer directly. The Mac has to be on, because its deck holds the button. When the Mac's deck is opened over `http://`, it does not keep the PC's code, so the phone may ask for a new one.
`phone/core` is a copy of the Mac's deck: after changing `deck/Sources/redeck/web`, run `node phone/build.mjs --sync`.

## Updates

**Off until the owner sets them up:** make a public repository for the downloads, write its releases page into `Home` in `App/Updater.cs`, and set the
variable `DOWNLOADS_REPO` and the secret `DOWNLOADS_KEY` of this repository.

Redeck then looks for a newer version a minute after it opens and every six hours, and its menu has **Check for Updates**. It downloads nothing until the
user says so. The file has to match its announced SHA-256 and has to start before it takes the old one's place. Settings, phones and Discord stay.
`release.sh "What is new"` has GitHub put the newest finished build in the public downloads repository, where installed copies look
(`.github/workflows/windows-release.yml`; `release.sh --check` tries the key). Only `Redeck.exe` and
`version.json` go there.

## Edit Pages

Redeck's menu next to the clock, **Edit Pages…**, opens the Mac's page editor for this computer (`phone/build.mjs` makes it from
`deck/Sources/redeck/web/studio.html`). Its code is new with every start and works only from this computer itself.

## Monitor input

The control **Monitor Input** asks every monitor over DDC/CI what it has. A monitor with DDC/CI off, or behind some docks, doesn't answer. Once a
monitor shows another computer it may stop listening to this one: then switch it back from there.

## Discord calls

Redeck's menu next to the clock, **Discord…**, connects it once. Discord opens its local interface only to an application's own people, so the
window explains how to make a private one. After that a call shows Mic, Sound (deafen), Channel and Leave on the phone. Camera and screen
sharing are not in Discord's interface. If Redeck quits, Discord undoes the mute it set.

## First try on Windows

1. Copy `Redeck.exe` to the computer. Windows warns about an unknown publisher: More info, Run anyway.
2. Run `Redeck.exe --check`. It changes nothing, and opens a report without personal details.
3. Open `Redeck.exe`. The window with the code appears. Allow network access when Windows asks.
4. Pair a phone and press every tile once.

Look at these first, because they are the most likely to fail:

- Teams buttons, and answering Claude's questions: they depend on how those programs look now.
- Changing the sound output: Windows has no documented way.
- Display off on laptops with Modern Standby: the computer may go to sleep and stop answering.
- The lock: lock Windows and check that the phone shows only the clock.
- Screenshot, brightness of an external monitor, and arranging windows on two screens.
