#!/bin/sh
# windows/build.sh: makes windows/build/Redeck.exe on a Mac, Linux or Windows (Git Bash). Needs Node 24+ and the .NET 10 SDK.
# windows/build.sh 0.1.7 [folder]: the same with a version number.
# windows/build.sh test: the checks that don't need Windows.
set -e
cd "$(dirname "$0")"
export PATH="$HOME/.dotnet:$PATH" DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
node ../phone/build.mjs
if [ "$1" = test ]; then
  dotnet build TestHost -v q
  dotnet TestHost/bin/Debug/net10.0/TestHost.dll check
  REDECK_RUN=TestHost/bin/Debug/net10.0/TestHost.dll node --test --test-timeout=8000 ../protocol/conformance.test.mjs
else
  dotnet publish App -r win-x64 -c Release -o "${2:-build}" -v q ${1:+-p:Version=$1}
  ls -lh "${2:-build}/Redeck.exe"
fi
