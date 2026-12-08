#!/data/data/com.termux/files/usr/bin/bash
# Install an APK over adb. adb pushes it, so it may sit in Termux-private paths.
#
#   install-apk.sh <app.apk>
set -euo pipefail

if [ $# -ne 1 ]; then
  echo "usage: install-apk.sh <app.apk>" >&2
  exit 2
fi
if [ ! -f "$1" ]; then
  echo "no such file: $1" >&2
  exit 1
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

timeout 300 adb -s "$target" install -r "$1"
