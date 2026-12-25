# Security

The deck can press buttons on your Mac, so please report a hole in private, through the repository's "Report a vulnerability" button, and not in a public issue.

How it is protected:
- The app accepts connections from private network addresses only.
- Every request needs the random access code in `~/.redeck/token`. Delete the file to get a new code.
- The certificate is made on your Mac and is limited to your local network.
- Mouse control and free typing are refused, unless you start the app with `--screen`.
- What a deck can do: open apps, run shortcuts that you put in a layout, press the buttons it shows, and send text to the Claude app. "Allow" answers one single request of Claude Code, whose full text is on the screen.

While the Mac is locked, a deck gets the clock, the music that plays and its volume, and nothing else. The app refuses every other request, so notifications, the calendar, apps, Claude and Teams stay closed for whoever holds the phone. The rule is `allowedWhileLocked` in `deck/Sources/redeck/main.swift`: a new route is refused until it is named there.

Never share: the folder `~/.redeck`, its log, or a picture of the second QR code. All three hold the access code.
