#!/bin/bash
# Hosted runners only. Keep the imported certificate in an ephemeral keychain.
set -euo pipefail
: "${APPLE_CERTIFICATE:?Missing base64 Developer ID certificate}"
: "${APPLE_CERTIFICATE_PASSWORD:?Missing certificate password}"
directory=$(mktemp -d)
keychain="$directory/build.keychain-db"
cleanup() {
  security delete-keychain "$keychain" >/dev/null 2>&1 || true
  rm -rf "$directory"
}
trap cleanup EXIT
umask 077
password=$(openssl rand -hex 32)
printf '%s' "$APPLE_CERTIFICATE" | base64 -D > "$directory/signing.p12"
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 7200 "$keychain"
security unlock-keychain -p "$password" "$keychain"
security import "$directory/signing.p12" -k "$keychain" -P "$APPLE_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
rm "$directory/signing.p12"
unset APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
security list-keychains -d user -s "$keychain" "$HOME/Library/Keychains/login.keychain-db"
APPLE_SIGN_IDENTITY=$(security find-identity -v -p codesigning "$keychain" | awk '/"Developer ID Application:/ {print $2}')
export APPLE_SIGN_IDENTITY
node scripts/package-mygo.mjs --signed
