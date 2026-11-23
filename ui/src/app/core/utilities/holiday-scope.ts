import { Holiday } from '../models/attendance.models';

/** The part of a holiday that decides who it applies to. */
type Scoped = Pick<Holiday, 'companyId'>;

/**
 * Same rule as the API: a holiday applies to an employee when it is for every company
 * (`companyId` null, which every Public holiday is) or for the employee's own company. An employee
 * with no known company only gets the holidays for every company.
 */
export function holidayAppliesTo(holiday: Scoped, companyId: number | null | undefined): boolean {
  // `?? null`: records saved in the browser before holidays had a company count as "all".
  const scope = holiday.companyId ?? null;
  return scope === null || scope === (companyId ?? null);
}

/**
 * Same rule as the API: two holidays on the same date clash when either is for every company or
 * both are for the same company. So a date holds one holiday for every company, or any number of
 * company holidays for different companies, and an employee has at most one holiday per date.
 */
export function holidayClash(a: number | null, b: number | null): boolean {
  return a === null || b === null || a === b;
}

/** The holidays that apply to an employee of `companyId`. */
export function holidaysFor<T extends Scoped>(
  holidays: readonly T[],
  companyId: number | null | undefined,
): T[] {
  return holidays.filter((h) => holidayAppliesTo(h, companyId));
}

/** Dates (yyyy-MM-dd) of the holidays that apply to an employee of `companyId`. */
export function holidayDatesFor(
  holidays: readonly (Scoped & Pick<Holiday, 'date'>)[],
  companyId: number | null | undefined,
): Set<string> {
  return new Set(holidaysFor(holidays, companyId).map((h) => h.date));
}

/**
 * Holiday dates per company, built once per company on first use: for loops over many employees
 * (payroll, leave), where most share a company.
 */
export function holidayDatesByCompany(
  holidays: readonly (Scoped & Pick<Holiday, 'date'>)[],
): (companyId: number | null | undefined) => Set<string> {
  const cache = new Map<number | null, Set<string>>();
  return (companyId) => {
    const key = companyId ?? null;
    let dates = cache.get(key);
    if (!dates) {
      dates = holidayDatesFor(holidays, key);
      cache.set(key, dates);
    }
    return dates;
  };
}
