#!/usr/bin/env bash
# Checks APK is signed by the release key alone: the certificate F-Droid pins
# (AllowedAPKSigningKeys in the recipe), so a release signed with any other key is never published.
# Usage: apk-signer-check.sh APK
set -euo pipefail
want=$(sed -n 's/^AllowedAPKSigningKeys: *//p' "$(dirname "$0")/../docs/fdroid/io.github.iamandelib.cyberjuke.yml")
bt="$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -n 1)"
got=$("$bt/apksigner" verify --print-certs "$1" | sed -n 's/.*certificate SHA-256 digest: //p' | sort -u)
if [[ ${#want} != 64 || "$got" != "$want" ]]; then
  echo "Signed by ${got:-no key}; the release key is ${want:-not in the recipe}." >&2
  exit 1
fi
