#!/usr/bin/env bash
# Only launch our own AVD on the hosted Linux runner. Never select a connected phone.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]] || exit 2
apk=app/build/outputs/apk/debug/app-debug.apk
test_apk=app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
test -f "$apk"
test -f "$test_apk"
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
export ANDROID_AVD_HOME="$RUNNER_TEMP/datatree-avd"
mkdir -m 700 "$ANDROID_AVD_HOME"
image='system-images;android-35;google_apis;x86_64'
sdkmanager --install "$image" </dev/null
echo no | avdmanager create avd --name DataTreeTest --package "$image" --device pixel_2
sed -i -E '/^hw.lcd.(width|height|density)[[:space:]]*=/d' "$ANDROID_AVD_HOME/DataTreeTest.avd/config.ini"
cat >> "$ANDROID_AVD_HOME/DataTreeTest.avd/config.ini" <<'PROFILE'
hw.lcd.width=720
hw.lcd.height=1280
hw.lcd.density=320
PROFILE
adb start-server
if adb devices | grep -q '^emulator-5554'; then exit 2; fi
# Hosted runners may expose KVM to the kvm group. Run just the emulator as
# the same unprivileged runner with this group. Never change device permissions.
launch=("$ANDROID_HOME/emulator/emulator")
acceleration=on
if [[ ! -r /dev/kvm || ! -w /dev/kvm ]]; then
  if [[ -c /dev/kvm && $(stat -c %G /dev/kvm) == kvm ]] &&
     sudo -n -u "$(id -un)" -g kvm -- test -w /dev/kvm; then
    launch=(sudo -n -u "$(id -un)" -g kvm -- env "ANDROID_HOME=$ANDROID_HOME"
      "ANDROID_AVD_HOME=$ANDROID_AVD_HOME" "HOME=$HOME" "$ANDROID_HOME/emulator/emulator")
  else
    # Emulator 37 requires explicit opt-in to software CPU emulation.
    acceleration=off
    export ANDROID_I_WANT_MY_TCG=yes
  fi
fi
echo "Aceleração do AVD = $acceleration"
"${launch[@]}" -avd DataTreeTest -port 5554 -no-snapshot -no-audio -no-boot-anim -no-window \
  -camera-front none -camera-back none -gpu swiftshader_indirect -cores 2 -memory 1536 \
  -accel "$acceleration" >"$RUNNER_TEMP/avd.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
device() { adb -s emulator-5554 "$@"; }
for attempt in {1..120}; do
  if ! kill -0 "$pid" 2>/dev/null; then tail -30 "$RUNNER_TEMP/avd.log"; exit 1; fi
  if [[ $(device shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true) == 1 ]]; then break; fi
  sleep 5
done
[[ $(device shell getprop sys.boot_completed | tr -d '\r') == 1 ]]
device shell input keyevent KEYCODE_WAKEUP
device shell input swipe 350 1100 350 200 300
device shell wm size
device shell wm density
device shell cat /proc/meminfo | grep '^MemTotal:'
device install -t "$apk"
device install -t "$test_apk"
device shell am instrument -w -r -e class com.datatree.app.LaunchTest \
  com.datatree.app.test/androidx.test.runner.AndroidJUnitRunner | tee "$RUNNER_TEMP/test.txt"
grep -Eq 'OK \(1 test\)' "$RUNNER_TEMP/test.txt"
