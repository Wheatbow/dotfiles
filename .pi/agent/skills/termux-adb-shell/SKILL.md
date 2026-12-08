---
name: termux-adb-shell
description: Fix and use on-device shell access (shell uid) on this Android phone from Termux — adb pairing, the per-boot wireless-debugging port, and switching adbd to tcp/ip mode so the connection survives WiFi being turned off. An empty, offline, or unauthorized `adb devices` is fixable — load this before concluding the device has no shell access. Use whenever a task needs on-device commands (pm install, pm grant, am start, input, logcat, dumpsys, settings put, appops).
---

# adb shell access from Termux

No root, no Shizuku: adb against the device's own adbd is the only route to shell uid. Wireless debugging needs WiFi and dies with it; `adb tcpip` mode does not.

## Per boot — needs the user

1. WiFi on, Developer options → Wireless debugging on.
2. Ask for the port shown there. It changes every boot and is **not** the pairing dialog's port.
3. `scripts/adb-live.sh <port>` — switches adbd to tcp/ip on 5055 (not 5555: adb treats that as an emulator console port and reports the device as `emulator-5554`).

Afterwards `scripts/adb-live.sh` alone reconnects, with WiFi off, until the next reboot. If Termux is restarted, the local adb server dies but the device keeps listening, so plain `adb connect localhost:5055` is enough — no port or pairing needed.

## Pairing — needs the user

`scripts/adb-pair.sh <pair-port | host:port> <code>`, once per device. Re-pair when `adb devices` shows `unauthorized` or after `adb keygen ~/.android/adbkey`. The dialog closes after ~2 minutes, so run the command the moment the user opens it.

## Running adb by hand

Always pass `-s <serial>`: a single stale `offline` entry makes a bare `adb shell` fail with "more than one device".
