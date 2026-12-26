#!/usr/bin/env bash
# Runs only the checks that cover what changed, so a small change does not wait for every suite.
#
#   scripts/check-changed.sh             changes since the merge base with origin/integrate/all-features, plus uncommitted
#                                        and untracked files
#   scripts/check-changed.sh --base main the merge base with another branch
#   scripts/check-changed.sh --full      every suite (UI lint, format, tests, build; API and mobile build and tests; Flutter
#                                        analyze and tests; SQL project)
#   scripts/check-changed.sh --dry-run   prints the plan without running it
#
# What runs for what changed:
#   ui/src/app/features/<x>/**                  ESLint and Prettier on the changed files, the unit tests of features/<x>
#   ui/src/app/{mock-services,api-services,mock-data}/<x>/**   the same, plus the tests of that folder
#   ui/src/app/{core,shared,layout}, ui config  every UI unit test (shared code can break any screen)
#   api/src/<project>/<Area>/**                 Domain, Application and Infrastructure tests filtered to <Area> (for example
#                                               Payroll), the architecture tests, and the mobile unit tests (mobile-api uses
#                                               the shared HRMS code). A file outside an area folder runs them unfiltered
#   api/src/Apex.Hrms.Api/**                    also Apex.Hrms.Api.Tests
#   mobile-api/**                               the mobile unit tests (and Apex.Hrms.MobileApi.Tests for the host)
#   hr_employee_app/lib|test/features/<x>/**    Flutter analyze, and the tests of features/<x>
#   hr_employee_app/** (anything else)          Flutter analyze, and every Flutter test
#   HR DBPJ/**                                  builds the SQL project (no database is touched)
# The UI production build, the E2E tests and the integration tests (need a local SQL Server) run only with --full or in CI.
# Projects that build Apex.Hrms.Api (or Apex.Hrms.MobileApi) are skipped with a warning while that host is running, because it
# locks its DLLs; stop it and run again to include them.

set -u

ROOT="$(git rev-parse --show-toplevel)" || exit 2
cd "$ROOT" || exit 2

BASE_BRANCH="origin/integrate/all-features"
FULL=0
DRY=0
while [ $# -gt 0 ]; do
  case "$1" in
    --base) BASE_BRANCH="$2"; shift 2 ;;
    --full) FULL=1; shift ;;
    --dry-run) DRY=1; shift ;;
    -h|--help) sed -n '2,25p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

NPM=npm
command -v npm >/dev/null 2>&1 || NPM=npm.cmd

# ---- Results ----
NAMES=()
RESULTS=()
FAILED=0

run() { # run <name> <directory> <command...>
  local name="$1" dir="$2"; shift 2
  if [ "$DRY" = 1 ]; then
    local cmd="$*"
    [ ${#cmd} -gt 160 ] && cmd="${cmd:0:160}..."
    printf '  would run  %-40s (in %s) %s\n' "$name" "$dir" "$cmd"
    return
  fi
  printf '\n==> %s\n' "$name"
  local start=$SECONDS
  if (cd "$dir" && "$@"); then
    RESULTS+=("PASS  $(printf '%4ss' $((SECONDS - start)))  $name")
  else
    RESULTS+=("FAIL  $(printf '%4ss' $((SECONDS - start)))  $name")
    FAILED=1
  fi
}

skip() { RESULTS+=("SKIP         $1"); [ "$DRY" = 1 ] && printf '  would skip %s\n' "$1"; }

running() { # running <image name>: true while that process runs (Windows; elsewhere never)
  command -v tasklist >/dev/null 2>&1 || return 1
  tasklist 2>/dev/null | grep -qi "^$1"
}

API_RUNNING=0; running "Apex.Hrms.Api.exe" && API_RUNNING=1
MOBILE_RUNNING=0; running "Apex.Hrms.MobileApi.exe" && MOBILE_RUNNING=1

# The employee app. Flutter runs its own tests in parallel; the generated Dart files are not in git.
FLUTTER_READY=1
if ! command -v flutter >/dev/null 2>&1; then
  FLUTTER_READY=0; FLUTTER_WHY="flutter is not on the PATH"
elif [ ! -f hr_employee_app/lib/shared/models/submission_state.freezed.dart ]; then
  FLUTTER_READY=0; FLUTTER_WHY="generate the code first: dart run build_runner build --delete-conflicting-outputs"
fi

# ---- Full run ----
if [ "$FULL" = 1 ]; then
  echo "Full run: every suite."
  run "UI lint" ui "$NPM" run lint
  run "UI format" ui "$NPM" run format:check
  run "UI unit tests" ui "$NPM" run test:ci
  run "UI build" ui "$NPM" run build
  if [ "$API_RUNNING" = 1 ]; then
    skip "API solution (Apex.Hrms.Api is running and locks its DLLs: stop it)"
    for p in Domain Application Infrastructure; do
      run "API $p tests" api dotnet test "tests/Apex.Hrms.$p.Tests" -nologo -v q
    done
  else
    run "API build (zero warnings)" api dotnet build Apex.Hrms.slnx -nologo -v q
    run "API tests" api dotnet test Apex.Hrms.slnx -nologo -v q --no-build
  fi
  if [ "$MOBILE_RUNNING" = 1 ]; then
    skip "Mobile solution (Apex.Hrms.MobileApi is running: stop it)"
  else
    run "Mobile tests" mobile-api dotnet test Apex.Hrms.MobileApi.slnx -nologo -v q
  fi
  if [ "$FLUTTER_READY" = 1 ]; then
    run "Flutter analyze" hr_employee_app flutter analyze
    run "Flutter tests" hr_employee_app flutter test
  else
    skip "Flutter analyze and tests ($FLUTTER_WHY)"
  fi
  run "SQL project build" . dotnet build "HR DBPJ/HR DBPJ.sqlproj" -nologo -v q
else
  # ---- What changed ----
  MERGE_BASE="$(git merge-base HEAD "$BASE_BRANCH" 2>/dev/null)" || {
    echo "No merge base with $BASE_BRANCH (git fetch first, or pass --base)." >&2; exit 2; }
  mapfile -t CHANGED < <({
    git diff --name-only "$MERGE_BASE"
    git ls-files --others --exclude-standard
  } | sort -u)
  # Keep files that still exist (a deleted file has nothing to lint).
  EXISTING=()
  for f in "${CHANGED[@]}"; do [ -f "$f" ] && EXISTING+=("$f"); done
  if [ ${#CHANGED[@]} -eq 0 ]; then echo "Nothing changed since $BASE_BRANCH."; exit 0; fi
  echo "Changed since $BASE_BRANCH (${MERGE_BASE:0:7}): ${#CHANGED[@]} file(s)."

  # ---- UI ----
  UI_FILES=(); LINT_FILES=()
  for f in "${EXISTING[@]}"; do
    case "$f" in
      ui/screenshots/*) ;;
      ui/*.ts|ui/*.html|ui/*.scss|ui/*.css|ui/*.json|ui/*.js|ui/*.mjs|ui/*.md) UI_FILES+=("${f#ui/}") ;;
    esac
  done
  for f in "${UI_FILES[@]}"; do
    case "$f" in src/*.ts|src/*.html) LINT_FILES+=("$f") ;; esac
  done
  UI_ALL=0; UI_INCLUDES=()
  for f in "${CHANGED[@]}"; do
    case "$f" in
      ui/e2e/*|ui/e2e-api/*|ui/screenshots/*|ui/*.md) ;;
      ui/src/app/features/*)
        x="${f#ui/src/app/features/}"; x="${x%%/*}"
        [ -d "ui/src/app/features/$x" ] && UI_INCLUDES+=("src/app/features/$x/**/*.spec.ts") ;;
      ui/src/app/mock-services/*|ui/src/app/api-services/*|ui/src/app/mock-data/*)
        rest="${f#ui/src/app/}"; top="${rest%%/*}"; x="${rest#*/}"
        if [ "$x" = "${x%%/*}" ]; then UI_ALL=1; else
          x="${x%%/*}"
          UI_INCLUDES+=("src/app/$top/$x/**/*.spec.ts")
          [ -d "ui/src/app/features/$x" ] && UI_INCLUDES+=("src/app/features/$x/**/*.spec.ts")
        fi ;;
      ui/*) UI_ALL=1 ;;
    esac
  done
  if [ ${#UI_FILES[@]} -gt 0 ] || [ ${#UI_INCLUDES[@]} -gt 0 ] || [ "$UI_ALL" = 1 ]; then
    [ ${#LINT_FILES[@]} -gt 0 ] && run "UI lint (${#LINT_FILES[@]} changed file(s))" ui npx eslint "${LINT_FILES[@]}"
    [ ${#UI_FILES[@]} -gt 0 ] && run "UI format (${#UI_FILES[@]} changed file(s))" ui npx prettier --check --ignore-unknown "${UI_FILES[@]}"
    if [ "$UI_ALL" = 1 ]; then
      run "UI unit tests (all: shared code changed)" ui "$NPM" run test:ci
    elif [ ${#UI_INCLUDES[@]} -gt 0 ]; then
      mapfile -t UI_INCLUDES < <(printf '%s\n' "${UI_INCLUDES[@]}" | sort -u)
      ARGS=(); for i in "${UI_INCLUDES[@]}"; do ARGS+=(--include "$i"); done
      run "UI unit tests (${UI_INCLUDES[*]})" ui "$NPM" run test:ci -- "${ARGS[@]}"
    fi
  fi

  # ---- API ----
  AREAS_DIR="api/src/Apex.Hrms.Application"
  KNOWN_AREAS=()
  for d in "$AREAS_DIR"/*/; do
    a="$(basename "$d")"
    case "$a" in bin|obj|Abstractions|UseCases|References) ;; *) KNOWN_AREAS+=("$a") ;; esac
  done
  API_CHANGED=0; API_HOST=0; API_UNFILTERED=0; AREAS=()
  area_of() { # the area a file belongs to, from its folder or its name; empty when none
    local path="$1" part name a
    part="$(printf '%s' "$path" | cut -d/ -f4)"   # api/src|tests/<project>/<part>/...
    for a in "${KNOWN_AREAS[@]}"; do [ "$part" = "$a" ] && { echo "$a"; return; }; done
    name="$(basename "$path")"
    for a in "${KNOWN_AREAS[@]}"; do case "$name" in *"$a"*) echo "$a"; return ;; esac; done
    case "$name" in
      *Payslip*) echo Payroll ;;
      *Kpi*) echo Performance ;;
    esac
  }
  for f in "${CHANGED[@]}"; do
    case "$f" in
      api/*.md|api/tests/Apex.Hrms.IntegrationTests/*) ;;
      api/src/Apex.Hrms.Api/*|api/tests/Apex.Hrms.Api.Tests/*) API_CHANGED=1; API_HOST=1 ;;
      api/src/*|api/tests/*)
        API_CHANGED=1
        a="$(area_of "$f")"
        if [ -n "$a" ]; then AREAS+=("$a"); else API_UNFILTERED=1; fi ;;
      api/*) API_CHANGED=1; API_UNFILTERED=1 ;;
    esac
  done
  if [ "$API_CHANGED" = 1 ]; then
    FILTER=()
    if [ "$API_UNFILTERED" = 0 ] && [ ${#AREAS[@]} -gt 0 ]; then
      mapfile -t AREAS < <(printf '%s\n' "${AREAS[@]}" | sort -u)
      expr=""; for a in "${AREAS[@]}"; do expr="${expr:+$expr|}FullyQualifiedName~$a"; done
      FILTER=(--filter "$expr")
      label=" (${AREAS[*]})"
    else
      label=""
    fi
    for p in Domain Application Infrastructure; do
      run "API $p tests$label" api dotnet test "tests/Apex.Hrms.$p.Tests" -nologo -v q "${FILTER[@]}"
    done
    if [ "$API_RUNNING" = 1 ]; then
      skip "API architecture tests (Apex.Hrms.Api is running and locks its DLLs: stop it)"
      [ "$API_HOST" = 1 ] && skip "Apex.Hrms.Api.Tests (Apex.Hrms.Api is running)"
    else
      run "API architecture tests" api dotnet test tests/Apex.Hrms.ArchitectureTests -nologo -v q
      [ "$API_HOST" = 1 ] && run "Apex.Hrms.Api.Tests" api dotnet test tests/Apex.Hrms.Api.Tests -nologo -v q
    fi
  fi

  # ---- Mobile API (also when the shared HRMS code changed) ----
  MOBILE=0; MOBILE_HOST=0
  for f in "${CHANGED[@]}"; do
    case "$f" in
      mobile-api/*.md|mobile-api/tests/Apex.Hrms.MobileApi.IntegrationTests/*) ;;
      mobile-api/src/Apex.Hrms.MobileApi/*|mobile-api/tests/Apex.Hrms.MobileApi.Tests/*) MOBILE=1; MOBILE_HOST=1 ;;
      mobile-api/*) MOBILE=1 ;;
      api/src/Apex.Hrms.Domain/*|api/src/Apex.Hrms.Application/*|api/src/Apex.Hrms.Infrastructure/*) MOBILE=1 ;;
    esac
  done
  if [ "$MOBILE" = 1 ]; then
    if [ "$MOBILE_RUNNING" = 1 ]; then
      skip "Mobile tests (Apex.Hrms.MobileApi is running and locks its DLLs: stop it)"
    else
      run "Mobile unit tests" mobile-api dotnet test tests/Apex.Hrms.Mobile.UnitTests -nologo -v q
      [ "$MOBILE_HOST" = 1 ] && run "Apex.Hrms.MobileApi.Tests" mobile-api dotnet test tests/Apex.Hrms.MobileApi.Tests -nologo -v q
    fi
  fi

  # ---- Employee app (Flutter) ----
  APP=0; APP_ALL=0; APP_TESTS=()
  for f in "${CHANGED[@]}"; do
    case "$f" in
      hr_employee_app/*.md|hr_employee_app/integration_test/*) ;;
      hr_employee_app/lib/features/*|hr_employee_app/test/features/*)
        APP=1
        x="${f#hr_employee_app/*/features/}"; x="${x%%/*}"
        # A feature without its own tests is covered by the router and screenshot tests: run them all.
        if [ -n "$(find "hr_employee_app/test/features/$x" -name '*_test.dart' 2>/dev/null | head -1)" ]; then
          APP_TESTS+=("test/features/$x")
        else APP_ALL=1; fi ;;
      hr_employee_app/lib/*|hr_employee_app/test/*|hr_employee_app/assets/*|hr_employee_app/pubspec.*|hr_employee_app/*.yaml)
        APP=1; APP_ALL=1 ;;
    esac
  done
  if [ "$APP" = 1 ]; then
    if [ "$FLUTTER_READY" = 0 ]; then
      skip "Flutter analyze and tests ($FLUTTER_WHY)"
    else
      run "Flutter analyze" hr_employee_app flutter analyze
      if [ "$APP_ALL" = 1 ]; then
        run "Flutter tests (all)" hr_employee_app flutter test
      else
        mapfile -t APP_TESTS < <(printf '%s\n' "${APP_TESTS[@]}" | sort -u)
        # The router test compiles every screen, so a change that breaks another feature still shows.
        run "Flutter tests (${APP_TESTS[*]})" hr_employee_app flutter test test/app_router_test.dart "${APP_TESTS[@]}"
      fi
    fi
  fi

  # ---- SQL project ----
  for f in "${CHANGED[@]}"; do
    case "$f" in "HR DBPJ/"*)
      run "SQL project build" . dotnet build "HR DBPJ/HR DBPJ.sqlproj" -nologo -v q
      break ;;
    esac
  done
fi

# ---- Summary ----
[ "$DRY" = 1 ] && exit 0
echo
echo "Summary"
if [ ${#RESULTS[@]} -eq 0 ]; then
  echo "  No checks apply to these changes (docs, seeds or other files only)."
else
  printf '  %s\n' "${RESULTS[@]}"
fi
[ "$FULL" = 0 ] && echo "  Not run here: UI build, E2E and integration tests (scripts/check-changed.sh --full, or CI)."
exit $FAILED
