#!/data/data/com.termux/files/usr/bin/bash
# Hand the device back after automated UI testing: stop the app and bring Termux
# to the foreground. Silent on success (exit 0); exits 1 if Termux never made it
# to the front, which is the only thing worth reporting.
#
#   handback.sh [-w] [package ...]      -w also wakes the screen
set -euo pipefail

. "$(dirname "$0")/common.sh"

wake=0
if [ "${1:-}" = "-w" ]; then
  wake=1
  shift
fi

target=$(ensure_device)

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
