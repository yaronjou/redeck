# Redeck: architecture

One web page for every phone. One small program on each computer. The program serves the page and answers its requests.

    phone browser ──TLS, home network only──▶ program on the computer ──▶ the system and its apps

## Decisions

**Phone: a web page, no apps.** Decided by the owner on 2026-12-25. Nothing to pay, publish or keep installed. The cost is one certificate step per phone and no automatic search for the computer.

**Computer: a separate program per system, one shared contract.** Options:

| Option | Cost | Verdict |
|---|---|---|
| Swift on the Mac, C# on Windows, both tested against `protocol/` | Shared rules are written twice, about 1,000 lines | **Recommended.** Nearly all the work is system calls, and each language has them ready |
| One core in Go or Rust with a part per system | The working Mac app is rewritten; Windows media and UI Automation calls are written by hand | No |
| Electron or similar | About 100 MB per copy, and native code is still needed for almost every feature | No |

**C# for Windows**: typed access to WinRT, COM and UI Automation, so many mistakes stop the build. It is delivered as one EXE that needs no installation of .NET.

**Contract**: `protocol/v1.json` lists the routes, the features and what a locked computer may say. A host answers `/v1/info` with the state of each feature: `on`, `setup` (with what to do), `broken` (with which app changed) or absent. The page hides what is absent and puts it back when the layout is saved. New fields and features may be added to v1; anything that breaks an old page becomes v2.

**Interface**: `phone/core` is an unchanged copy of the deck renderer. `phone/src/client.js` connects it to the contract. A new renderer from OldPhoneDeck comes in with `node phone/build.mjs --sync`.

## Pairing

1. The computer shows a QR code: `http://<address>:<port+1>/setup#pair=<secret>`. The secret works once, for two minutes, and closes after five wrong tries.
2. The setup page is the only thing served without encryption. It holds no data. It checks whether the phone trusts the certificate, and explains the steps if not.
3. The page moves to the encrypted address, trades the secret for this phone's own access code, and opens the deck. The computer keeps only a hash, and can remove one phone without touching the others.

## Security

- Callers outside private addresses are dropped before anything is read.
- Every request needs the phone's code in a header. A cookie counts for pictures only. Other websites and unknown host names are refused.
- There is no route for typing or for the mouse.
- A locked computer answers with time, lock state and timer, and accepts only "wake the screen".
- The certificate authority is made on each computer, stays there, and is limited to private addresses and `.local` names.
- **What is not covered**: the very first step, fetching the certificate, is not encrypted. Someone already inside the home network at that moment could replace it. Pair at home, not on a public network.
- **Not carried over**: the original allows the whole deck without encryption, which an iPhone 4S needs. Here that is refused.

## Distribution

| | Free | Paid |
|---|---|---|
| Phones | Everything | Nothing |
| Mac | Source, or an unsigned app: the user must press Open Anyway in Privacy & Security | Apple Developer Program, $99 a year: opens without that step |
| Windows | Source, or an unsigned EXE: SmartScreen warns. The Microsoft Store has no registration fee; there an EXE must be signed by us, an MSIX package is also accepted | Azure Artifact Signing, about $10 a month, but individuals only in the USA and Canada |
| Mixer on the Mac | DeckTools stays a separate GPL-3.0 download | |
