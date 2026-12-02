#!/bin/sh
# End-to-end check: new -> lint -> build (app and skin) -> preview up/eval/shot/down.
# Needs a container engine, the image (`revised-sdk setup`) and Opera in the volume.
# Running this script means accepting the Opera 12.10 EULA on this machine
# (it passes --accept-opera-license to `preview up`).
# Usage: REVISED_SDK=/path/to/revised-sdk sh test/e2e.sh   (default: revised-sdk on PATH)
# Stock leg (`preview up --stock`): set REVISED_BASELINE to an extracted stock rootfs (POSIX file
# system); its screenshots home.png, settings.png, ent.png, list.png, fm.png, usb.png, set-clock.png, skin-home.png go to REVISED_SHOTS (default: a temp dir
# that is removed). REVISED_SKIN = a skin project directory: the same navigation then runs on it (copied to a
# temp dir) and its shots are saved as ref-*.png. REVISED_ENGINE = the engine binary used to inspect the container (podman).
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
# a relative skin path is resolved before the script changes directory
if [ -n "${REVISED_SKIN:-}" ]; then
  REVISED_SKIN=$(cd "$REVISED_SKIN" 2>/dev/null && pwd) || { echo "REVISED_SKIN is not a directory" >&2; exit 2; }
fi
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

# Navigation walk, run once on the plain stock GUI and once on a skin project (REVISED_SKIN).
# Input: the Home drum and Back/Home go by knob keys, each step asserting where focus or the
# context id ends up; the screens below Home are reached with the GUI's own events (`send`),
# because where the focus starts after a context change is not known to this script. Inside a list,
# the walk reads the focused row from its `focus` class.
# `walk <prefix>` saves its shots as <prefix>ent.png, <prefix>fm.png and so on in the current directory.
ctx='framework.getCurrCtxtId()'
hl='(function(){var n=document.querySelectorAll("[class*=Highlight]");for(var i=0;i<n.length;i++){if(/Visible/.test(n[i].className))return n[i].className}return "none"})()'
send() { run "$1" "$sdk" preview eval "framework.sendEventToMmui(\"$2\", \"$3\"${4:+, $4})" --json; }
# the text is on screen (innerText skips hidden elements; a station name in a closed list does not count)
see() { until_eval "$1" "/$2/.test(document.body.innerText)" '"result": *"true"'; }
# a visible .button.active whose text is $1 (a setting's current value)
fmt_active() { printf '(function(){var b=document.querySelectorAll(".button.active");for(var i=0;i<b.length;i++)if(b[i].offsetWidth>0&&b[i].innerText=="%s")return true;return false})()' "$1"; }
# press <step> <key> <js> <wanted>: send a knob key, wait until <js> evaluates to <wanted>. A key sent
# while the new screen is still drawing is lost, so the key is sent again while the value has not moved.
# A resend can apply a key twice (left, right and enter are not idempotent) if the first one was only
# slow; the callers assert an exact value (one drum item, one context id), so a double step fails the run.
press() {
  step=$1; n=0
  while [ $n -lt 4 ]; do
    out=$("$sdk" preview key "$2" --json) || { echo "$out" >&2; exit 1; }
    j=0
    while [ $j -lt 6 ]; do
      out=$("$sdk" preview eval "$3" --json) && echo "$out" | grep -Eq "\"result\": *\"$4\"" && return 0
      j=$((j+1)); sleep 0.5
    done
    n=$((n+1))
  done
  echo "key $2 did not give $4 (last answer: $out)" >&2; exit 1
}
# The focused row of the visible list: its position among the visible .ListItem rows (the stock List2 control puts the class "focus" on
# the row that holds the knob focus), -1 when no visible row has it. The stock GUI decides where the focus starts after a screen change,
# so the knob steps below compare with the position read just before them and never assume a start row.
focus_idx='(function(){var l=document.querySelectorAll(".ListItem"),n=0;for(var i=0;i<l.length;i++){if(l[i].offsetWidth<=0)continue;if(/(^| )focus( |$)/.test(l[i].className))return n;n++}return -1})()'
# the Home drum starts on Communication; left and right move it one item
home_focus() { until_eval "$1" "$hl" '"result": *"MainMenuCtrl'"$2"'Highlight Visible"'; }
walk() {
  p=$1
  shot() { run "shot-$1" "$sdk" preview shot "$p$1.png" --json; has '"ok": *true'; }
  # Home -> Applications by the knob, Back
  home_focus home-focus Com
  press drum-ent left "$hl" 'MainMenuCtrlEntHighlight Visible'
  press drum-app left "$hl" 'MainMenuCtrlAppHighlight Visible'
  press enter-apps enter "$ctx" Applications
  press back-home back "$ctx" HomeScreen
  # Home -> Entertainment by the knob
  home_focus home-focus-again Com
  press drum-ent-again left "$hl" 'MainMenuCtrlEntHighlight Visible'
  # the Entertainment tile opens the active source (FM), as in the car; the source menu is opened by event
  press enter-ent enter "$ctx" NowPlaying
  see ent-fm '88\.1\s+Harbor FM'
  send sel-ent system SelectEntertainmentMenu
  until_eval ent "$ctx" '"result": *"Entertainment"'
  see ent-drawn "Entertainment"
  shot ent
  # FM: now playing, the station list, a station is selected, Back to now playing
  send sel-fm system SelectRadioFM
  until_eval fm "$ctx" '"result": *"NowPlaying"'
  see fm-station '88\.1\s+Harbor FM'
  run ctx-list "$sdk" preview ctx fmradio StationList --json; has '"ok": *true'
  until_eval list "$ctx" '"result": *"StationList"'
  see list-drawn "Northline Radio"
  shot list
  send sel-station fmradio SelectStationName '{payload: {FMStationData: {FMFrequency: 94.7}}}'
  press back-fm back "$ctx" NowPlaying
  see fm-tuned '94\.7\s+Coastal Jazz'
  shot fm
  # USB: now playing, the track list, a track plays, Home
  send sel-usb system SelectUSBA
  see usb-device "Morning Static"
  send browse-songs usbaudio BrowseSongs
  until_eval songs "$ctx" '"result": *"Songs"'
  see songs-drawn "Slow Lanterns"
  send play-song usbaudio PlaySongIndex '{payload: {filter: 6, objectId: 2}}'
  until_eval track "$ctx" '"result": *"NowPlaying"'
  see track-title "Glass Avenue"
  shot usb
  press key-home home "$ctx" HomeScreen
  # Home -> Settings by the knob, then the Clock tab, Back to Home
  home_focus home-focus-set Com
  press drum-nav right "$hl" 'MainMenuCtrlNavHighlight Visible'
  press drum-set right "$hl" 'MainMenuCtrlSetHighlight Visible'
  press enter-set enter "$ctx" DisplayTab
  # the Display tab values from the snapshot are on screen. Each slider is found by its own label
  # and read as fill width / track width (so a skin's geometry does not matter): brightness 5 of
  # -5..5 fills the track (1.0), contrast -1 fills 0.4. The Auto button must be the active one.
  until_eval set-values '(function(){function r(l){var it=document.querySelectorAll(".ListItem");for(var i=0;i<it.length;i++){if(it[i].innerText.indexOf(l)==0){var f=it[i].querySelector(".List2CtrlSliderCtrlFill"),t=it[i].querySelector(".List2CtrlSliderCtrl");if(f&&t&&t.offsetWidth>0)return f.offsetWidth/t.offsetWidth}}return -1}var a=0,k=document.querySelectorAll(".button.active");for(var j=0;j<k.length;j++)if(k[j].offsetWidth>0&&k[j].innerText=="Auto")a=1;return !!(a&&Math.abs(r("Brightness")-1)<0.02&&Math.abs(r("Contrast")-0.4)<0.02)})()' '"result": *"true"'
  shot settings
  # the knob moves the focus inside a list: down puts it on a row of the Display list, up moves it away from that row again. Each step
  # asserts the focused row itself, not that the key was accepted.
  step=knob-focus-read; out=$("$sdk" preview eval "$focus_idx" --json) || { echo "$out" >&2; exit 1; }
  f0=$(echo "$out" | sed -n 's/.*"result": *"\{0,1\}\(-\{0,1\}[0-9]*\)"\{0,1\}[,} ].*/\1/p'); [ -n "$f0" ] || { echo "$out" >&2; exit 1; }
  press knob-focus-down down "(function(){var i=$focus_idx;return i>=0&&i!==$f0})()" true
  out=$("$sdk" preview eval "$focus_idx" --json) || { echo "$out" >&2; exit 1; }
  f1=$(echo "$out" | sed -n 's/.*"result": *"\{0,1\}\([0-9]*\)"\{0,1\}[,} ].*/\1/p'); [ -n "$f1" ] || { echo "$out" >&2; exit 1; }
  press knob-focus-up up "(function(){return $focus_idx!==$f1})()" true
  send tab-clock common Global.IntentSettingsTab '{payload: {settingsTab: "Clock"}}'
  until_eval clock "$ctx" '"result": *"ClockTab"'
  # the snapshot uses the 24 h format: its button is marked active once the setting has arrived
  until_eval clock-format "$(fmt_active 24h)" '"result": *"true"'
  # a change is kept: switch to 12h, leave the tab and come back, 12h is still the active button
  send set-12h syssettings SetTimeFormat '{payload: {formatTime: "hrs12"}}'
  until_eval clock-12h "$(fmt_active 12h)" '"result": *"true"'
  send tab-display common Global.IntentSettingsTab '{payload: {settingsTab: "Display"}}'
  until_eval to-display "$ctx" '"result": *"DisplayTab"'
  send tab-clock-again common Global.IntentSettingsTab '{payload: {settingsTab: "Clock"}}'
  until_eval clock-again "$ctx" '"result": *"ClockTab"'
  until_eval clock-12h-kept "$(fmt_active 12h)" '"result": *"true"'
  shot set-clock
  press back-from-clock back "$ctx" HomeScreen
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
  walk ''
  # the station list again, for the restart check below
  run ctx-list-again "$sdk" preview ctx fmradio StationList --json; has '"ok": *true'
  see list-again "Harbor FM"
  # restart: a new Opera process, the same screen (the station list) comes back from the stub
  opera_pids() { "$engine" exec revised-sdk-preview sh /opt/revised/preview/opera.sh pids; }
  step=restart-pid; before=$(opera_pids)
  run restart "$sdk" preview restart --json; has '"ok": *true'
  step=restart-new-process; after=$(opera_pids)
  [ -n "$after" ] && [ "$after" != "$before" ] || { echo "Opera pids: $before -> $after" >&2; exit 1; }
  until_eval restart-screen 'framework.getCurrCtxtId() == "StationList" && /Northline Radio/.test(document.body.innerText)' '"result": *"true"' 90  # a new Opera needs about 20 s to draw the GUI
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
  want=$(md5sum skin/common/images/background.png | cut -d' ' -f1)
  got=$("$engine" exec revised-sdk-preview md5sum /jci/gui/common/images/background.png | cut -d' ' -f1)
  [ -n "$want" ] && [ "$got" = "$want" ] || { echo "background.png md5 $got, want $want" >&2; exit 1; }
  step=skin-css; "$engine" exec revised-sdk-preview grep -q 'color: #E0E0E0;' /jci/gui/common/controls/List2/css/List2Ctrl.css || exit 1
  run skin-home "$sdk" preview eval 'framework.getCurrCtxtId()' --json; has '"result": *"HomeScreen"'
  run shot-skin-home "$sdk" preview shot skin-home.png --json; has '"ok": *true'
  cp skin-home.png "$shots"/ || exit 1
  # restart rebuilds and reinstalls: a changed project PNG reaches the container
  step=skin-edit; printf 'changed' >> skin/common/images/background.png
  run skin-restart "$sdk" preview restart --json; has '"ok": *true'
  step=skin-restart-png
  want=$(md5sum skin/common/images/background.png | cut -d' ' -f1)
  got=$("$engine" exec revised-sdk-preview md5sum /jci/gui/common/images/background.png | cut -d' ' -f1)
  [ -n "$want" ] && [ "$got" = "$want" ] || { echo "background.png md5 $got, want $want" >&2; exit 1; }
  step=skin-restart-css; "$engine" exec revised-sdk-preview grep -q 'color: #E0E0E0;' /jci/gui/common/controls/List2/css/List2Ctrl.css || exit 1
  if [ -n "${REVISED_SKIN:-}" ]; then
    # the same walk on a reference skin project (a copy: the original is never touched)
    cp -r "$REVISED_SKIN" "$tmp/ref-skin" && cd "$tmp/ref-skin" || exit 2
    run ref-up "$sdk" preview up --accept-opera-license --stock "$REVISED_BASELINE" --json; has '"ok": *true'
    until_eval ref-home "$ctx" '"result": *"HomeScreen"'
    walk ref-
    cp ref-ent.png ref-list.png ref-fm.png ref-usb.png ref-settings.png ref-set-clock.png "$shots"/ || exit 1
  fi
  run stock-down "$sdk" preview down --json; has '"ok": *true'
  echo "stock leg: screenshots in $shots"
fi
echo "e2e PASS"
