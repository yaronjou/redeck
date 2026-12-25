# The volume mixer

macOS has no volume control for a single app. The Sound page of the deck asks another program for it, over a local socket (`~/Library/Application Support/local.decktools/control.sock`). Without that program the deck works, and the Sound page says that the mixer is not running.

That program is a modified [Vorssaint](https://github.com/vorssaint/vorssaint-utils), which is licensed under GPL-3.0-or-later. It is a separate program and is not published yet.

`control-socket.patch` holds the changes, made on version 3.4.7. The patch is a derived work of Vorssaint, so it is under **GPL-3.0-or-later** and not under the MIT licence of this repository.

Vorssaint's name, logo, icon and bundle identity are not covered by its licence (see its `TRADEMARKS.md`). A build that you share must use another name and another icon.
