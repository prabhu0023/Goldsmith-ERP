#!/usr/bin/env bash
# Stops the demo servers started by demo-up.sh.
STATE="${TMPDIR:-/tmp}/jgd-demo"
for n in api web; do
  [ -f "$STATE/$n.pid" ] && kill "$(cat "$STATE/$n.pid")" 2>/dev/null || true
  rm -f "$STATE/$n.pid"
done
# A server left from an earlier start (its pid file overwritten) still holds the lane's ports: stop it too.
for port in 4022 3022; do
  pids="$(lsof -ti "tcp:$port" -sTCP:LISTEN 2>/dev/null || true)"
  [ -n "$pids" ] && kill $pids 2>/dev/null || true
done
