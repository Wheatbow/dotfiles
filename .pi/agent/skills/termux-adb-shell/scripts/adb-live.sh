#!/data/data/com.termux/files/usr/bin/bash
# Bring adb up in tcp/ip mode, which keeps working after WiFi is turned off.
#
#   adb-live.sh <port | host:port>   bootstrap via Wireless debugging (needs WiFi)
#   adb-live.sh                      reconnect to localhost:5055
set -euo pipefail

. "$(dirname "$0")/adb-lib.sh"

connect() {
  timeout 10 adb connect "$1" >/dev/null 2>&1 || true
  [ "$(adb_state "$1")" = "device" ]
}

if [ $# -ge 1 ]; then
  addr=$(resolve_addr "$1")
  if ! connect "$addr"; then
    # A stale local server keeps retrying a dead transport; restart it once.
    adb kill-server >/dev/null 2>&1 || true
    adb start-server >/dev/null 2>&1 || true
    if ! connect "$addr"; then
      echo "nothing answered at $addr — WiFi on? Wireless debugging on? port current?" >&2
      exit 1
    fi
  fi
  if ! adb -s "$addr" tcpip "$ADB_TCPIP_PORT"; then
    echo "adb tcpip failed — it needs the live connection above; setprop service.adb.tcp.port is refused for shell uid" >&2
    exit 1
  fi
  sleep 2
fi

addr="localhost:$ADB_TCPIP_PORT"
for _ in 1 2 3 4 5 6; do
  if connect "$addr"; then
    save_addr "$addr"
    echo "connected: $addr"
    exit 0
  fi
  sleep 1
done

echo "could not connect to $addr — tcp/ip mode is lost on reboot; pass the wireless-debugging port" >&2
exit 1
