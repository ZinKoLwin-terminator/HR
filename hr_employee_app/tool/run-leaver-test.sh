#!/usr/bin/env bash
# The emulator test integration_test/leaver_test.dart: HR records an exit while the employee has the app open.
# Run in Git Bash on Windows, with the emulator started and port 5000 free:  hr_employee_app/tool/run-leaver-test.sh
#
# Everything is fictional and thrown away. The mobile API runs on HR_IntegrationTests (LocalDB), never on HR, so do not run the
# integration tests of api/ or mobile-api/ at the same time. The app is installed under a package name of its own, so the app and
# the session already on the emulator stay. Screenshots and logs go to a new temporary folder, printed first.
set -u

DEVICE=${1:-emulator-5554}
ROOT=$(cd "$(dirname "$0")/../.." && pwd) || exit 1
TESTS=tests/Apex.Hrms.MobileApi.IntegrationTests
ADB="${LOCALAPPDATA:-}/Android/Sdk/platform-tools/adb.exe"
command -v adb >/dev/null 2>&1 && ADB=adb

"$ADB" -s "$DEVICE" get-state >/dev/null 2>&1 || { echo "No emulator '$DEVICE': start it first."; exit 1; }
if netstat -ano | grep LISTENING | grep -q ":5000 "; then echo "Port 5000 is in use: stop the mobile API first."; exit 1; fi

DIR=$(cygpath -m "$(mktemp -d)") || exit 1
echo "Screenshots and logs: $DIR"
export HRMS_LEAVER_DIR="$DIR"
HOST=""
API=""
APP=""

finish() {
  trap - EXIT
  [ -n "$APP" ] && kill "$APP" 2>/dev/null
  [ -n "$API" ] && kill "$API" 2>/dev/null
  touch "$DIR/finish"
  [ -n "$HOST" ] && wait "$HOST"
  : > "$DIR/defines.json"
  "$ADB" -s "$DEVICE" uninstall com.apexcore.hr_employee_app.leavertest >/dev/null 2>&1
}
trap finish EXIT
trap 'exit 130' INT TERM

cd "$ROOT/mobile-api" || exit 1
dotnet build $TESTS -c Release -nologo -v q || exit 1

dotnet test $TESTS -c Release --no-build --filter "FullyQualifiedName~EmulatorLeaverHost" > "$DIR/host.txt" 2>&1 & HOST=$!
for _ in $(seq 120); do
  [ -s "$DIR/defines.json" ] && break
  kill -0 "$HOST" 2>/dev/null || break
  sleep 1
done
[ -s "$DIR/defines.json" ] || { echo "The employee was not made:"; tail -20 "$DIR/host.txt"; exit 1; }

cd "$ROOT/mobile-api/src/Apex.Hrms.MobileApi/bin/Release/net10.0" || exit 1
ASPNETCORE_ENVIRONMENT=Development ASPNETCORE_URLS=http://127.0.0.1:5000 \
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
flutter build apk --debug --target-platform "$PLATFORM" --target integration_test/leaver_test.dart \
  --dart-define-from-file="$DIR/defines.json" > "$DIR/build.txt" 2>&1 \
  || { echo "The app did not build:"; tail -20 "$DIR/build.txt"; exit 1; }
grep -q '"applicationId": "com.apexcore.hr_employee_app.leavertest"' build/app/outputs/apk/debug/output-metadata.json \
  || { echo "The test build does not have its own package name; nothing was installed."; exit 1; }
"$ADB" -s "$DEVICE" logcat -c
flutter test integration_test/leaver_test.dart -d "$DEVICE" --no-uninstall \
  --dart-define-from-file="$DIR/defines.json" > "$DIR/app.txt" 2>&1 & APP=$!

while kill -0 "$APP" 2>/dev/null; do
  for mark in signed-in resigned signed-out login-refused; do
    if [ ! -e "$DIR/$mark.png" ] && grep -q "E2E-MARK $mark" "$DIR/app.txt"; then
      "$ADB" -s "$DEVICE" exec-out screencap -p > "$DIR/$mark.png"
      echo "$(date +%T) $mark"
      [ "$mark" = signed-in ] && touch "$DIR/go"
    fi
  done
  sleep 0.5
done
wait "$APP"; app=$?
APP=""
touch "$DIR/finish"
wait "$HOST"; host=$?
HOST=""

if [ "$app" = 0 ] && [ "$host" = 0 ] && [ -s "$DIR/exited" ]; then
  echo "MOB-LV-01 passed (HR recorded: $(cat "$DIR/exited"))."
  exit 0
fi
echo "MOB-LV-01 FAILED (app $app, HR side $host)."
grep -vE '^[│┌├└]' "$DIR/app.txt" | tail -25
tail -10 "$DIR/host.txt"
exit 1
