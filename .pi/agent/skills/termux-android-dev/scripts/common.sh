#!/data/data/com.termux/files/usr/bin/bash
# adb helpers. Sourced by the other scripts, not executed.

ADB_ADDR_FILE="${XDG_STATE_HOME:-$HOME/.local/state}/termux-android-dev/addr"
ADB_TCPIP_PORT=${ADB_TCPIP_PORT:-5055}

saved_addr() { [ -f "$ADB_ADDR_FILE" ] && head -1 "$ADB_ADDR_FILE"; }

save_addr() {
  mkdir -p "$(dirname "$ADB_ADDR_FILE")"
  printf '%s\n' "$1" > "$ADB_ADDR_FILE"
}

# "44265" -> "localhost:44265"; "host:44265" unchanged.
resolve_addr() { case $1 in *:*) printf '%s' "$1" ;; *) printf 'localhost:%s' "$1" ;; esac; }

adb_state() { adb devices 2>/dev/null | awk -v s="$1" '$1 == s { print $2; exit }'; }

# Never rely on the implicit device: one stale entry breaks a bare `adb shell`.
adb_target() {
  local saved
  saved=$(saved_addr)
  if [ -n "$saved" ] && [ "$(adb_state "$saved")" = "device" ]; then
    printf '%s' "$saved"
    return 0
  fi
  adb devices 2>/dev/null | awk 'NR > 1 && $2 == "device" { print $1; exit }'
}

adb_sh() {
  local target
  target=$(adb_target)
  [ -n "$target" ] || return 1
  adb -s "$target" shell "$1"
}

no_device_hint() {
  echo "no adb device. After a reboot: WiFi on, Wireless debugging on, then scripts/adb-live.sh <port from that screen>." >&2
}

# A live target for one-shot adb commands, printing the serial to stdout.
# Reconnects to localhost:5055 once (tcp/ip mode survives Termux restarts
# and WiFi off); on failure prints the no-device hint to stderr and returns 1.
ensure_device() {
  local target
  target=$(adb_target)
  if [ -z "$target" ]; then
    timeout 10 adb connect localhost:$ADB_TCPIP_PORT >/dev/null 2>&1 || true
    target=$(adb_target)
    [ -n "$target" ] && echo "reconnected via localhost:$ADB_TCPIP_PORT" >&2
  fi
  if [ -z "$target" ]; then
    no_device_hint
    return 1
  fi
  printf '%s' "$target"
}
