#!/usr/bin/env bash
# Every themed widget layout loads (debug builds). The widget's layouts take their colours from a
# theme (<layout>_<theme> wrappers); one that doesn't inflate shows "Can't load widget" on every
# phone. JukeWidget.maybeCheckLayouts inflates each as a launcher does and logs
# `CI widgets ok=N failed=M` (tag CyberJukeWidget), each failure first.
#
# Usage: scripts/ci-widgets.sh [log file]   (the debug APK installed, one device on adb)
# Prints the number loaded and exits 0, or prints what failed and exits 1.
set -uo pipefail

PKG="io.github.iamandelib.cyberjuke"
LOG_FILE="${1:-widget-layouts.txt}"

adb shell am force-stop "$PKG" >/dev/null 2>&1 || true
sleep 2
# Only this run's lines count (a result left from an earlier run would pass it); the log isn't
# cleared, since the smoke test dumps all of it at the end.
since="$(adb shell date +'%m-%d\ %H:%M:%S.000' | tr -d '\r')"
adb shell am start -W -n "$PKG/.MainActivity" --es ci_widgets all >/dev/null 2>&1 || true
line=""
for ((i = 1; i <= 30; i++)); do
  logs="$(adb logcat -d -T "$since" -v brief -s CyberJukeWidget:V 2>/dev/null)"
  line="$(grep -E 'CI widgets ok=' <<<"$logs" | tail -n 1)"
  [[ -n "$line" ]] && break
  sleep 1
done
printf '%s\n' "$logs" > "$LOG_FILE"
line="${line//$'\r'/}"
if [[ "$line" =~ ok=([1-9][0-9]*)\ failed=0 ]]; then
  echo "${BASH_REMATCH[1]}"
  exit 0
fi
echo "${line:-no 'CI widgets' log line within 30s}"
exit 1
