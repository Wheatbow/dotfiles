---
name: termux-android-dev
description: Develop Android apps on Termux (aarch64) — Gradle/AGP setup, the aapt2 and NDK traps, keystore signing, installing APKs, and running automated UI tests. Use when working with the Android SDK, Gradle, aapt2, NDK, apksigner, APK builds or installs, or instrumented/uiautomator/UI tests.
---

# Android development on Termux

aarch64. `$ANDROID_HOME` holds the SDK. `aapt2`, `apksigner`, `zip`, `keytool`, `clang`, `cmake`, `ninja` come from pkg; Gradle is only the project's `./gradlew`. No root.

## Traps

- The SDK's `aapt2`, `split-select`, and CMake are x86-64 and cannot exec — use the pkg builds.
- Gradle needs, in `$GRADLE_USER_HOME/gradle.properties`:
  `android.aapt2FromMavenOverride=/data/data/com.termux/files/usr/bin/aapt2`
- NDK: set `android.ndkVersion` to the revision symlinked in `$ANDROID_HOME/ndk`, never `ndk.dir`.

## Signing

Debug keystore, once:

```bash
keytool -genkeypair -v -keystore ~/.android/debug.keystore -storepass android \
  -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Android Debug,O=Android,C=US"
```

`apksigner verify --print-certs app.apk` checks a build.

## Install

`scripts/install-apk.sh app.apk` runs `adb install -r`.

## UI testing

Anything that drives the screen takes the device away from the user. Finish with:

```bash
scripts/handback.sh [-w] <pkg>
```

It force-stops the package and brings Termux to the front — the returning Termux screen is itself the signal that the device is free. It is silent on success and exits non-zero if Termux never came to the foreground. On a failing test, capture `adb logcat -d`, `adb exec-out uiautomator dump /dev/tty`, or `adb exec-out screencap -p > shot.png` first: force-stop destroys the process state.
