#!/data/data/com.termux/files/usr/bin/bash
# Hand the device back after automated UI testing: stop the app and bring Termux
# to the foreground. Silent on success (exit 0); exits 1 if Termux never made it
# to the front, which is the only thing worth reporting.
#
#   handback.sh [-w] [package ...]      -w also wakes the screen
set -euo pipefail

wake=0
if [ "${1:-}" = "-w" ]; then
  wake=1
  shift
fi

first_device() { adb devices | awk 'NR > 1 && $2 == "device" { print $1; exit }'; }

target=$(first_device)
if [ -z "$target" ]; then
  # tcp/ip mode is fixed on 5055, so a dead adb server (Termux restart) costs
  # one silent reconnect, not the per-boot wireless-debugging port.
  timeout 10 adb connect localhost:5055 >/dev/null 2>&1 || true
  target=$(first_device)
  [ -n "$target" ] && echo "reconnected via localhost:5055" >&2
fi
if [ -z "$target" ]; then
  echo "no adb device — see the termux-adb-shell skill (scripts/adb-live.sh <port>)" >&2
  exit 1
fi

for pkg in "$@"; do
  if [ "$pkg" = "com.termux" ]; then
    echo "refusing to force-stop $pkg" >&2
    exit 2
  fi
  adb -s "$target" shell "am force-stop '$pkg'" || true
done

[ "$wake" -eq 1 ] && adb -s "$target" shell input keyevent KEYCODE_WAKEUP || true
adb -s "$target" shell am start -n com.termux/.app.TermuxActivity >/dev/null 2>&1 || true

resumed=
for _ in 1 2 3 4 5 6 7 8 9 10; do
  # grep -m1 closes the pipe early; pipefail would otherwise abort with 141.
  resumed=$(adb -s "$target" shell dumpsys activity activities 2>/dev/null | tr -d '\r' | grep -m1 -o 'ResumedActivity.*' || true)
  case $resumed in
    *com.termux*) exit 0 ;;
  esac
  sleep 0.5
done

echo "handback failed — Termux is not in the foreground (resumed: ${resumed:-unknown})" >&2
exit 1
