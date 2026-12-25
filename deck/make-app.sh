#!/bin/sh
# Builds Redeck.app: the same server, launched as its own (menu bar) app so macOS
# privacy prompts (Calendar, Automation, Accessibility) are asked for Redeck itself.
set -e
cd "$(dirname "$0")"
swift build -c release
# Rebuild in place if Redeck was moved to /Applications.
APP=Redeck.app
[ -d /Applications/Redeck.app ] && APP=/Applications/Redeck.app
rm -rf "$APP" && mkdir -p "$APP/Contents/MacOS"
BIN="$(swift build -c release --show-bin-path)"
cp "$BIN/redeck" "$APP/Contents/MacOS/redeck"
# Give the executable a fixed Mach-O UUID: macOS's Local Network privacy identifies apps by it, so a new UUID
# on every build silently revokes the iPhone/iPad connection permission. (Codesigning below re-hashes the file.)
python3 - "$APP/Contents/MacOS/redeck" <<'PY'
import hashlib, struct, sys
path = sys.argv[1]; data = bytearray(open(path, 'rb').read())
fixed = hashlib.md5(b'local.redeck.server').digest()
def patch(base):
    magic = struct.unpack_from('<I', data, base)[0]
    if magic != 0xfeedfacf: return 0
    ncmds = struct.unpack_from('<I', data, base + 16)[0]; off = base + 32; n = 0
    for _ in range(ncmds):
        cmd, size = struct.unpack_from('<II', data, off)
        if cmd == 0x1b: data[off + 8:off + 24] = fixed; n += 1
        off += size
    return n
done = 0
if struct.unpack_from('>I', data, 0)[0] == 0xcafebabe:            # universal binary
    for i in range(struct.unpack_from('>I', data, 4)[0]):
        done += patch(struct.unpack_from('>I', data, 8 + i * 20 + 8)[0])
else:
    done = patch(0)
open(path, 'wb').write(data)
print('fixed UUID in %d slice(s)' % done)
PY
# The web files stay in the build folder (linked, not copied): `swift build -c release` updates the
# deck and Command Center without changing the app's signature, so macOS keeps its permissions.
mkdir -p "$APP/Contents/Resources"
ln -s "$BIN/Redeck_redeck.bundle" "$APP/Contents/Resources/Redeck_redeck.bundle"
cp Redeck.icns "$APP/Contents/Resources/Redeck.icns"
cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>local.redeck.server</string>
  <key>CFBundleName</key><string>Redeck</string>
  <key>CFBundleExecutable</key><string>redeck</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.1</string>
  <key>CFBundleIconFile</key><string>Redeck</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSUIElement</key><true/>
  <key>NSLocalNetworkUsageDescription</key><string>Lets your iPhone and iPad decks connect to Redeck on this Mac over Wi-Fi.</string>
  <key>NSBonjourServices</key><array><string>_redeck._tcp</string></array>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>NSCalendarsFullAccessUsageDescription</key><string>Shows your upcoming events on the Redeck dashboard.</string>
  <key>NSAppleEventsUsageDescription</key><string>Reads now playing and toggles dark mode for the Redeck dashboard.</string>
</dict></plist>
PLIST
# Sign with a stable local identity (self-signed, in its own keychain file with a random password).
# macOS ties Accessibility / Full Disk Access to the signature: an ad-hoc signature changes with every
# build and loses them, a fixed certificate keeps them across rebuilds.
tools/signing.sh setup
tools/signing.sh run codesign --force -s "Redeck Local Signing" "$APP"
codesign --verify "$APP"
echo "Built $APP"
echo "Keep this folder: the app loads the deck's pages from it."
