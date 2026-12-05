#!/usr/bin/env bash
# Stops the demo servers started by demo-up.sh.
STATE="${TMPDIR:-/tmp}/jgd-demo"
for n in api web; do
  [ -f "$STATE/$n.pid" ] && kill "$(cat "$STATE/$n.pid")" 2>/dev/null || true
  rm -f "$STATE/$n.pid"
done
