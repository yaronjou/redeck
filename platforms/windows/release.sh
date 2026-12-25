#!/bin/sh
# windows/release.sh "What is new": GitHub offers the newest finished build of main to every installed Redeck. Needs gh, signed in.
# windows/release.sh --check: only looks whether the key for the downloads repository works.
set -e
R=$(gh repo view --json nameWithOwner -q .nameWithOwner)
[ -n "$1" ] || { echo 'Say what is new: windows/release.sh "..."'; exit 1; }
if [ "$1" = --check ]; then set -- "" false; else set -- "$1" true; fi
gh workflow run windows-release.yml -R $R --ref main -f news="$1" -f publish="$2" >/dev/null
sleep 6; ID=$(gh run list -R $R -w windows-release.yml -L 1 --json databaseId -q '.[0].databaseId')
gh run watch "$ID" -R $R --interval 5 --exit-status >/dev/null && echo "Done" || { gh run view "$ID" -R $R; exit 1; }
