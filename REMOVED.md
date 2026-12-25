# What was left out of this copy

| Left out | Why |
|---|---|
| Screenshots, renders and design studies with a real screen | They show real sessions, meetings and chat counts |
| The original project's five photos | They show the icons of real apps. The new pictures use drawn icons |
| The build folder and the built app | Holds paths of the author's Mac, and everybody builds their own |
| Settings, access code, certificates and log | Private. They were never in the source folder |
| The modified mixer app | A separate GPL-3.0 program, see `mixer/` |
| Notes, patches and plans of the author | Personal, and they name private work |
| The 12-ray burst in the question panel | Looked like Claude's logo. A speech bubble replaces it |
| An example name in a code comment | Personal |
| `concepts.html`, a page of old design ideas | Not used by the app, and it names another company's product |

Renamed: the app is Redeck, its bundle ID is `local.redeck.server`, and its settings are in `~/.redeck`. An existing OldPhoneDeck stays as it is.

Changed for other people's Macs: `deck/make-app.sh` signs through `deck/tools/signing.sh`, which uses the system's own OpenSSL. The first version failed when Homebrew's newer OpenSSL came first in the path.
