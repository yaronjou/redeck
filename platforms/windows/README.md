# Redeck for Windows

One program, `Redeck.exe`, about 85 MB. No installation and no administrator rights. It sits next to the clock, shows a code for the phone, serves the page and controls the computer.

**State: it compiles and has never run on Windows.** The server, pairing, certificates, timer, calendar files, meeting links, Claude Code files and the hook were tested on a Mac. Everything in `App/` still has to be tried.

    windows/build.sh          # makes windows/build/Redeck.exe
    windows/build.sh test     # what can be tested without Windows

Needs Node 24+ and the .NET 10 SDK. Works on a Mac, on Linux and in Git Bash on Windows.

| Folder | What |
|---|---|
| `Core/` | Server, pairing, certificates and everything that doesn't need Windows |
| `App/` | The Windows parts, the menu next to the clock, two windows |
| `TestHost/` | The same server with a computer that controls nothing, for the tests |

Settings are in `%LOCALAPPDATA%\Redeck`. The certificate key and the calendar address are encrypted for the Windows account.
Redeck listens on ports 8190 (encrypted) and 8191 (setup page and certificate), for private addresses only. It goes to the internet only for the calendar address, if the user sets one.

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
