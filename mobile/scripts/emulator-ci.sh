#!/usr/bin/env bash
# Only launch our own AVD on the hosted Linux runner. Never select a connected phone.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]] || exit 2
apk=app/build/outputs/apk/debug/app-debug.apk
test_apk=app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
test -f "$apk"
test -f "$test_apk"
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
api_level=${DATATREE_ANDROID_API_LEVEL:-35}
[[ $api_level =~ ^[0-9]{2}$ ]] || { echo "API Android inválida: $api_level" >&2; exit 2; }
# Each API gets an isolated AVD home because the workflow runs 35 and 36
# sequentially in the same runner workspace.
export ANDROID_AVD_HOME="$RUNNER_TEMP/datatree-avd-${api_level}"
mkdir -p -m 700 "$ANDROID_AVD_HOME"
image="system-images;android-${api_level};google_apis;x86_64"
# The offline test needs a WebView, but no Google services. Prefer the
# smaller AOSP image where the SDK catalog provides it.
sdkmanager --list > "$RUNNER_TEMP/datatree-images.txt" </dev/null
if grep -Fq "system-images;android-${api_level};default;x86_64" "$RUNNER_TEMP/datatree-images.txt"; then
  image="system-images;android-${api_level};default;x86_64"
fi
echo "API Android do teste = $api_level"
echo "Imagem do teste = $image"
sdkmanager --install "$image" </dev/null
echo no | avdmanager create avd --name DataTreeTest --package "$image" --device pixel_2
sed -i -E '/^hw.lcd.(width|height|density)[[:space:]]*=/d' "$ANDROID_AVD_HOME/DataTreeTest.avd/config.ini"
cat >> "$ANDROID_AVD_HOME/DataTreeTest.avd/config.ini" <<'PROFILE'
hw.lcd.width=540
hw.lcd.height=960
hw.lcd.density=240
PROFILE
adb start-server
if adb devices | grep -q '^emulator-5554'; then exit 2; fi
# Use only the runner's existing privileges. Emulator 37 requires an
# explicit opt-in for software CPU emulation on hosts without KVM access.
acceleration=on
cpu_options=()
if [[ ! -r /dev/kvm || ! -w /dev/kvm ]]; then
  acceleration=off
  export ANDROID_I_WANT_MY_TCG=yes
  # Request the CPU features supported by this software emulator. Keep the
  # native CPU selection unchanged on runners with hardware acceleration.
  cpu_options=(-qemu -cpu max)
fi
echo "Aceleração do AVD = $acceleration"
"$ANDROID_HOME/emulator/emulator" -avd DataTreeTest -port 5554 -no-snapshot -no-audio -no-boot-anim -no-window \
  -camera-front none -camera-back none -gpu swiftshader -feature -Vulkan -cores 2 -memory 1536 \
  -accel "$acceleration" "${cpu_options[@]}" >"$RUNNER_TEMP/avd.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
device() { adb -s emulator-5554 "$@"; }
deadline=$((SECONDS+1080))
while (( SECONDS < deadline )); do
  if ! kill -0 "$pid" 2>/dev/null; then tail -30 "$RUNNER_TEMP/avd.log"; exit 1; fi
  if [[ $(timeout 15 adb -s emulator-5554 shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true) == 1 ]]; then break; fi
  sleep 5
done
if (( SECONDS >= deadline )); then
  echo "O emulador não concluiu a inicialização em 18 minutos." >&2
  exit 1
fi
echo "Android pronto após ${SECONDS}s de execução."
device shell input keyevent KEYCODE_WAKEUP
device shell input swipe 270 820 270 150 300
device shell wm size
device shell wm density
device shell dumpsys webviewupdate | grep -E 'Current WebView package|Minimum WebView version' || true
device shell cat /proc/cpuinfo | grep -m1 '^flags' | cut -c 1-500 || true
device shell cat /proc/meminfo | grep '^MemTotal:'
echo "Instalando aplicativo e teste instrumentado."
device install -t "$apk"
device install -t "$test_apk"
# Avoid paying cold DEX interpretation costs while Android is waiting for
# the instrumentation process to attach. Only optimize the two installed APKs.
if [[ $acceleration == off ]]; then
  for package in com.datatree.app com.datatree.app.test; do
    echo "Compilando $package no emulador descartável."
    device shell cmd package compile -f -m speed "$package" | grep -F 'Success'
  done
fi
# A fresh, offline AVD contains only the disposable test app. Restrict
# diagnostics to exit reasons and runtime stack frames, never a logcat dump.
diagnose() {
  device shell dumpsys activity exit-info com.datatree.app 2>/dev/null |
    grep -E 'reason=|subreason=|status=' | cut -c 1-160 | head -12 || true
  device logcat -d -v brief ActivityManager:E ActivityTaskManager:E TestRunner:I '*:S' 2>/dev/null |
    grep -E 'ANR in com\.datatree\.app|Reason: (Input dispatching timed out|executing service|Process|Broadcast|App)|started: offlineLoginAndRecreation' |
    cut -c 1-180 | tail -10 || true
  device logcat -d -v brief chromium:E libc:F '*:S' 2>/dev/null |
    grep -oE '(FATAL|ERROR):[[:alnum:]_./-]+\([0-9]+\)|Check failed: [[:alnum:]_.()! =<>-]+|Fatal signal [0-9]+ \([A-Z]+\)' |
    grep -vE 'ptrace_client|socket.cc' | head -32 || true
  device logcat -b crash -d -v brief AndroidRuntime:E DEBUG:E '*:S' 2>/dev/null |
    grep -E 'FATAL EXCEPTION|Process: com.datatree|Exception|Caused by:|Error:|at (com.datatree|com.getcapacitor|androidx.test|android.app|android.webkit)|signal [0-9]+|#[0-9]+ pc [0-9a-f]+ .*\.so' |
    cut -c 1-200 | tail -32 || true
}
trap diagnose ERR
echo "Verificando a primeira abertura antes da instrumentação."
device shell am start -n com.datatree.app/.MainActivity
deadline=$((SECONDS+180))
while (( SECONDS < deadline )); do
  if device shell dumpsys window | grep 'mCurrentFocus=' | grep -E 'com\.datatree\.app/(com\.datatree\.app)?\.MainActivity'; then break; fi
  # A crash on a new AVD is terminal. Collect the evidence straight away
  # instead of polling for a window that cannot appear.
  if device shell dumpsys activity exit-info com.datatree.app | grep -E 'process=com\.datatree\.app reason=[0-9]+ [(]APP CRASH'; then
    diagnose
    exit 1
  fi
  sleep 3
done
(( SECONDS < deadline ))
device shell pidof com.datatree.app
# Stop only the disposable app. Leave the initialized WebView provider and
# system caches ready for the test process under software emulation.
device shell am force-stop com.datatree.app
echo "Verificando abertura, navegação e recriação da Activity."
device shell am instrument -w -r -e disableAnalytics true -e class com.datatree.app.LaunchTest \
  com.datatree.app.test/androidx.test.runner.AndroidJUnitRunner | tee "$RUNNER_TEMP/test.txt"
grep -Eq 'OK \(1 test\)' "$RUNNER_TEMP/test.txt"
