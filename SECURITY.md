# Security

The deck can press buttons on your Mac, so please report a hole in private, through the repository's "Report a vulnerability" button, and not in a public issue.

How it is protected:
- The app accepts connections from private network addresses only.
- Every request needs the random access code in `~/.redeck/token`. Delete the file to get a new code.
- The certificate is made on your Mac and is limited to your local network.
- Mouse control and free typing are refused, unless you start the app with `--screen`.
- What a deck can do: open apps, run shortcuts that you put in a layout, press the buttons it shows, and send text to the Claude app. "Allow" answers one single request of Claude Code, whose full text is on the screen.

Known gap: **a locked Mac does not lock the deck.** While the Mac is locked, the deck refuses answers to Claude, Teams buttons and joining meetings. It still sends calendar events, notifications and music to a connected device, and it still opens apps, controls playback and changes volume and other Mac settings. Anyone who holds the phone, or the access code on your network, can use that. If the phone stays where others can reach it, keep the phone locked when you leave.

Never share: the folder `~/.redeck`, its log, or a picture of the second QR code. All three hold the access code.
