#!/usr/bin/env bash
# CI smoke test for CyberJuke on an Android emulator.
#
# Usage: scripts/ci-smoke.sh <apk file or directory containing it> [output dir]
#
# 1. installs the APK (no POST_NOTIFICATIONS: the media notification doesn't need it)
# 2. launches the app (.MainActivity, its launcher alias) with `--es autoplay latest` (signed out, as here, the web UI plays a Signal Radio station)
# 3. waits up to SMOKE_TIMEOUT seconds for the media session to report PLAYING (state=3)
# 4. screenshots, presses HOME, waits 30s, checks it is still PLAYING, screenshots the
#    notification shade
# 5. dumps logcat (full + filtered) into <output dir>/logs
#
# Phase 1 plays a live Signal Radio track (a YouTube bot check on the runner IP, or YouTube saying that
# video is unavailable, is only a warning).
# Phase 2 plays a bundled test tone (debug builds) and must reach PLAYING and keep playing in
# the background; otherwise the exit code is non-zero.
# Phase 2b (hard, debug builds) ends the page's WebView renderer while it plays, the way Android
# reclaims it (`--es ci_renderer kill`) and as a crash (`crash`): the app process must survive,
# keep playing, and load the page again. Then it ends in the background, and a notification
# tap must open Now Playing on the page that loads on return.
# Phase 2c (hard, debug builds) force-stops the app and opens it again: the last session (the
# tone) must come back, paused. Pressing play then is a soft check.
# Phase 2f (hard, debug builds) holds the WebView's first page start back until the page has added its
# listeners (`--es ci_page_start late`), then presses Play: the page must hear the player (Capacitor's
# bridge.reset() on a page start once dropped them, as F-Droid's reviewer saw on 4 of 12 cold starts).
# Phase 2d (hard, debug builds) pauses, swipes the app away (`am stack remove`, Recents' own
# removeTask) and sends a Play key: the media button receiver must start the service again and
# the last session must play.
# Phase 2e (hard, debug builds) does it again with the saved session damaged: no crash.
# Phase 3 (soft, debug builds) runs one YouTube Music search through NewPipeExtractor via
# `--es ci_music_search "<query>"` and reports the logged result count. It never fails the job.
# Phase 4 (soft, debug builds) resolves artist candidates (`--es ci_artist`) and looks up one
# song's lyrics (`--es ci_lyrics "artist|title|durationSec"`). Annotations only, never fails.
# Phase 5 (soft, debug builds) loads one YouTube Music artist page (`--es ci_artist_page
# "<channel id>"`) and reports its counts per shelf (songs, albums, live, EPs, singles).
# Phase 6 (soft, debug builds) loads one song's radio, two pages (`--es ci_radio "<video id>"`),
# the source of Global autoplay.
# Phase 7 (hard, debug builds) inflates every themed widget layout (`--es ci_widgets all`): one
# that doesn't load would show "Can't load widget" on the home screen.
#
# Also checked (hard): Android lists the home-screen widget (widget.JukeWidget) among the
# installed app widget providers, so it shows in the launcher's widget picker.
#
# Also checked (debug builds log these at info/verbose level; R8 strips them from release):
# - Web -> native bridge (hard): the web UI's boot call to JukePlayer.getLaunchOptions must
#   reach native code (`BRIDGE getLaunchOptions`). This is what breaks if the CSP in
#   index.html ever blocks Capacitor's bridge injection (old WebViews inject it inline).
# - No state ticks in the background (soft): the plugin's 1 s state ticker logs `tick` under
#   CyberJukeTick; while the app is in the background (HOME) the count must not grow.
# - MediaSession controllers (soft): lists who connected and with which access (FULL or
#   TRANSPORT, see SessionPolicy). A second app's controller is not exercised: that needs a
#   separate test APK, which this repo does not build.
set -uo pipefail

PKG="io.github.iamandelib.cyberjuke"
APK_ARG="${1:-apk}"
OUT="${2:-smoke}"
TIMEOUT="${SMOKE_TIMEOUT:-90}"
BACKGROUND_WAIT="${SMOKE_BACKGROUND_WAIT:-30}"
# Android prints the media session state as e.g. "state=PlaybackState {state=3, position=..."
# but the exact rendering has changed between releases, so accept the known shapes.
PLAYING_REGEX='state=(PlaybackState \{state=)?(3|PLAYING)[(,)} ]'

SHOTS="$OUT/shots"
LOGS="$OUT/logs"
mkdir -p "$SHOTS" "$LOGS"

log() { echo "[smoke $(date +%H:%M:%S)] $*"; }

summary() {
  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then echo "$*" >> "$GITHUB_STEP_SUMMARY"; fi
}

if [[ -d "$APK_ARG" ]]; then
  APK="$(find "$APK_ARG" -name '*.apk' | sort | head -n 1)"
else
  APK="$APK_ARG"
fi
if [[ -z "$APK" || ! -f "$APK" ]]; then
  echo "::error::No APK found at '$APK_ARG'"
  exit 2
fi

# Our session's block of `dumpsys media_session` (falls back to the whole dump).
session_dump() {
  local dump
  dump="$(adb shell dumpsys media_session 2>/dev/null)"
  local ours
  ours="$(printf '%s\n' "$dump" | awk -v pkg="$PKG" '
    /package=/ { inpkg = index($0, "package=" pkg) > 0 }
    inpkg { print }')"
  if [[ -n "$ours" ]]; then printf '%s\n' "$ours"; else printf '%s\n' "$dump"; fi
}

# Capture first, then grep: with `set -o pipefail`, `producer | grep -q` reports failure when
# grep exits early on a match and the producer dies of SIGPIPE.
is_playing() {
  local dump
  dump="$(session_dump)"
  grep -qE "$PLAYING_REGEX" <<<"$dump"
}

# Print a block into the job log AND as a GitHub annotation (artifacts are not always
# reachable, so failures must be readable from the annotation alone).
annotate_file() { # $1 = title, $2 = file
  local msg
  msg=$(sed -e 's/%/%25/g' -e 's/\r//g' "$2" | sed -e ':a;N;$!ba;s/\n/%0A/g')
  echo "::error title=$1::$msg"
}

diagnostics() { # collect the state that explains a playback failure
  local f="$LOGS/diagnostics.txt"
  {
    echo "--- media session state lines"
    session_dump | grep -E "state=|package=|active=" | head -n 12
    echo "--- services"
    adb shell dumpsys activity services "$PKG" 2>&1 | grep -E "ServiceRecord|started=|foreground" | head -n 8
    echo "--- app logcat (tail)"
    adb logcat -d -v brief 2>/dev/null \
      | grep -E 'CyberJuke|ExoPlayer|MediaSession|MediaCodec|AudioTrack|Capacitor|chromium|AndroidRuntime|FATAL' \
      | tail -n 45
  } > "$f" 2>&1
  cat "$f"
  annotate_file "Playback diagnostics" "$f"
}

shot() {
  adb exec-out screencap -p > "$SHOTS/$1.png" 2>/dev/null || log "screenshot $1 failed"
}

collect_logs() {
  log "Collecting logs"
  adb shell dumpsys media_session > "$LOGS/dumpsys-media_session.txt" 2>&1 || true
  adb shell dumpsys activity services "$PKG" > "$LOGS/dumpsys-services.txt" 2>&1 || true
  adb logcat -d -v threadtime > "$LOGS/logcat-full.txt" 2>&1 || true
  grep -E 'CyberJuke|ExoPlayer|MediaCodec|AudioTrack|MediaSession|MediaController|NewPipe|schabi|Capacitor|chromium|Console|AndroidRuntime|FATAL|okhttp' \
    "$LOGS/logcat-full.txt" > "$LOGS/logcat-app.txt" || true
}

diagnose() {
  local f="$LOGS/logcat-full.txt"
  if grep -qE "BOT_CHECK|SignInConfirmNotBot|confirm you.?re not a bot|reCaptcha" "$f"; then
    local msg="YouTube blocked this runner as a bot ('Sign in to confirm you're not a bot' / reCAPTCHA). This is an IP block of GitHub runners, not necessarily an app bug."
    echo "::notice title=YouTube bot check::$msg"
    summary "### :robot: YouTube bot check"
    summary "$msg"
    grep -E "BOT_CHECK|SignInConfirmNotBot|not a bot|reCaptcha" "$f" | head -n 5 | sed 's/^/    /'
  fi
  if grep -q "TRACK_ERROR" "$f"; then
    log "Track errors:"
    grep "TRACK_ERROR" "$f" | head -n 10 | sed 's/^/    /'
  fi
  if grep -q "FATAL EXCEPTION" "$f"; then
    echo "::error title=App crashed::FATAL EXCEPTION in logcat (see logs/logcat-full.txt)"
    grep -A 20 "FATAL EXCEPTION" "$f" | head -n 40
  fi
}

finish() {
  local code=$1 reason=$2
  collect_logs
  diagnose
  if [[ $code -eq 0 ]]; then
    log "PASS: $reason"
    summary "### :white_check_mark: Smoke test passed"
  else
    echo "::error title=Smoke test failed::$reason"
    summary "### :x: Smoke test failed"
  fi
  summary "$reason"
  exit "$code"
}

log "Waiting for device"
adb wait-for-device
for _ in $(seq 1 120); do
  [[ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == "1" ]] && break
  sleep 1
done
adb shell input keyevent KEYCODE_WAKEUP >/dev/null 2>&1 || true
adb shell wm dismiss-keyguard >/dev/null 2>&1 || true
adb logcat -c || true

log "Installing $APK"
if ! adb install -r -g "$APK"; then
  finish 1 "adb install failed for $APK"
fi

# The widget picker lists the providers dumpsys appwidget names (cmp:ComponentInfo{pkg/class}).
# Android adds a new app's widgets from the package-added broadcast, a moment after install
# returns: wait up to 30 s. Read into a variable: with pipefail, grep -q ending a pipe fails it.
mkdir -p "$LOGS"
widget_listed=0
for i in $(seq 1 30); do
  widgets="$(adb shell dumpsys appwidget 2>/dev/null)"
  if grep -qF "{$PKG/$PKG.widget.JukeWidget}" <<<"$widgets"; then widget_listed=1; break; fi
  sleep 1
done
printf '%s\n' "$widgets" > "$LOGS/dumpsys-appwidget.txt"
if ((widget_listed)); then
  log "Widget provider registered after ${i}s"
  summary "### :white_check_mark: Home-screen widget listed in the widget picker"
else
  finish 1 "Widget provider not registered (dumpsys appwidget doesn't list $PKG's widget.JukeWidget)"
fi

wait_playing() { # $1 = timeout seconds; returns 0 once PLAYING
  local t=$1 i
  for ((i = 1; i <= t; i++)); do
    if is_playing; then log "PLAYING after ${i}s"; return 0; fi
    if ((i % 15 == 0)); then
      log "still waiting (${i}s); current session state:"
      session_dump | grep -E "state=PlaybackState|metadata" | head -n 3 | sed 's/^/    /'
    fi
    sleep 1
  done
  return 1
}

# ---- Phase 1: live path (web UI -> plugin -> NewPipeExtractor -> YouTube) -----------------
# YouTube often answers GitHub runner IPs with "Sign in to confirm you're not a bot", so this
# phase only fails the job if the app itself is broken (no resolve attempt, crash, or a
# non-bot-check error). A bot check, or YouTube saying the video is unavailable, is a warning.
log "Phase 1: launching with autoplay=latest (live YouTube)"
adb shell am start -W -n "$PKG/.MainActivity" --es autoplay latest
live="fail"
if wait_playing "$TIMEOUT"; then live="pass"; fi
shot 01-live
adb logcat -d -v threadtime > "$LOGS/logcat-phase1.txt" 2>&1 || true
P1="$LOGS/logcat-phase1.txt"
if grep -q "FATAL EXCEPTION" "$P1"; then
  grep -A 20 "FATAL EXCEPTION" "$P1" | head -n 40
  finish 1 "App crashed during the live phase"
fi
# The web UI calls getLaunchOptions at boot: if that never reaches native code, the Capacitor
# bridge is broken (e.g. the CSP blocked its injected script). Debug builds only (Log.i).
if grep -q "BRIDGE getLaunchOptions" "$P1"; then
  log "Bridge: web -> native call received (getLaunchOptions)"
  summary "### :white_check_mark: Web -> native bridge works (getLaunchOptions reached native code)"
else
  diagnostics
  finish 1 "The web UI never called JukePlayer.getLaunchOptions: the Capacitor bridge is not working (CSP blocking the bridge script? JS crash at boot?)"
fi
if [[ $live != "pass" ]]; then
  if ! grep -q "resolve(" "$P1"; then
    finish 1 "Live phase: the web UI never asked the native player to resolve a track (autoplay wiring broken?)"
  elif grep -qE "BOT_CHECK|SignInConfirmNotBot|not a bot|reCaptcha" "$P1"; then
    live="bot-check"
    msg="YouTube answered this runner with a bot check, so live playback could not be verified here. The web -> native -> resolver path did run (see logs)."
    echo "::warning title=Live YouTube playback not verified::$msg"
    summary "### :robot: Live YouTube: bot check (runner IP), not verified"
    grep -E "resolve\(|BOT_CHECK" "$P1" | head -n 3 | sed 's/^/    /'
  elif grep -qE "TRACK_ERROR .*UNAVAILABLE: Got error (UNPLAYABLE|ERROR)" "$P1"; then
    # YouTube's own answer for that video (its playabilityStatus): the station's track is
    # gone or blocked there. The extractor reached YouTube and read the reply; the app showed
    # "Can't play", as it should for a song that won't play. Phase 2 still checks the player.
    live="unavailable"
    msg="YouTube says the station's track is not available, so live playback could not be verified here. The web -> native -> resolver path did run (see logs)."
    echo "::warning title=Live YouTube playback not verified::$msg"
    summary "### :no_entry: Live YouTube: the station's track is unavailable there, not verified"
    grep -E "TRACK_ERROR" "$P1" | head -n 3 | sed 's/^/    /'
  else
    diagnostics
    finish 1 "Live phase: playback never reached PLAYING and it was not a YouTube bot check"
  fi
else
  summary "### :white_check_mark: Live YouTube playback reached PLAYING"
fi

# ---- Phase 2: playback pipeline with the bundled CI tone (must pass) -----------------------
# The tone only exists in debug builds (src/debug/assets); if packaging dropped it, say so
# plainly rather than reporting a broken player.
unzip -l "$APK" > "$LOGS/apk-contents.txt" 2>&1 || true
if ! grep -q "assets/ci-tone.ogg" "$LOGS/apk-contents.txt"; then
  finish 1 "The APK does not contain assets/ci-tone.ogg (debug asset was not packaged)"
fi

log "Phase 2: restarting with autoplay=ci-tone (bundled test tone, debug builds only)"
adb shell am force-stop "$PKG"
sleep 2
adb shell am start -W -n "$PKG/.MainActivity" --es autoplay ci-tone
if ! wait_playing "$TIMEOUT"; then
  shot 02-ci-tone
  diagnostics
  finish 1 "CI tone never reached PLAYING (state=3) within ${TIMEOUT}s: playback service/session is broken"
fi
shot 02-ci-tone
session_dump | grep -E "metadata|description" | head -n 3 | sed 's/^/    /'

tick_count() { # state ticks logged so far (capture, then count)
  local t
  t="$(adb logcat -d -v brief -s CyberJukeTick:V 2>/dev/null)"
  grep -c "tick" <<<"$t" || true
}
sleep 5
ticks_fg="$(tick_count)"
log "Pressing HOME and waiting ${BACKGROUND_WAIT}s"
adb shell input keyevent KEYCODE_HOME
sleep 3 # let onPause land; a tick already queued may still fire
ticks_bg_start="$(tick_count)"
sleep "$BACKGROUND_WAIT"
ticks_bg_end="$(tick_count)"
shot 03-home
background_ok=0
if is_playing; then background_ok=1; fi

log "Opening notification shade"
adb shell cmd statusbar expand-notifications >/dev/null 2>&1 || true
sleep 3
shot 04-notification
adb shell cmd statusbar collapse >/dev/null 2>&1 || true

if [[ $background_ok -ne 1 ]]; then
  diagnostics
  finish 1 "Playback stopped after ${BACKGROUND_WAIT}s in the background"
fi

# ---- Soft: no state ticks while backgrounded (P1) ------------------------------------------
ticks_bg=$((ticks_bg_end - ticks_bg_start))
ticker="not verified"
if ((ticks_fg == 0)); then
  echo "::warning title=Background ticks not verified::No foreground state ticks were logged (is this a debug build?)"
  summary "### :warning: Background ticks: not verified (no foreground ticks logged)"
elif ((ticks_bg == 0)); then
  ticker="pass"
  echo "::notice title=No background ticks::${ticks_fg} ticks in the foreground, 0 during ${BACKGROUND_WAIT}s in the background"
  summary "### :white_check_mark: No state ticks while in the background (${ticks_fg} in the foreground)"
else
  ticker="failed"
  echo "::warning title=State ticks in the background::${ticks_bg} ticks during ${BACKGROUND_WAIT}s in the background (expected 0)"
  summary "### :warning: ${ticks_bg} state ticks while in the background (expected 0)"
fi
log "Background ticks: ${ticker} (foreground ${ticks_fg}, background ${ticks_bg})"

# ---- Soft: who connected to the MediaSession, with which access (S1) -----------------------
controllers="$(adb logcat -d -v brief -s CyberJukeService:V 2>/dev/null | grep -oE "Controller [^ ]+ uid=[0-9-]+ access=[A-Z]+" | sort -u)"
if [[ -n "$controllers" ]]; then
  log "MediaSession controllers:"
  sed 's/^/    /' <<<"$controllers"
  summary "### MediaSession controllers"
  while IFS= read -r line; do summary "- \`$line\`"; done <<<"$controllers"
  full_others="$(grep -E "access=FULL" <<<"$controllers" | grep -vE "Controller ($PKG|com\.android\.systemui|android|com\.android\.shell) " || true)"
  if [[ -n "$full_others" ]]; then
    echo "::notice title=MediaSession access::Another package got FULL access (check it is a system controller): ${full_others//$'\n'/; }"
  fi
else
  summary "### :warning: MediaSession controllers: no connection logged (is this a debug build?)"
fi

# ---- Phase 2b: the page's renderer goes while music plays (must keep playing) ----------------
# The log ring buffer rotates, so look only at the lines since a step began.
# One argument for the device's shell, so its quotes survive (adb joins the arguments).
device_now() { adb shell "date '+%m-%d %H:%M:%S.000'" 2>/dev/null | tr -d '\r'; }
logged_since() { # $1 = time from device_now, $2 = tag, $3 = text
  local t
  [[ -n "$1" ]] || { log "no device time: can't check the log"; return 1; }
  t="$(adb logcat -d -v brief -T "$1" -s "$2:V" 2>/dev/null)"
  grep -q "$3" <<<"$t"
}
app_pid() { adb shell pidof "$PKG" 2>/dev/null | tr -d '\r'; }
for how in kill crash; do
  pid_before="$(app_pid)"
  since="$(device_now)"
  log "Phase 2b: ending the WebView renderer ($how) while playing (pid $pid_before)"
  adb shell am start -n "$PKG/.MainActivity" --es ci_renderer "$how" >/dev/null 2>&1 || true
  reloaded=0
  for _ in $(seq 1 20); do
    sleep 1
    # A new page calls getLaunchOptions at boot.
    if logged_since "$since" CyberJukePlugin "BRIDGE getLaunchOptions"; then reloaded=1; break; fi
  done
  pid_after="$(app_pid)"
  shot "05-renderer-$how"
  if [[ -z "$pid_after" || "$pid_after" != "$pid_before" ]]; then
    diagnostics
    finish 1 "The app process did not survive the WebView renderer ending ($how): pid $pid_before -> ${pid_after:-none}"
  fi
  if ! logged_since "$since" CyberJukeActivity "WebView renderer gone"; then
    diagnostics
    finish 1 "The WebView renderer ($how) was not reported gone (did ci_renderer reach the app?)"
  fi
  if ! is_playing; then
    diagnostics
    finish 1 "Playback stopped when the WebView renderer ended ($how)"
  fi
  if (( reloaded != 1 )); then
    diagnostics
    finish 1 "The page did not load again after the WebView renderer ended ($how)"
  fi
  log "Renderer $how: same process, still playing, page loaded again"
  # Two crashes within 10 s count as a crash loop (the page is closed): wait that out.
  [[ $how == kill ]] && sleep 12
done
summary "### :white_check_mark: The WebView renderer ending (system kill, crash) keeps the app and playback alive"

# The renderer goes while the app is in the background; then the notification is tapped: the
# page loads again on return and opens Now Playing (the tap must reach the new page).
log "Phase 2b: renderer ends in the background, then the notification is tapped"
adb shell am start -n "$PKG/.MainActivity" --es ci_renderer kill-later >/dev/null 2>&1 || true
sleep 1
since="$(device_now)"
adb shell input keyevent KEYCODE_HOME
gone=0
for _ in $(seq 1 15); do
  sleep 1
  if logged_since "$since" CyberJukeActivity "WebView renderer gone"; then gone=1; break; fi
done
if (( gone != 1 )); then
  diagnostics
  finish 1 "The WebView renderer (kill in the background) was not reported gone"
fi
since="$(device_now)"
adb shell am start -n "$PKG/.AppActivity" -a "$PKG.NOW_PLAYING" >/dev/null 2>&1 || true
opened=0
for _ in $(seq 1 20); do
  sleep 1
  if logged_since "$since" CyberJukePlugin "Opening Now Playing (page start)"; then opened=1; break; fi
done
sleep 2
shot "05-renderer-background-tap"
if (( opened != 1 )); then
  diagnostics
  finish 1 "After the renderer ended in the background, the notification tap did not reach the new page"
fi
if ! is_playing; then
  diagnostics
  finish 1 "Playback stopped when the renderer ended in the background"
fi
summary "### :white_check_mark: Renderer gone in the background: a notification tap opens Now Playing on the new page"

# ---- Phase 2c: after a force stop, the last session comes back (paused) ---------------------
log "Phase 2c: force-stopping, then opening the app again"
adb shell am force-stop "$PKG"
sleep 2
since="$(device_now)"
adb shell am start -W -n "$PKG/.MainActivity" >/dev/null 2>&1 || true
restored=0
for _ in $(seq 1 20); do
  sleep 1
  if logged_since "$since" CyberJukeService "Restored the last session"; then restored=1; break; fi
done
sleep 3
shot 06-restored
if (( restored != 1 )); then
  diagnostics
  finish 1 "After a force stop, the last session did not come back (no 'Restored the last session')"
fi
if is_playing; then
  finish 1 "The restored session started playing by itself (it must wait for Play)"
fi
log "Restored the last session, paused"
summary "### :white_check_mark: After a force stop the last session comes back, paused"
adb shell cmd media_session dispatch play >/dev/null 2>&1 || true
if wait_playing 20; then
  summary "### :white_check_mark: Play resumes the restored session"
else
  echo "::warning title=Restored session not resumed::'cmd media_session dispatch play' did not start the restored session (the media key may not have reached it)"
  summary "### :warning: Play on the restored session: not verified"
fi

# ---- Phase 2f: a page start that comes after the page listens leaves it hearing the player ---
log "Phase 2f: the first page start held back until the page listens: the page must still hear the player"
adb shell am force-stop "$PKG" >/dev/null 2>&1 || true
sleep 1
since="$(device_now)"
adb shell am start -W -n "$PKG/.MainActivity" --es ci_page_start late >/dev/null 2>&1 || true
sleep 12
adb shell cmd media_session dispatch play >/dev/null 2>&1 || true
wait_playing 15 >/dev/null 2>&1 || true
sleep 3
t="$(adb logcat -d -v brief -T "$since" -s CyberJukeTick:V 2>/dev/null)"
if grep -q "nobody listens" <<<"$t"; then
  diagnostics
  finish 1 "A page start that came after the page listened dropped its listeners: the music played, the page didn't follow"
fi
if grep -q "tick" <<<"$t"; then
  log "After a late page start the page still hears the player"
  summary "### :white_check_mark: A late page start leaves the page hearing the player"
else
  # As in Phase 2c, the media key may not reach the restored session: then nothing played, and nothing is proven.
  echo "::warning title=Late page start not verified::no state tick after the late page start (the play key may not have started it)"
  summary "### :warning: A late page start: not verified"
fi
adb shell cmd media_session dispatch pause >/dev/null 2>&1 || true

# ---- Phase 2d: after a swipe-away stopped the service, a Play key resumes the last session ----
# Paused and swiped away, the service stops (onTaskRemoved); headphones, Bluetooth or a car's Play
# then reach the app only through its media button receiver, which starts the service again: it
# restores the last session and plays it (Media3 playback resumption).
log "Phase 2d: pausing, swiping the app away (its task removed, as Recents does), then a Play key"
adb shell cmd media_session dispatch pause >/dev/null 2>&1 || true
sleep 2
task="$(adb shell am stack list 2>/dev/null | tr -d '\r' | grep "$PKG/" | sed -n 's/.*taskId=\([0-9]*\).*/\1/p' | head -n 1)"
if [[ -z "$task" ]]; then
  diagnostics
  finish 1 "No task of the app in 'am stack list', so the swipe-away could not be done"
fi
adb shell input keyevent KEYCODE_HOME >/dev/null 2>&1 || true
adb shell am stack remove "$task" >/dev/null 2>&1 || true
stopped=0
for _ in $(seq 1 15); do
  sleep 1
  if ! adb shell dumpsys activity services "$PKG" 2>/dev/null | grep -q "PlaybackService"; then stopped=1; break; fi
done
if (( stopped != 1 )); then
  diagnostics
  finish 1 "The playback service did not stop after the swipe-away, so a Play key could not be checked"
fi
adb shell input keyevent KEYCODE_MEDIA_PLAY >/dev/null 2>&1 || true
if wait_playing 25; then
  log "A Play key resumed the last session after the service had stopped"
  summary "### :white_check_mark: After a swipe-away, a Play key (headphones, Bluetooth, a car) resumes the last session"
else
  diagnostics
  finish 1 "After the service stopped, a Play key did not resume the last session (media button receiver / playback resumption)"
fi

# ---- Phase 2e: a Play key with a last session that can't be restored doesn't crash the app ----
# The session file is there but unreadable (an update's stricter check, a damaged file): the service
# a key starts in the foreground then has nothing to play, and must stop cleanly, not be ended by
# Android (ForegroundServiceDidNotStartInTimeException) later on.
log "Phase 2e: opening the app, pausing, swiping it away, damaging the saved session, then a Play key"
adb shell am start -W -n "$PKG/.MainActivity" >/dev/null 2>&1 || true
sleep 5
adb shell cmd media_session dispatch pause >/dev/null 2>&1 || true
sleep 2
task="$(adb shell am stack list 2>/dev/null | tr -d '\r' | grep "$PKG/" | sed -n 's/.*taskId=\([0-9]*\).*/\1/p' | head -n 1)"
[[ -n "$task" ]] || finish 1 "No task of the app in 'am stack list', so the swipe-away could not be done"
adb shell input keyevent KEYCODE_HOME >/dev/null 2>&1 || true
adb shell am stack remove "$task" >/dev/null 2>&1 || true
stopped=0
for _ in $(seq 1 15); do
  sleep 1
  if ! adb shell dumpsys activity services "$PKG" 2>/dev/null | grep -q "PlaybackService"; then stopped=1; break; fi
done
(( stopped == 1 )) || finish 1 "The playback service did not stop after the second swipe-away"
adb shell "echo broken | run-as $PKG sh -c 'cat > no_backup/last-session.json'" >/dev/null 2>&1 || true
adb logcat -b crash -c >/dev/null 2>&1 || true
since="$(device_now)"
adb shell input keyevent KEYCODE_MEDIA_PLAY >/dev/null 2>&1 || true
sleep 15
logged_since "$since" CyberJukeService "PlaybackService created" \
  || finish 1 "The Play key didn't start the service with a damaged last session, so the no-crash check proves nothing"
crash="$(adb logcat -d -b crash 2>/dev/null | grep -E "$PKG|ForegroundService" | head -n 5)"
if [[ -n "$crash" ]]; then
  echo "$crash"
  finish 1 "A Play key with an unrestorable last session crashed the app"
fi
# Still there, it waits to go foreground until Android ends the app (later than this wait).
if adb shell dumpsys activity services "$PKG" 2>/dev/null | grep -q "PlaybackService"; then
  diagnostics
  finish 1 "With an unrestorable last session the service a Play key started is still waiting to go foreground (Android will end the app)"
fi
log "A Play key with an unrestorable last session: no crash"
summary "### :white_check_mark: A Play key with a damaged last session doesn't crash the app"

# ---- Phase 3 (soft): YouTube Music search (MusicPlugin CI hook, debug builds only) ----------
# Annotations only: a bot check, an error or a timeout is a warning, never a failure.
MUSIC_QUERY="${SMOKE_MUSIC_QUERY:-daft punk}"
MUSIC_TIMEOUT="${SMOKE_MUSIC_TIMEOUT:-30}"
music="not verified"
log "Phase 3 (soft): YouTube Music search '$MUSIC_QUERY'"
adb shell am force-stop "$PKG" >/dev/null 2>&1 || true
sleep 2
# adb shell re-parses the command on the device, so quote the query for the remote shell.
adb shell am start -W -n "$PKG/.MainActivity" --es ci_music_search "\"$MUSIC_QUERY\"" >/dev/null 2>&1 || true
music_line=""
for ((i = 1; i <= MUSIC_TIMEOUT; i++)); do
  music_logs="$(adb logcat -d -v brief -s CyberJukeMusic:V 2>/dev/null)"
  music_line="$(grep -E "CI search '.*' (->|failed)" <<<"$music_logs" | tail -n 1)"
  [[ -n "$music_line" ]] && break
  sleep 1
done
music_line="${music_line//$'\r'/}"
music_msg="${music_line#*CyberJukeMusic*: }"
if [[ -z "$music_line" ]]; then
  echo "::warning title=YouTube Music search not verified::No 'CI search' log line within ${MUSIC_TIMEOUT}s (is this a debug build?)"
  summary "### :warning: YouTube Music search: no result within ${MUSIC_TIMEOUT}s"
elif [[ "$music_line" =~ \-\>\ ([0-9]+)\ items ]]; then
  n="${BASH_REMATCH[1]}"
  if ((n > 0)); then
    music="pass ($n items)"
    echo "::notice title=YouTube Music search::$music_msg"
    summary "### :white_check_mark: YouTube Music search: $n items"
  else
    music="0 items"
    echo "::warning title=YouTube Music search returned nothing::$music_msg"
    summary "### :warning: YouTube Music search returned 0 items"
  fi
elif [[ "$music_line" == *BOT_CHECK* ]]; then
  music="bot-check"
  echo "::warning title=YouTube Music search: bot check::$music_msg"
  summary "### :robot: YouTube Music search: bot check (runner IP), not verified"
else
  music="failed"
  echo "::warning title=YouTube Music search failed::$music_msg"
  summary "### :warning: YouTube Music search failed"
  summary "$music_msg"
fi
log "Phase 3: ${music}${music_line:+ ($music_line)}"

# ---- Phase 4 (soft): artist channel resolution + lyrics (MusicPlugin CI hooks) -------------
# Annotations only: ::notice on success, ::warning otherwise; never fails the job.
# Waits for the first `CI <kind> '...' (->|failed)` line of tag CyberJukeMusic; capture, then grep.
ci_hook_line() { # <kind> <timeout>
  local kind="$1" timeout="$2" logs line=""
  for ((i = 1; i <= timeout; i++)); do
    logs="$(adb logcat -d -v brief -s CyberJukeMusic:V 2>/dev/null)"
    line="$(grep -E "CI $kind '.*' (->|failed)" <<<"$logs" | tail -n 1)"
    [[ -n "$line" ]] && break
    sleep 1
  done
  line="${line//$'\r'/}"
  printf '%s' "$line"
}

ARTIST_QUERY="${SMOKE_ARTIST_QUERY:-Queen}"
LYRICS_QUERY="${SMOKE_LYRICS_QUERY:-Queen|Bohemian Rhapsody|354}"
SOFT_TIMEOUT="${SMOKE_SOFT_TIMEOUT:-45}"
artist_res="not verified"
lyrics_res="not verified"
log "Phase 4 (soft): artist '$ARTIST_QUERY', lyrics '$LYRICS_QUERY'"
adb shell am force-stop "$PKG" >/dev/null 2>&1 || true
sleep 2
adb shell am start -W -n "$PKG/.MainActivity" --es ci_artist "\"$ARTIST_QUERY\"" \
  --es ci_lyrics "\"$LYRICS_QUERY\"" >/dev/null 2>&1 || true

artist_line="$(ci_hook_line artist "$SOFT_TIMEOUT")"
artist_msg="${artist_line#*CyberJukeMusic*: }"
if [[ -z "$artist_line" ]]; then
  echo "::warning title=Artist resolution not verified::No 'CI artist' log line within ${SOFT_TIMEOUT}s (is this a debug build?)"
  summary "### :warning: Artist resolution: no result within ${SOFT_TIMEOUT}s"
elif [[ "$artist_line" =~ \-\>\ ([0-9]+)\ candidates ]] && ((BASH_REMATCH[1] > 0)); then
  artist_res="pass (${BASH_REMATCH[1]} candidates)"
  echo "::notice title=Artist resolution::$artist_msg"
  summary "### :white_check_mark: Artist resolution: $artist_msg"
else
  artist_res="failed"
  echo "::warning title=Artist resolution not verified::$artist_msg"
  summary "### :warning: Artist resolution: $artist_msg"
fi
log "Phase 4 artist: ${artist_res}${artist_line:+ ($artist_line)}"

lyrics_line="$(ci_hook_line lyrics "$SOFT_TIMEOUT")"
lyrics_msg="${lyrics_line#*CyberJukeMusic*: }"
if [[ -z "$lyrics_line" ]]; then
  echo "::warning title=Lyrics not verified::No 'CI lyrics' log line within ${SOFT_TIMEOUT}s (is this a debug build?)"
  summary "### :warning: Lyrics: no result within ${SOFT_TIMEOUT}s"
elif [[ "$lyrics_line" == *"-> source="* ]]; then
  lyrics_res="pass"
  echo "::notice title=Lyrics::$lyrics_msg"
  summary "### :white_check_mark: Lyrics: $lyrics_msg"
else
  lyrics_res="failed"
  echo "::warning title=Lyrics not verified::$lyrics_msg"
  summary "### :warning: Lyrics: $lyrics_msg"
fi
log "Phase 4 lyrics: ${lyrics_res}${lyrics_line:+ ($lyrics_line)}"

# ---- Phase 5 (soft): artist page (InnerTube browse, MusicPlugin CI hook) ------------------
# Annotations only: ::notice when the page has songs or releases, ::warning otherwise.
ARTIST_PAGE_ID="${SMOKE_ARTIST_PAGE_ID:-UCEPMVbUzImPl4p8k4LkGevA}"
artist_page_res="not verified"
log "Phase 5 (soft): artist page '$ARTIST_PAGE_ID'"
adb shell am force-stop "$PKG" >/dev/null 2>&1 || true
sleep 2
adb shell am start -W -n "$PKG/.MainActivity" --es ci_artist_page "\"$ARTIST_PAGE_ID\"" >/dev/null 2>&1 || true

page_line="$(ci_hook_line artistPage "$SOFT_TIMEOUT")"
page_msg="${page_line#*CyberJukeMusic*: }"
page_total=0
for k in songs album live ep single; do
  if [[ "$page_line" =~ [[:space:]]$k=([0-9]+) ]]; then page_total=$((page_total + BASH_REMATCH[1])); fi
done
if [[ -z "$page_line" ]]; then
  echo "::warning title=Artist page not verified::No 'CI artistPage' log line within ${SOFT_TIMEOUT}s (is this a debug build?)"
  summary "### :warning: Artist page: no result within ${SOFT_TIMEOUT}s"
elif [[ "$page_line" == *"' -> "* ]] && ((page_total > 0)); then
  artist_page_res="pass"
  echo "::notice title=Artist page::$page_msg"
  summary "### :white_check_mark: Artist page: $page_msg"
else
  artist_page_res="failed"
  echo "::warning title=Artist page not verified::$page_msg"
  summary "### :warning: Artist page: $page_msg"
fi
log "Phase 5 artist page: ${artist_page_res}${page_line:+ ($page_line)}"

# ---- Phase 6 (soft): song radio (InnerTube next, MusicPlugin CI hook) --------------------
# Annotations only: ::notice when the radio has songs, ::warning otherwise.
RADIO_ID="${SMOKE_RADIO_ID:-fJ9rUzIMcZQ}"
radio_res="not verified"
log "Phase 6 (soft): radio '$RADIO_ID'"
adb shell am force-stop "$PKG" >/dev/null 2>&1 || true
sleep 2
adb shell am start -W -n "$PKG/.MainActivity" --es ci_radio "\"$RADIO_ID\"" >/dev/null 2>&1 || true

radio_line="$(ci_hook_line radio "$SOFT_TIMEOUT")"
radio_msg="${radio_line#*CyberJukeMusic*: }"
if [[ -z "$radio_line" ]]; then
  echo "::warning title=Radio not verified::No 'CI radio' log line within ${SOFT_TIMEOUT}s (is this a debug build?)"
  summary "### :warning: Radio: no result within ${SOFT_TIMEOUT}s"
elif [[ "$radio_line" =~ items=([1-9][0-9]*) ]]; then
  radio_res="pass"
  echo "::notice title=Radio::$radio_msg"
  summary "### :white_check_mark: Radio: $radio_msg"
else
  radio_res="failed"
  echo "::warning title=Radio not verified::$radio_msg"
  summary "### :warning: Radio: $radio_msg"
fi
log "Phase 6 radio: ${radio_res}${radio_line:+ ($radio_line)}"

# ---- Phase 7 (hard, debug builds): every themed widget layout loads ---------------------
# scripts/ci-widgets.sh (also run on Android 10 and 11 by widgets-old-android.yml).
log "Phase 7: widget layouts in every theme"
if widgets="$(bash "$(dirname "$0")/ci-widgets.sh" "$LOGS/widget-layouts.txt")"; then
  log "Widget layouts: $widgets loaded"
  summary "### :white_check_mark: Widget layouts: $widgets loaded in every theme"
else
  finish 1 "Widget layouts didn't all load: $widgets (logs/widget-layouts.txt)"
fi

finish 0 "Pipeline: PLAYING and still PLAYING after ${BACKGROUND_WAIT}s in the background. Bridge: ok. Background ticks: ${ticker}. Live YouTube: ${live}. YouTube Music search: ${music}. Artist: ${artist_res}. Lyrics: ${lyrics_res}. Artist page: ${artist_page_res}. Radio: ${radio_res}. Widget layouts: ok"
