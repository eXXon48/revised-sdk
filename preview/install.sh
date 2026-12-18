#!/bin/sh
# install-push of one package into the fake unit: entry.sh at start, `revised-sdk preview restart` later.
# usage: install.sh <package.rvp> [<installed name>]
# With a name, an installed copy is removed first: the daemon refuses the same version twice.
# Copies the package into the push dir, asks the daemon, deletes the copy either way.
P=/opt/revised/preview
SIM=/sim
RVP=$1
NAME=${2:-}
mkdir -p $SIM/tmp/revised-push
f=$SIM/tmp/revised-push/$(basename "$RVP")
cp "$RVP" "$f" || exit 3
if [ -n "$NAME" ]; then
  node $P/wsclient.js 2777 "{\"control\":\"store\",\"action\":\"uninstall\",\"value\":{\"name\":\"$NAME\"}}" '"op":"uninstall"' > /dev/null 2>&1
fi
i=0; r=
while [ $i -lt 30 ]; do
  r=$(node $P/wsclient.js 2777 "{\"control\":\"store\",\"action\":\"install-push\",\"value\":{\"path\":\"$f\"}}" '"op":"install-push"' 2>&1) && break
  i=$((i+1)); sleep 0.5
done
rm -f "$f"
case "$r" in
  *'"ok":true'*) echo "[preview] installed $(basename "$RVP")" ;;
  *)
    echo "[preview] install-push failed: $r" >&2
    [ -n "$NAME" ] && echo "[preview] the previous copy of $NAME was removed first: the preview now has no $NAME package and may show a stale page. Fix the error and run preview restart again." >&2
    exit 3 ;;
esac
