---
name: termux-android-dev
description: Use adb shell access on this Android phone from Termux and develop Android apps on it — fix an empty, offline, or unauthorized `adb devices` (pairing, the per-boot wireless-debugging port, tcp/ip mode that survives WiFi off), run on-device commands (pm install, pm grant, am start, input, logcat, dumpsys, settings put, appops, screenshots), and build/sign/install/UI-test APKs (Gradle/AGP, aapt2, NDK, apksigner, instrumented/uiautomator tests). Load this before concluding the device has no shell access or guessing adb/Android build workarounds.
---

# Android development on Termux

aarch64, no root, no Shizuku. `$ANDROID_HOME` holds the SDK. `aapt2`, `apksigner`, `zip`, `keytool`, `clang`, `cmake`, `ninja` come from pkg; Gradle is only the project's `./gradlew`.

All `scripts/...` paths below are relative to this skill directory.

## adb shell access

adb against the device's own adbd is the only route to shell uid. Wireless debugging needs WiFi and dies with it; `adb tcpip` mode does not.

### Per boot — needs the user

1. WiFi on, Developer options → Wireless debugging on.
2. Ask for the port shown there. It changes every boot and is **not** the pairing dialog's port.
3. `scripts/adb-live.sh <port>` — switches adbd to tcp/ip on 5055 (not 5555: adb treats that as an emulator console port and reports the device as `emulator-5554`).

Afterwards `scripts/adb-live.sh` alone reconnects, with WiFi off, until the next reboot. If Termux is restarted, the local adb server dies but the device keeps listening, so plain `adb connect localhost:5055` is enough — no port or pairing needed.

### Pairing — needs the user

`scripts/adb-pair.sh <pair-port | host:port> <code>`, once per device. Re-pair when `adb devices` shows `unauthorized` or after `adb keygen ~/.android/adbkey`. The dialog closes after ~2 minutes, so run the command the moment the user opens it.

### Running adb by hand

Always pass `-s <serial>`: a single stale `offline` entry makes a bare `adb shell` fail with "more than one device".

## Building the app

### Traps

- The SDK's `aapt2`, `split-select`, and CMake are x86-64 and cannot exec — use the pkg builds.
- Gradle needs, in `$GRADLE_USER_HOME/gradle.properties`:
  `android.aapt2FromMavenOverride=/data/data/com.termux/files/usr/bin/aapt2`
- NDK: set `android.ndkVersion` to the revision symlinked in `$ANDROID_HOME/ndk`, never `ndk.dir`.

### Signing

Debug keystore, once:

```bash
keytool -genkeypair -v -keystore ~/.android/debug.keystore -storepass android \
  -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Android Debug,O=Android,C=US"
```

`apksigner verify --print-certs app.apk` checks a build.

### Install

`scripts/install-apk.sh app.apk` runs `adb install -r`.
