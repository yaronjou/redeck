#!/bin/zsh
# Stable local code-signing identity for the app built on this Mac.
#   signing.sh setup             create it once
#   signing.sh run COMMAND...    run COMMAND while codesign can find the identity
# The keychain has a random password, kept in the login keychain. It joins the keychain search list
# only while COMMAND runs, and is locked again afterwards.
set -euo pipefail
IDENTITY="Redeck Local Signing"
KC="$HOME/Library/Keychains/redeck-local-signing.keychain-db"
password() { security find-generic-password -a "$USER" -s "$IDENTITY" -w; }

case "${1:-}" in
setup)
    if [[ -f "$KC" ]]; then echo "already set up"; exit 0; fi
    WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT; chmod 700 "$WORK"
    PASS="$(/usr/bin/openssl rand -hex 24)"
    cat > "$WORK/c.cnf" <<CNF
[req]
distinguished_name = dn
prompt = no
[dn]
CN = $IDENTITY
[ext]
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
basicConstraints = critical, CA:false
CNF
    # The system openssl: files from Homebrew's newer one can't be read by "security import".
    /usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -config "$WORK/c.cnf" -extensions ext \
        -keyout "$WORK/key.pem" -out "$WORK/cert.pem" 2>/dev/null
    print -rn -- "$PASS" > "$WORK/pass"
    /usr/bin/openssl pkcs12 -export -inkey "$WORK/key.pem" -in "$WORK/cert.pem" -name "$IDENTITY" \
        -out "$WORK/id.p12" -passout "file:$WORK/pass"
    security add-generic-password -U -a "$USER" -s "$IDENTITY" -D "local signing keychain password" -w "$PASS"
    security create-keychain -p "$PASS" "$KC"
    security set-keychain-settings -l -u -t 1800 "$KC"
    security import "$WORK/id.p12" -k "$KC" -P "$PASS" -T /usr/bin/codesign >/dev/null
    security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$PASS" "$KC" >/dev/null 2>&1
    # create-keychain may add it to the search list; take it out again.
    others=("${(@f)$(security list-keychains -d user | sed -E 's/^ *"(.*)"$/\1/' | grep -vF "$KC")}")
    security list-keychains -d user -s "${others[@]}"
    security lock-keychain "$KC"
    echo "created: $IDENTITY" ;;
run)
    shift
    [[ -f "$KC" ]] || { echo "run: $0 setup" >&2; exit 1; }
    before=("${(@f)$(security list-keychains -d user | sed -E 's/^ *"(.*)"$/\1/' | grep -vF "$KC")}")
    restore() { security list-keychains -d user -s "${before[@]}"; security lock-keychain "$KC" 2>/dev/null || true; }
    trap restore EXIT; trap 'exit 1' INT TERM HUP
    security unlock-keychain -p "$(password)" "$KC"
    security list-keychains -d user -s "${before[@]}" "$KC"
    "$@" ;;
*) echo "usage: $0 setup | run COMMAND..." >&2; exit 2 ;;
esac
