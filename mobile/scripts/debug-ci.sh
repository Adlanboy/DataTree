#!/usr/bin/env bash
# Run from mobile/android. Retry only Maven Central rate limits, never lint errors.
set -euo pipefail
log=$(mktemp)
trap 'rm -f "$log"' EXIT
for delay in 0 60 120; do
  if (( delay )); then
    echo "Maven Central limitou downloads. Nova tentativa em $delay segundos."
    sleep "$delay"
  fi
  if ./gradlew --no-daemon lintDebug assembleDebug bundleDebug :app:assembleDebugAndroidTest 2>&1 | tee "$log"; then
    exit 0
  else
    code=$?
  fi
  if ! grep -Eq 'https://repo\.maven\.apache\.org/.*Received status code 429' "$log"; then
    exit "$code"
  fi
done
exit "$code"
