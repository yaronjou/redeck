# Redeck: before publishing

## The name

"Redeck" is the public name, chosen on 2026-12-25. Not checked yet:

- [ ] Trademarks for software, at least in Israel, the EU and the USA
- [ ] The Microsoft Store. The App Store and Google Play matter only for a name clash, because phones use a web page and get no app
- [ ] Other programs, GitHub projects and domains with the same or a similar name
- [ ] Nowhere in the texts: "Stream Deck" as a name for this project

## Identifiers

Proposed, not fixed. After the first release a change costs users something, so the owner approves them first.

| What | Now | What a later change costs |
|---|---|---|
| Mac bundle identifier | `local.redeck.mac` | Users give all Mac permissions again |
| Windows program name and data folder | `Redeck.exe`, `%LOCALAPPDATA%\Redeck` | Settings must be moved |
| Mac data folder | `~/.redeck` | Settings must be moved. `~/.phonedeck` stays with the current app |
| Certificate profile | `local.redeck.ca` | Each phone installs the certificate again |
| Certificate files | `redeck.mobileconfig`, `redeck.crt` | Nothing |
| Phone's stored code and cookie | `redeck-code`, `redeck` | Each phone scans the QR code again |
| Protocol | `/v1/` addresses, without the name | Nothing: the name can change freely |

With a domain, `local.redeck` becomes the reversed domain, for example `com.example.redeck`.

## Everything else

- [ ] OldPhoneDeck credit and MIT licence in the program, the README and the site
- [ ] The Windows program tried on a real Windows computer, with the list in `windows/README.md`
- [ ] The page tried on a real iPhone and a real Android phone
- [ ] `windows/THIRD-PARTY.md` delivered with the EXE
- [ ] Signing on the Mac and on Windows decided, see ARCHITECTURE.md
