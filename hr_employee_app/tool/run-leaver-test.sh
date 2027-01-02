#!/usr/bin/env bash
# The emulator test integration_test/leaver_test.dart: HR records an exit while the employee has the app open.
# Run in Git Bash on Windows, with the emulator started and port 5000 free:  hr_employee_app/tool/run-leaver-test.sh
# When your own mobile API holds port 5000, leave it running and name another port:  HRMS_E2E_PORT=5010 hr_employee_app/tool/...
# On a phone with USB debugging, unlocked: name it as adb devices does, hr_employee_app/tool/run-leaver-test.sh <serial>. The screen
# is kept on during the run. The pictures show the whole screen, so switch notifications off. HRMS_E2E_32BIT=1 installs a 32-bit app, for a PC without the
# 64-bit engine files (a download of 190 MB).
#
# HRMS_E2E_VIDEO=1 also films the app: video-1.mp4, video-2.mp4 ... (170 seconds each) beside the pictures, and in marks.txt the video and
# the second of each step.
#
# Everything is fictional and thrown away. The mobile API runs on HR_IntegrationTests (LocalDB), never on HR, so do not run the
# integration tests of api/ or mobile-api/ at the same time. The app is installed under a package name of its own, so the app and
# the session already on the emulator stay. Screenshots and logs go to a new temporary folder, printed first.
set -u

# run-sandwich-test.sh and run-cutoff-test.sh run their own suite through this script. MARKS are the steps to take a picture of; at GO the HR side acts.
case ${SUITE:=leaver} in
  leaver) ID=MOB-LV-01 TEST=leaver_test HOST_TEST=EmulatorLeaverHost GO=signed-in MARKS="change-my change-refused-my change-forgot-my signed-in resigned signed-out login-refused login-my login-refused-my forgot-my forgot-empty-my reset-my" ;;
  sandwich) ID=MOB-SW-01 TEST=sandwich_leave_test HOST_TEST=EmulatorSandwichHost GO=unpaid MARKS="warned warned-my approver approver-my team team-my leave-my types-my requests requests-my unpaid-my unpaid kept-paid kept-paid-my" ;;
  cutoff) ID=MOB-CO-01 TEST=leave_cutoff_test HOST_TEST=EmulatorCutoffHost GO=too-late MARKS="too-late accepted in-time in-time-my past-day" ;;
  *) echo "Unknown suite '$SUITE'."; exit 1 ;;
esac

DEVICE=${1:-emulator-5554}
export HRMS_E2E_PORT=${HRMS_E2E_PORT:-5000}
case $DEVICE in emulator-*) export HRMS_E2E_PHONE=false ;; *) export HRMS_E2E_PHONE=true ;; esac
ROOT=$(cd "$(dirname "$0")/../.." && pwd) || exit 1
TESTS=tests/Apex.Hrms.MobileApi.IntegrationTests
ADB="${LOCALAPPDATA:-}/Android/Sdk/platform-tools/adb.exe"
command -v adb >/dev/null 2>&1 && ADB=adb

"$ADB" -s "$DEVICE" get-state >/dev/null 2>&1 || { echo "No device '$DEVICE': start the emulator or connect the phone first."; exit 1; }
if netstat -ano | grep LISTENING | grep -q ":$HRMS_E2E_PORT "; then echo "Port $HRMS_E2E_PORT is in use: stop the mobile API or set HRMS_E2E_PORT."; exit 1; fi

DIR=$(cygpath -m "$(mktemp -d)") || exit 1
echo "Screenshots and logs: $DIR"
export HRMS_LEAVER_DIR="$DIR"
HOST=""
API=""
APP=""
STAY_ON=""
VIDEO=""
FILM=/data/local/tmp/hrms-e2e-video

# One recording lasts three minutes at most, so a new one starts where the last one ended.
film() {
  local part=1
  while [ ! -e "$DIR/cut" ]; do
    echo "$part $(date +%s)" > "$DIR/film.txt"
    MSYS_NO_PATHCONV=1 "$ADB" -s "$DEVICE" shell screenrecord --bit-rate 6000000 --time-limit 170 "$FILM-$part.mp4" >/dev/null 2>&1 || break
    part=$((part + 1))
  done
}

stop_film() {
  [ -n "$VIDEO" ] || return 0
  touch "$DIR/cut"
  "$ADB" -s "$DEVICE" shell pkill -INT screenrecord >/dev/null 2>&1
  wait "$VIDEO"
  VIDEO=""
  local file
  for file in $("$ADB" -s "$DEVICE" shell "ls $FILM-*.mp4" 2>/dev/null | tr -d '\r'); do
    MSYS_NO_PATHCONV=1 "$ADB" -s "$DEVICE" pull "$file" "$DIR/video-${file##*-}" >/dev/null 2>&1
    MSYS_NO_PATHCONV=1 "$ADB" -s "$DEVICE" shell rm "$file"
  done
}

finish() {
  trap - EXIT
  stop_film
  [ -n "$APP" ] && kill "$APP" 2>/dev/null
  [ -n "$API" ] && kill "$API" 2>/dev/null
  touch "$DIR/finish"
  [ -n "$HOST" ] && wait "$HOST"
  : > "$DIR/defines.json"
  "$ADB" -s "$DEVICE" uninstall com.apexcore.hr_employee_app.leavertest >/dev/null 2>&1
  if [ -n "$STAY_ON" ]; then
    "$ADB" -s "$DEVICE" shell settings put global stay_on_while_plugged_in "$STAY_ON"
    "$ADB" -s "$DEVICE" reverse --remove "tcp:$HRMS_E2E_PORT" >/dev/null 2>&1
  fi
}
trap finish EXIT
trap 'exit 130' INT TERM

if [ "$HRMS_E2E_PHONE" = true ]; then
  "$ADB" -s "$DEVICE" reverse "tcp:$HRMS_E2E_PORT" "tcp:$HRMS_E2E_PORT" >/dev/null || exit 1
  STAY_ON=$("$ADB" -s "$DEVICE" shell settings get global stay_on_while_plugged_in | tr -d '\r')
  case $STAY_ON in ''|*[!0-9]*) STAY_ON=0 ;; esac
  "$ADB" -s "$DEVICE" shell svc power stayon usb
fi

cd "$ROOT/mobile-api" || exit 1
dotnet build $TESTS -c Release -nologo -v q || exit 1

dotnet test $TESTS -c Release --no-build --filter "FullyQualifiedName~$HOST_TEST" > "$DIR/host.txt" 2>&1 & HOST=$!
for _ in $(seq 300); do
  [ -s "$DIR/defines.json" ] && break
  kill -0 "$HOST" 2>/dev/null || break
  sleep 1
done
[ -s "$DIR/defines.json" ] || { echo "The test data was not made:"; tail -20 "$DIR/host.txt"; exit 1; }

cd "$ROOT/mobile-api/src/Apex.Hrms.MobileApi/bin/Release/net10.0" || exit 1
ASPNETCORE_ENVIRONMENT=Development ASPNETCORE_URLS=http://127.0.0.1:$HRMS_E2E_PORT \
  ConnectionStrings__Hrms='Server=(localdb)\MSSQLLocalDB;Database=HR_IntegrationTests;Integrated Security=True;TrustServerCertificate=True' \
  Employee__PhotoFolder="$DIR/photo" Announcement__FileFolder="$DIR/announcement" \
  Kpi__EvidenceFolder="$DIR/evidence" Grievance__FileFolder="$DIR/grievance" \
  ./Apex.Hrms.MobileApi.exe > "$DIR/api.txt" 2>&1 & API=$!

cd "$ROOT/hr_employee_app" || exit 1
export HRMS_APP_ID_SUFFIX=.leavertest
# Built and checked before anything is installed: under the ordinary name it would replace the app and end its session.
# Only for this device's processor: the other ones need engine files that may have to be downloaded.
case $("$ADB" -s "$DEVICE" shell getprop ro.product.cpu.abi | tr -d '\r') in
  x86_64) PLATFORM=android-x64 ;;
  arm64-v8a) PLATFORM=android-arm64 ;;
  *) PLATFORM=android-arm ;;
esac
# flutter test always builds for the processor of the device itself, so the 32-bit app is started by flutter drive.
SPLIT=""
if [ -n "${HRMS_E2E_32BIT:-}" ]; then PLATFORM=android-arm SPLIT=--split-per-abi; fi
flutter build apk --debug --target-platform "$PLATFORM" $SPLIT --target integration_test/$TEST.dart \
  --dart-define-from-file="$DIR/defines.json" > "$DIR/build.txt" 2>&1 \
  || { echo "The app did not build:"; tail -20 "$DIR/build.txt"; exit 1; }
grep -q '"applicationId": "com.apexcore.hr_employee_app.leavertest"' build/app/outputs/apk/debug/output-metadata.json \
  || { echo "The test build does not have its own package name; nothing was installed."; exit 1; }
"$ADB" -s "$DEVICE" logcat -c
if [ -n "$SPLIT" ]; then
  flutter drive -d "$DEVICE" --driver=test_driver/integration_test.dart --target=integration_test/$TEST.dart \
    --use-application-binary=build/app/outputs/flutter-apk/app-armeabi-v7a-debug.apk > "$DIR/app.txt" 2>&1 & APP=$!
else
  flutter test integration_test/$TEST.dart -d "$DEVICE" --no-uninstall \
    --dart-define-from-file="$DIR/defines.json" > "$DIR/app.txt" 2>&1 & APP=$!
fi

while kill -0 "$APP" 2>/dev/null; do
  # Only while the test app is on the screen, so that nothing else on a phone is filmed.
  if [ -n "${HRMS_E2E_VIDEO:-}" ] && [ ! -e "$DIR/cut" ]; then
    if [ -n "$VIDEO" ]; then
      grep -q "All tests passed\|Some tests failed" "$DIR/app.txt" && stop_film
    elif "$ADB" -s "$DEVICE" shell dumpsys window | grep mCurrentFocus | grep -q leavertest; then
      film & VIDEO=$!
    fi
  fi
  for mark in $MARKS; do
    if [ ! -e "$DIR/$mark.png" ] && grep -qE "E2E-MARK $mark\s*$" "$DIR/app.txt"; then
      "$ADB" -s "$DEVICE" exec-out screencap -p > "$DIR/$mark.png"
      echo "$(date +%T) $mark"
      if [ -n "$VIDEO" ]; then
        read -r part started < "$DIR/film.txt"
        echo "$mark $part $(($(date +%s) - started))" >> "$DIR/marks.txt"
      fi
      [ "$mark" = "$GO" ] && touch "$DIR/go"
    fi
  done
  sleep 0.5
done
wait "$APP"; app=$?
APP=""
touch "$DIR/finish"
wait "$HOST"; host=$?
HOST=""

if [ "$app" = 0 ] && [ "$host" = 0 ] && [ -s "$DIR/done" ]; then
  echo "$ID passed (HR recorded: $(cat "$DIR/done"))."
  exit 0
fi
echo "$ID FAILED (app $app, HR side $host)."
grep -vE '^[│┌├└]' "$DIR/app.txt" | tail -25
tail -10 "$DIR/host.txt"
exit 1
