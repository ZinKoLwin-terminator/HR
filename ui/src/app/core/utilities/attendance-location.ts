// Where an employee may check in. By default the geofence of the branch decides (the own branch and the other
// branches of the company that check locations). HR can let one employee check in from any place: the position is
// still logged, but a check-in is never refused for it. The server enforces; this file is the wording and the
// form choice.

/** The form choice: `Branch` = the rule of the branch, `Anywhere` = any place. */
export type AttendanceLocation = 'Branch' | 'Anywhere';

export const ATTENDANCE_LOCATIONS: readonly { value: AttendanceLocation; label: string }[] = [
  { value: 'Branch', label: 'Branch rule' },
  { value: 'Anywhere', label: 'Any place' },
];

export const DEFAULT_ATTENDANCE_LOCATION: AttendanceLocation = 'Branch';

/** The API flag as the form choice. */
export function attendanceLocationOf(
  allowAnyLocation: boolean | null | undefined,
): AttendanceLocation {
  return allowAnyLocation ? 'Anywhere' : 'Branch';
}

/** The form choice as the API flag. */
export function allowsAnyLocation(value: unknown): boolean {
  return value === 'Anywhere';
}

/** Short text for the profile. */
export function attendanceLocationLabel(allowAnyLocation: boolean | null | undefined): string {
  return allowAnyLocation ? 'Any place' : 'Branch rule';
}

/** The API's refusal (403) when someone changes their own check-in place. */
export const OWN_ATTENDANCE_LOCATION_MESSAGE = 'You cannot change your own check-in place.';

/** The hint under the field. */
export function attendanceLocationHint(value: unknown): string {
  return allowsAnyLocation(value)
    ? 'May check in from any place. The position is still recorded, and a check-in is never refused for it.'
    : 'Checks in at the own branch or another branch of the company that checks locations.';
}
