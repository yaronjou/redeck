<p align="center">
  <a href="https://redeck.yaronjourno.com"><img src="docs/img/banner.png" width="100%" alt="Redeck: your old phone, back at work. A phone in a green printed stand, showing music, apps and sessions."></a>
</p>

<p align="center">
  <a href="https://redeck.yaronjourno.com"><b>Website</b></a> &nbsp;·&nbsp;
  <a href="https://redeck.yaronjourno.com/stand"><b>Make a stand</b></a> &nbsp;·&nbsp;
  <a href="#get-started"><b>Get started</b></a> &nbsp;·&nbsp;
  <a href="https://redeck.yaronjourno.com/he/"><b>עברית</b></a>
</p>

<p align="center">
  <img alt="Licence: MIT" src="https://img.shields.io/badge/licence-MIT-6d8a6c?style=flat-square&labelColor=17201c">
  <img alt="Mac: macOS 14 or later" src="https://img.shields.io/badge/Mac-macOS%2014%2B-6d8a6c?style=flat-square&labelColor=17201c">
  <img alt="Phone: iPhone" src="https://img.shields.io/badge/phone-iPhone-6d8a6c?style=flat-square&labelColor=17201c">
  <img alt="Network: local only" src="https://img.shields.io/badge/network-local%20only-6d8a6c?style=flat-square&labelColor=17201c">
</p>

The phone in your drawer still has a good screen. Put it on the desk, and it runs your Mac: music, meetings, timers, sound, and the questions your Claude Code sessions are waiting on. No cloud, no account, no subscription.

<br>

## What it does

<table>
  <tr>
    <td width="50%"><img src="docs/img/deck-main.png" alt="Main page: now playing, volume, six apps, two sessions"></td>
    <td width="50%"><img src="docs/img/deck-question.png" alt="A question from Claude Code with two answers"></td>
  </tr>
  <tr>
    <td valign="top"><b>Everything within reach</b><br>The song with its cover, one large volume slider, your apps, and what is running.</td>
    <td valign="top"><b>Answer Claude from the phone</b><br>When a session asks something, the question comes up with its answers. One tap sends it.</td>
  </tr>
  <tr>
    <td><img src="docs/img/deck-meeting.png" alt="Teams meeting controls: microphone, camera, hand, sharing, leave"></td>
    <td><img src="docs/img/deck-ai.png" alt="Claude Code sessions beside the API value of today's work"></td>
  </tr>
  <tr>
    <td valign="top"><b>Meetings without the hunt</b><br>In a Teams call the controls appear by themselves. Before the next one, a countdown and Join.</td>
    <td valign="top"><b>Your sessions, and what they are worth</b><br>Who works, who waits, who finished, and what the tokens would cost through the API.</td>
  </tr>
  <tr>
    <td><img src="docs/img/deck-sound.png" alt="Sound page: a slider for each app"></td>
    <td><img src="docs/img/deck-day.png" alt="Day page: the next meeting, the rest of the day, a timer"></td>
  </tr>
  <tr>
    <td valign="top"><b>Sound, sorted</b><br>Speakers or AirPods, noise cancellation, and with the <a href="mixer/">optional mixer</a> a slider for each app.</td>
    <td valign="top"><b>The day at a glance</b><br>The next meeting, what comes after it, and a focus timer that fills the screen.</td>
  </tr>
</table>

<sub>Every name, song, meeting and number in these pictures is invented.</sub>

<br>

## A stand for your exact phone

<img src="docs/img/parts.png" align="right" width="46%" alt="The three printed parts: body, coloured frame and side button">

The [stand generator](https://redeck.yaronjourno.com/stand) runs in your browser. Pick a phone, a case thickness and a cable, turn the model around, and download the files for your printer.

- **49 phones** are ready: iPhone 7 to iPhone 18 Pro, Galaxy S25 and S26. Their sizes come from Apple's and Samsung's own drawings.
- **27 more**, such as Pixel and older Galaxy models, need a few measurements with a ruler.
- **Another phone?** The page writes a prompt that you can give to your own Claude.

Three parts, no glue and no screws. Print the small test piece first.

<br clear="right">

## Get started

You need a Mac with macOS 14 or later, the Xcode Command Line Tools, and an iPhone on the same Wi-Fi. There is no app to download: you build it on your own Mac.

```bash
git clone https://github.com/yaronjou/redeck.git
cd redeck/deck
./make-app.sh
```

1. Move **Redeck.app** to Applications and open it. Keep the cloned folder, because the app loads the deck's pages from it.
2. In the menu bar choose **Connect a Device** and scan the first code. Install the profile and trust it.
3. Scan the second code and add the page to the Home Screen.

The details, the permissions and the Claude Code hook are in [`deck/README.md`](deck/README.md).

## How it works

<img src="docs/img/how.png" width="100%" alt="The old iPhone shows a page from its Home Screen and talks over HTTPS to Redeck, a menu bar app on the Mac. Redeck controls music and sound, calendar and Teams, Claude Code sessions, and apps, timer and display.">

- **Local only.** The app accepts private network addresses and nothing else. There is no cloud part.
- **A code for every request**, made on your Mac. The certificate is made there too.
- **A locked Mac keeps quiet.** The deck then gets the clock, the song and the volume. Calendar, notifications, apps and Claude stay closed.

More in [SECURITY.md](SECURITY.md).

## What to expect today

| Part | State |
|---|---|
| **iPhone with a Mac** | Works, in daily use. Installing on a clean Mac has not been tested yet |
| **The stand** | Checked by software: no collisions, closed solids, wall thickness. **Not printed yet** |
| **Windows** | A trial version in [`platforms/windows`](platforms/windows/). One phone can switch between a Mac and a Windows PC. Paired with a real iPhone and a home PC; the mixer, Teams and changing the sound output are not confirmed there |
| **Teams, Claude, Clock and Sound** | Redeck presses the buttons of those apps, and finds them by their English names, partly Hebrew. An update can break that |

## What is in here

| Folder | What it is | Licence |
|---|---|---|
| [`deck/`](deck/) | The Mac app and the deck's page | MIT |
| [`platforms/`](platforms/) | The Windows app, the phone page it serves, and the protocol between them | MIT |
| [`site/`](site/) | The website with the stand generator. Static, no tracking | MIT |
| [`stand/`](stand/) | Files for the iPhone 12, and how the stand is designed | MIT |
| [`mixer/`](mixer/) | How the optional mixer connects. The mixer is a separate program | GPL-3.0 for the patch |

## Thanks

Redeck started as a fork of [OldPhoneDeck](https://github.com/GLAUCOMA82/OldPhoneDeck), whose Mac app, web deck and pairing it still builds on. The full list is in [CREDITS.md](CREDITS.md).

<sub>An independent project. Apple, Samsung, Google, Microsoft, Spotify, Anthropic and other names belong to their owners and are used only to say what works with what.</sub>
