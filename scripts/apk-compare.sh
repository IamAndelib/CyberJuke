#!/usr/bin/env bash
# F-Droid's reproducibility check: copies SIGNED's signature onto UNSIGNED and verifies the
# result (apksigcopier), which only passes when the two are the same APK apart from it.
# apksigcopier comes from PyPI, its wheels checked against the hashes in apksigcopier-requirements.txt.
# Usage: apk-compare.sh SIGNED UNSIGNED
set -euo pipefail
bt="$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -n 1)"
venv="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/apksigcopier"
if [ ! -x "$venv/bin/apksigcopier" ]; then
  python3 -m venv "$venv"
  "$venv/bin/pip" install --quiet --require-hashes --only-binary=:all: --no-deps -r "$(dirname "$0")/apksigcopier-requirements.txt"
fi
PATH="$bt:$PATH" "$venv/bin/apksigcopier" compare "$1" --unsigned "$2"
