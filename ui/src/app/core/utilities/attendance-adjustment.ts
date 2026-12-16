import { Employee } from '../models/employee.models';

/** Most employees one bulk adjustment may name (same limit as the API). */
export const MAX_BULK_ADJUSTMENT_EMPLOYEES = 200;

/** Longest reason of an adjustment request. */
export const ADJUSTMENT_REASON_MAX_LENGTH = 250;

/** Whether the date falls between the joining date and the exit date (both included). */
export function employedOn(
  employee: Pick<Employee, 'joiningDate' | 'exitDate'>,
  date: string,
): boolean {
  return date >= employee.joiningDate && (!employee.exitDate || date <= employee.exitDate);
}

/**
 * The times a bulk adjustment asks for one employee: only the missing ones. A time the record
 * already has is left out (null), so it is not changed. Without a record both times are asked (only
 * the check-in when no check-out was given, which is allowed for today).
 */
export function missingTimes(
  record: { checkIn: string | null; checkOut: string | null } | undefined,
  checkIn: string,
  checkOut: string | null,
): { requestedCheckIn: string | null; requestedCheckOut: string | null } {
  return {
    requestedCheckIn: record?.checkIn ? null : checkIn,
    requestedCheckOut: record?.checkOut ? null : checkOut,
  };
}
