#!/data/data/com.termux/files/usr/bin/bash
# Install an APK over adb. adb pushes it, so it may sit in Termux-private paths.
#
#   install-apk.sh <app.apk>
set -euo pipefail

. "$(dirname "$0")/common.sh"

if [ $# -ne 1 ]; then
  echo "usage: install-apk.sh <app.apk>" >&2
  exit 2
fi
if [ ! -f "$1" ]; then
  echo "no such file: $1" >&2
  exit 1
fi

target=$(ensure_device)
timeout 300 adb -s "$target" install -r "$1"
