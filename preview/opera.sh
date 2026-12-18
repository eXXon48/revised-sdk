#!/bin/sh
# Opera of the preview container: `opera.sh start` (from entry.sh) and `opera.sh restart`
# (`revised-sdk preview restart`). A restart is a new Opera process with an empty image cache;
# the stub keeps its state and the shown screen, and the GUI reconnects to it. It never reloads the page.
# The container has no pkill or ps: processes are found through /proc.
STUBLOG=/tmp/preview-stub.log
PROFILE=/tmp/operaprofile

opera_pids() {
  for d in /proc/[0-9]*; do
    case $(tr '\0' ' ' < "$d/cmdline" 2>/dev/null) in
      */opera/*) echo "${d#/proc/}" ;;
    esac
  done
}

start() {
  out=/proc/1/fd/1
  [ -w "$out" ] || out=/dev/null
  DISPLAY=:99 OPERA_PERSONALDIR=$PROFILE setsid /opera/*/opera -nosession \
    http://127.0.0.1:8750/jci/gui/index.html < /dev/null >> "$out" 2>&1 &
  # Opera's fullscreen: no tab, address or status bar. F11 sent through xdotool has no effect on
  # Opera 12.10, so this opens View > Full Screen from the keyboard (Alt+V, F) in the classic menu
  # bar. Opera ignores the menu while it is still starting. setsid keeps this running after
  # `opera.sh restart` returns.
  setsid sh -c '
    export DISPLAY=:99
    xdotool search --sync --onlyvisible --name " - Opera\$" > /dev/null
    sleep 5
    xdotool key alt+v sleep 0.2 key f
  ' < /dev/null > /dev/null 2>&1 &
}

mmui_opens() { grep -c '"dir":"open","sock":"mmui"' "$STUBLOG" 2>/dev/null || true; }

restart() {
  before=$(mmui_opens)
  pids=$(opera_pids)
  [ -n "$pids" ] && kill $pids 2>/dev/null
  i=0
  while [ -n "$(opera_pids)" ] && [ $i -lt 25 ]; do sleep 0.2; i=$((i + 1)); done
  pids=$(opera_pids)
  [ -n "$pids" ] && kill -9 $pids 2>/dev/null
  # the image cache; operaprefs.ini (the accepted license) stays
  rm -rf "$PROFILE/cache" "$PROFILE/opcache"
  start
  i=0
  while [ $i -lt 100 ]; do
    if [ -f "$STUBLOG" ]; then
      [ "$(mmui_opens)" -gt "${before:-0}" ] && exit 0
    elif [ $i -ge 15 ]; then
      exit 0   # no stock stub: nothing to reconnect to, Opera had 3 s to start
    fi
    sleep 0.2; i=$((i + 1))
  done
  echo "Opera did not reconnect to the stub within 20 s" >&2
  exit 1
}

case "${1:-}" in
  start) start ;;
  restart) restart ;;
  pids) opera_pids ;;
  *) echo "usage: opera.sh start|restart|pids" >&2; exit 2 ;;
esac
