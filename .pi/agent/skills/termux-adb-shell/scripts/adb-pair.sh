#!/data/data/com.termux/files/usr/bin/bash
# Pair the Termux adb key. Once per device; the pairing dialog closes after ~2 min.
#
#   adb-pair.sh <pair-port | host:port> <pairing-code>
set -euo pipefail

. "$(dirname "$0")/adb-lib.sh"

if [ $# -ne 2 ]; then
  echo "usage: adb-pair.sh <pair-port | host:port> <pairing-code>" >&2
  exit 2
fi

timeout 60 adb pair "$(resolve_addr "$1")" "$2"
echo "paired — next: adb-live.sh <port from the Wireless debugging screen>"
