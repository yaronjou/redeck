# Redeck

An old iPhone on your desk becomes a control deck for your Mac: music, a volume slider for each app, meetings, a focus timer, your day, and the questions and permission requests of your Claude Code sessions. A generator makes a 3D-printable stand for your exact phone.

![A phone in the printed stand, showing the deck](docs/img/stand.jpg)

Try the deck and make a stand: **https://redeck.yaronjourno.com**

| Main | A question from Claude Code |
|---|---|
| ![Now playing, volume, apps and sessions](docs/img/main.png) | ![A question with two answers to tap](docs/img/question.png) |
| **In a meeting** | **Sound** |
| ![Microphone, camera, hand, sharing and leave](docs/img/meeting.png) | ![A slider for each app](docs/img/sound.png) |

*Every name, song, meeting and number in these pictures is invented.*

## What is in here

| Folder | What it is | Licence |
|---|---|---|
| [`deck/`](deck/) | The Mac app and the deck's page, a fork of [OldPhoneDeck](https://github.com/GLAUCOMA82/OldPhoneDeck) | MIT |
| [`site/`](site/) | The website with the stand generator. Static, no server, no tracking | MIT |
| [`stand/`](stand/) | The generated files for the iPhone 12, and how the stand is designed | MIT |
| [`mixer/`](mixer/) | How the optional per-app volume mixer connects. The mixer itself is a separate GPL-3.0 program | GPL-3.0 for the patch, see the folder |

## Start

Works today: an iPhone with a Mac. Installing on a clean Mac has not been tested yet.

A trial version for Windows is in [`platforms/windows`](platforms/windows/). One phone can switch between a Mac and a Windows PC. Paired with a real iPhone and a home PC; the mixer, Teams and changing the sound output have not been confirmed there.

There is no app to download. You clone the code and build it on your own Mac.

- **The deck:** follow [`deck/README.md`](deck/README.md). You need a Mac with macOS 14 or later and an iPhone on the same Wi-Fi.
- **The stand:** `cd site && npm install && npm run dev`, then open the address it prints. Pick a phone and download the files.

## Status

- **The stand has not been tested in print.** The generator checks each file: closed solids, no collision with the phone, the plug or the button, wall thickness, printer bed. A print is still the real test. Print the test ring first.
- The Teams, Claude, Clock and Sound controls press buttons in other apps' windows. They look for the buttons by name, in English and partly in Hebrew. Updates of those apps can break them.
- The deck works on the local network only. It refuses other addresses, and there is no cloud part.

## Credits and trademarks

See [CREDITS.md](CREDITS.md). This is an independent project. Apple, Samsung, Google, Microsoft, Spotify, Anthropic and other names belong to their owners and are used only to say what works with what.
