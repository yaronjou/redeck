# Redeck

An old phone as a control panel for your computer. One web page for every phone, one small program on the computer.
Based on [OldPhoneDeck](https://github.com/GLAUCOMA82/OldPhoneDeck) (MIT).

| Folder | What | State |
|---|---|---|
| `protocol/` | The contract between page and computer, and its tests | Works |
| `phone/` | The page every phone opens | Tried in Safari on a simulated iPhone 12 (iOS 18.1). Not tried on Android |
| `testhost/` | An invented computer that controls nothing | Works, as `mac` or `windows` |
| `windows/` | The Windows program | Runs on Windows Server 2025 in the automatic test. Not tried on a home computer yet |
| `mac/` | The Mac program on this contract | Not written; `OldPhoneDeck` has its own older addresses |

    node phone/build.mjs                       # makes phone/dist
    node testhost/run.mjs --as windows         # prints the address for a phone; add --lan for a real one
    node --test protocol/*.test.mjs phone/*.test.mjs

Needs Node 24 or later, and `openssl` for the test host. No packages are installed. See `docs/FEATURES.md`, `docs/ARCHITECTURE.md` and `docs/BEFORE-PUBLISHING.md`.

`phone/core` comes from OldPhoneDeck (MIT, `phone/core/LICENSE`). Nothing here comes from Vorssaint. Icons and data are made up.
