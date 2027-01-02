#!/usr/bin/env bash
# The emulator test integration_test/sandwich_leave_test.dart: leave on both sides of a weekend becomes unpaid.
# Same conditions as run-leaver-test.sh, which does the work: fictional data in HR_IntegrationTests, never in HR.
SUITE=sandwich exec bash "$(dirname "$0")/run-leaver-test.sh" "$@"
