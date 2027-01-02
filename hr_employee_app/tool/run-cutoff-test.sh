#!/usr/bin/env bash
# The emulator test integration_test/leave_cutoff_test.dart: leave asked for after the apply cutoff is refused.
# Same conditions as run-leaver-test.sh, which does the work: fictional data in HR_IntegrationTests, never in HR.
SUITE=cutoff exec bash "$(dirname "$0")/run-leaver-test.sh" "$@"
