#!/bin/sh
# windows/release.sh "What is new": offers the newest finished build of main to every installed Redeck. Needs gh, signed in.
set -e
FROM=ilankogler/redeck TO=ilankogler/redeck-downloads DIR=$(mktemp -d)
set -- "$1" $(gh run list -R $FROM -w "Build for Windows" -b main -s success -L 1 --json databaseId,number -q '.[0]|"\(.databaseId) \(.number)"')
[ -n "$3" ] || { echo "No finished build"; exit 1; }
gh run download "$2" -R $FROM -n Redeck-Windows -D "$DIR"
SUM=$(shasum -a 256 "$DIR/Redeck.exe" | cut -d' ' -f1)
V=0.1.$3 SUM=$SUM NEWS=$1 node -e 'const e = process.env; console.log(JSON.stringify({ version: e.V, sha256: e.SUM, news: e.NEWS }))' > "$DIR/version.json"
gh release create "v0.1.$3" -R $TO -t "Redeck 0.1.$3" -n "$1" "$DIR/Redeck.exe" "$DIR/version.json"
rm -r "$DIR"
