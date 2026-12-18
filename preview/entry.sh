#!/bin/sh
# Container entrypoint of `revised-sdk preview up` (fake unit; DEV ONLY).
# env: RVP = the built package inside the container (/work/dist/<name>-<version>.rvp)
#      VNC=1: live view of the screen (x11vnc on :5900, no password; the host publishes it on loopback)
#      STOCK=1: run the stock GUI from the baseline mounted read-only at /stock, with stub sockets
# Order matters: the HMI SDK reads its registry at page load, so the package is installed
# before Opera starts.
set -u
trap "exit 0" TERM INT   # PID 1: without this `docker rm -f` waits 10 s for SIGKILL
P=/opt/revised/preview
SIM=/sim
mkdir -p $SIM/tmp/revised-push $SIM/cmu-re/store /data/integration /web/data_persist /tmp/operaprofile

# Developer mode + a linked account, seeded directly (a fake unit has no pairing server).
: > $SIM/devmode
printf '{"token":"preview","name":"sdk-preview"}' > $SIM/cmu-re/store/account.json
cp $P/stub/pubkey.minisign $SIM/cmu-re/store/pubkey.minisign
: > $SIM/test-stock.paths

# One web root for the page, the injector, the registry and the package jails.
if [ "${STOCK:-0}" = 1 ]; then
  if [ ! -f /stock/jci/gui/index.html ]; then
    echo "[preview] no /jci/gui/index.html in the baseline" >&2
    exit 3
  fi
  # a copy in this container's writable layer: packages change it, the baseline stays untouched,
  # and the next `preview up` (a new container) starts from a fresh copy
  mkdir -p /jci && cp -a /stock/jci/gui /jci/gui
  # the daemon accepts a change to a stock file only over the published stock md5
  grep -h '  /jci/gui/' /opt/revised/baseline/*.md5 > $SIM/stock.md5
  ln -sfn /jci /web/jci
  node $P/stock/stub.js &
else
  ln -sfn $P/stub/jci /web/jci
fi
ln -sfn $P/stub/preview /web/preview
ln -sfn /data /web/data
ln -sfn $SIM /web/sim
ln -sfn $SIM/cmu-re /web/data_persist/cmu-re
cp $P/stub/data/integration/developer_mode_GuiConfig.js /data/integration/
# the daemon relays the ctl FIFO (eval, keys) only while cmu-re-dev-bridge is installed; the stub
# injector evals by itself, so an empty jail file stands in for the package
mkdir -p $SIM/cmu-re/pkg/cmu-re-dev-bridge/ui && : > $SIM/cmu-re/pkg/cmu-re-dev-bridge/ui/bridge.js
# the store itself is installed on every unit: record it, so packages that depend on it install
mkdir -p $SIM/cmu-re/pkg/.state/installed
cp /opt/revised/store/cmu-re-store.core $SIM/cmu-re/pkg/.state/installed/
mkdir -p $SIM/cmu-re/pkg/cmu-re-store/ui && echo "preview record" > $SIM/cmu-re/pkg/cmu-re-store/ui/record.txt
SV=$(cat /opt/revised/store/cmu-re-store.version)
printf '{"packages":[{"name":"cmu-re-store","version":"%s","depends":"","conflicts":"","overrides":[],"captured":[]}],"pending":null}' \
  "$SV" > $SIM/cmu-re/pkg/.state/installed.json

# The daemon asks the api to confirm every unsigned install: api-stub.js stands in for it.
# --log-frames on: `preview eval` reads the replies from the daemon log.
node $P/api-stub.js &
revised-daemon --test-root $SIM --listen 0.0.0.0:2777 --ctl /tmp/rvp-ctl --wlan eth0 --catalog http://127.0.0.1:8770/v1 --log-frames on &
ROOT=/web CATALOG=/nonexistent node /opt/revised/sim/serve.js &

# install-push of the built package (install.sh is also what `preview restart` runs)
sh $P/install.sh "$RVP" || exit 3

# The X screen has the unit's size. Opera 12.10 ignores -kioskmode and -fullscreen on Linux, so a
# minimal window manager runs and opera.sh switches Opera to fullscreen once its window shows.
Xvfb :99 -screen 0 800x480x24 -nolisten tcp &
(sleep 1; DISPLAY=:99 matchbox-window-manager -use_titlebar no -use_cursor no) &
if [ "${VNC:-0}" = 1 ]; then
  # no -viewonly: mouse and keyboard reach Opera
  (sleep 1; x11vnc -display :99 -forever -shared -nopw -rfbport 5900 -quiet) &
fi
if [ "${START_OPERA:-1}" = 1 ]; then
  # START_OPERA=1 means the developer accepted Opera's license on the command line
  # (`preview up --accept-opera-license`); this only records it in the throwaway profile.
  # Update checks and the first-run welcome tab are off: they reach opera.com, and the dialogs they
  # raise would cover the HMI. Show Menu=1: fullscreen hides the classic menu bar, which opera.sh
  # also uses to enter fullscreen, but not the default menu button.
  cat > /tmp/operaprofile/operaprefs.ini <<'EOF'
[State]
Accept License=1
Country Check=0

[User Prefs]
Show Menu=1
Check For New Opera=0
Disable Opera Package AutoUpdate=1
Enable Usage Statistics=0

[Auto Update]
Level Of Update Automation=0

[Security Prefs]
SSL Autoupdate=0

[Install]
Newest Used Version=12.10.1652
First Used Version=12.10.1652
EOF
  sleep 1
  sh $P/opera.sh start
fi
wait
