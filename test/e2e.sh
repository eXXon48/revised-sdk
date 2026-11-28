#!/bin/sh
# End-to-end check: new -> lint -> build (app and skin) -> preview up/eval/shot/down.
# Needs a container engine, the image (`revised-sdk setup`) and Opera in the volume.
# Running this script means accepting the Opera 12.10 EULA on this machine
# (it passes --accept-opera-license to `preview up`).
# Usage: REVISED_SDK=/path/to/revised-sdk sh test/e2e.sh   (default: revised-sdk on PATH)
# Stock leg (`preview up --stock`): set REVISED_BASELINE to an extracted stock rootfs (POSIX file
# system); its screenshots home.png, settings.png, ent.png, list.png, fm.png, usb.png, set-clock.png, skin-home.png go to REVISED_SHOTS (default: a temp dir
# that is removed). REVISED_ENGINE = the engine binary used to inspect the container (podman).
sdk=${REVISED_SDK:-revised-sdk}
tmp=$(mktemp -d) || exit 2
step=start
cleanup() {
  rc=$?
  (cd "$tmp" && "$sdk" preview down >/dev/null 2>&1)
  rm -rf "$tmp"
  [ $rc -eq 0 ] || echo "e2e FAILED at step: $step" >&2
  exit $rc
}
trap cleanup EXIT
trap 'exit 130' INT TERM
cd "$tmp" || exit 2

run() { step=$1; shift; out=$("$@") || { echo "$out" >&2; exit 1; }; }
has() { echo "$out" | grep -Eq "$1" || { echo "$out" >&2; exit 1; }; }

run new "$sdk" new app e2e
cd e2e || exit 2
run lint "$sdk" lint --json;  has '"ok": *true'
run build "$sdk" build --json; has '"ok": *true'
step=build-artifact; ls dist/*.rvp >/dev/null || exit 1
run new-skin "$sdk" -C "$tmp" new skin e2e-skin
run lint-skin "$sdk" -C "$tmp/e2e-skin" lint --json; has '"ok": *true'
run build-skin "$sdk" -C "$tmp/e2e-skin" build --json; has '"ok": *true'
step=build-skin-artifact; ls "$tmp"/e2e-skin/dist/e2e-skin-0.1.0.rvp >/dev/null || exit 1
run preview-up "$sdk" preview up --accept-opera-license --json; has '"ok": *true'
run eval-api "$sdk" preview eval 'RevisedHMI.apiVersion' --json; has '"result": *"1"'
# a browser left open on :8750 could answer too: require the container Opera (X11)
run eval-ua "$sdk" preview eval 'navigator.userAgent' --json; has 'X11'
run shot "$sdk" preview shot s.png --json; has '"ok": *true'
step=shot-png
[ "$(od -An -tx1 -N8 s.png | tr -d ' \n')" = 89504e470d0a1a0a ] || exit 1
[ "$(od -An -tu1 -j16 -N8 s.png | tr -s ' ' | sed 's/^ //')" = "0 0 3 32 0 0 1 224" ] || exit 1
run preview-down "$sdk" preview down --json; has '"ok": *true'

# poll an eval until its JSON result matches (the stock GUI draws asynchronously)
until_eval() {
  step=$1; i=0; max=${4:-20}
  while [ $i -lt "$max" ]; do
    out=$("$sdk" preview eval "$2" --json) && echo "$out" | grep -Eq "$3" && return 0
    i=$((i+1)); sleep 0.5
  done
  echo "$out" >&2; exit 1
}

if [ -z "${REVISED_BASELINE:-}" ]; then
  echo "stock leg skipped: REVISED_BASELINE is not set"
else
  engine=${REVISED_ENGINE:-podman}
  shots=${REVISED_SHOTS:-$tmp/shots}
  mkdir -p "$shots" "$tmp/empty"
  step=stock-missing-gui
  out=$("$sdk" preview up --accept-opera-license --stock "$tmp/empty" --json) && { echo "$out" >&2; exit 1; }
  has 'no /jci/gui/index.html in the baseline'
  run stock-up "$sdk" preview up --accept-opera-license --stock "$REVISED_BASELINE" --json; has '"ok": *true'
  # the copy lives in the container: a file left behind by this run must not survive the next `up`
  step=stock-mark; "$engine" exec revised-sdk-preview touch /jci/gui/left-by-last-run || exit 1
  run stock-up-again "$sdk" preview up --accept-opera-license --stock "$REVISED_BASELINE" --json; has '"ok": *true'
  step=stock-fresh-copy; "$engine" exec revised-sdk-preview test ! -e /jci/gui/left-by-last-run || exit 1
  run stock-home "$sdk" preview eval 'framework.getCurrCtxtId()' --json; has '"result": *"HomeScreen"'
  run shot-home "$sdk" preview shot home.png --json; has '"ok": *true'
  # navigation: the GUI's own events go through the stub routes (`send`); `press` is the knob Back
  # key or the status-bar Home button. Each step asserts the context id the screen ends up in.
  ctx='framework.getCurrCtxtId()'
  send() { run "$1" "$sdk" preview eval "framework.sendEventToMmui(\"$2\", \"$3\"${4:+, $4})" --json; }
  # the text is on screen (innerText skips hidden elements; a station name in a closed list does not count)
  see() { until_eval "$1" "/$2/.test(document.body.innerText)" '"result": *"true"'; }
  # a key sent while the new screen is still drawing is lost: resend while the context has not moved
  press() {
    step=$1; n=0
    while [ $n -lt 4 ]; do
      out=$("$sdk" preview key "$2" --json) || { echo "$out" >&2; exit 1; }
      j=0
      while [ $j -lt 6 ]; do
        out=$("$sdk" preview eval "$ctx" --json) && echo "$out" | grep -Eq "\"result\": *\"$3\"" && return 0
        j=$((j+1)); sleep 0.5
      done
      n=$((n+1))
    done
    echo "key $2 did not lead to context $3: $out" >&2; exit 1
  }
  send sel-apps system SelectApplications
  until_eval apps "$ctx" '"result": *"Applications"'
  press back-home back HomeScreen
  send sel-ent system SelectEntertainmentMenu
  until_eval ent "$ctx" '"result": *"Entertainment"'
  see ent-drawn "Entertainment"
  run shot-ent "$sdk" preview shot ent.png --json; has '"ok": *true'
  # FM: now playing, the station list, a station is selected, Back to now playing
  send sel-fm system SelectRadioFM
  until_eval fm "$ctx" '"result": *"NowPlaying"'
  see fm-station '88\.1\s+Harbor FM'
  run ctx-list "$sdk" preview ctx fmradio StationList --json; has '"ok": *true'
  until_eval list "$ctx" '"result": *"StationList"'
  see list-drawn "Northline Radio"
  run shot-list "$sdk" preview shot list.png --json; has '"ok": *true'
  send sel-station fmradio SelectStationName '{payload: {FMStationData: {FMFrequency: 94.7}}}'
  press back-fm back NowPlaying
  see fm-tuned '94\.7\s+Coastal Jazz'
  run shot-fm "$sdk" preview shot fm.png --json; has '"ok": *true'
  # USB: now playing, the track list, a track plays, Home
  send sel-usb system SelectUSBA
  until_eval usb "$ctx" '"result": *"NowPlaying"'
  see usb-device "Morning Static"
  send browse-songs usbaudio BrowseSongs
  until_eval songs "$ctx" '"result": *"Songs"'
  see songs-drawn "Slow Lanterns"
  send play-song usbaudio PlaySongIndex '{payload: {filter: 6, objectId: 2}}'
  until_eval track "$ctx" '"result": *"NowPlaying"'
  see track-title "Glass Avenue"
  run shot-usb "$sdk" preview shot usb.png --json; has '"ok": *true'
  press key-home home HomeScreen
  # Settings: the Display tab, the Clock tab, Back to Home
  send sel-set system SelectSettings
  until_eval set "$ctx" '"result": *"DisplayTab"'
  see set-drawn "Brightness"
  run shot-set "$sdk" preview shot settings.png --json; has '"ok": *true'
  send tab-clock common Global.IntentSettingsTab '{payload: {settingsTab: "Clock"}}'
  until_eval clock "$ctx" '"result": *"ClockTab"'
  sleep 1  # the tab bar is redrawn after the context changes; a shot taken now shows the old tab
  run shot-clock "$sdk" preview shot set-clock.png --json; has '"ok": *true'
  press back-from-clock back HomeScreen
  # the station list again, for the restart check below
  run ctx-list-again "$sdk" preview ctx fmradio StationList --json; has '"ok": *true'
  see list-again "Harbor FM"
  # restart: a new Opera process, the same screen (the station list) comes back from the stub
  opera_pids() { "$engine" exec revised-sdk-preview sh /opt/revised/preview/opera.sh pids; }
  step=restart-pid; before=$(opera_pids)
  run restart "$sdk" preview restart --json; has '"ok": *true'
  step=restart-new-process; after=$(opera_pids)
  [ -n "$after" ] && [ "$after" != "$before" ] || { echo "Opera pids: $before -> $after" >&2; exit 1; }
  until_eval restart-screen 'document.body.innerHTML.indexOf("Harbor FM") >= 0' '"result": *"true"' 90  # a new Opera needs about 20 s to draw the GUI
  step=ctx-bad-id
  out=$("$sdk" preview ctx fmradio ../x --json) && { echo "$out" >&2; exit 1; }
  has 'letters, digits or _'
  cp home.png settings.png ent.png list.png fm.png usb.png set-clock.png "$shots"/ || exit 1
  # the skin template against the real stock files: its diff applies, and preview installs both changes
  cd "$tmp/e2e-skin" || exit 2
  run skin-baseline "$sdk" baseline check "$REVISED_BASELINE" --json; has '"ok": *true'
  run skin-lint-stock "$sdk" lint --json; has '"ok": *true'
  step=skin-lint-applied; echo "$out" | grep -q no-baseline && { echo "$out" >&2; exit 1; }
  run skin-up "$sdk" preview up --accept-opera-license --stock --json; has '"ok": *true'
  step=skin-png
  want=$(md5sum skin/background.png | cut -d' ' -f1)
  got=$("$engine" exec revised-sdk-preview md5sum /jci/gui/common/images/background.png | cut -d' ' -f1)
  [ -n "$want" ] && [ "$got" = "$want" ] || { echo "background.png md5 $got, want $want" >&2; exit 1; }
  step=skin-css; "$engine" exec revised-sdk-preview grep -q 'color: #E0E0E0;' /jci/gui/common/controls/List2/css/List2Ctrl.css || exit 1
  run skin-home "$sdk" preview eval 'framework.getCurrCtxtId()' --json; has '"result": *"HomeScreen"'
  run shot-skin-home "$sdk" preview shot skin-home.png --json; has '"ok": *true'
  cp skin-home.png "$shots"/ || exit 1
  # restart rebuilds and reinstalls: a changed project PNG reaches the container
  step=skin-edit; printf 'changed' >> skin/background.png
  run skin-restart "$sdk" preview restart --json; has '"ok": *true'
  step=skin-restart-png
  want=$(md5sum skin/background.png | cut -d' ' -f1)
  got=$("$engine" exec revised-sdk-preview md5sum /jci/gui/common/images/background.png | cut -d' ' -f1)
  [ -n "$want" ] && [ "$got" = "$want" ] || { echo "background.png md5 $got, want $want" >&2; exit 1; }
  run stock-down "$sdk" preview down --json; has '"ok": *true'
  echo "stock leg: screenshots in $shots"
fi
echo "e2e PASS"
