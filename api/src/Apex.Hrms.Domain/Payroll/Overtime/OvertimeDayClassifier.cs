using Apex.Hrms.Domain.Attendance;

namespace Apex.Hrms.Domain.Payroll.Overtime;

/// <summary>The kind of day a date is for one employee, and the lengths of shifts.</summary>
public static class OvertimeDayClassifier
{
    /// <summary>
    /// A holiday that applies to the company wins; otherwise a day that is not a working day of the employee's schedule
    /// (<see cref="ScheduledDay.IsWorkDay"/>: a day the shift does not work, a rotation's days off, the business weekend without a
    /// shift) is a rest day; otherwise it is a normal day.
    /// </summary>
    public static OvertimeDayType Classify(DateOnly date, int companyId, ScheduledDay day, IEnumerable<Holiday> holidays)
    {
        // Under the save rules at most one holiday on a date applies to a company.
        if (holidays.FirstOrDefault(candidate => candidate.Date == date && candidate.AppliesToCompany(companyId)) is { } holiday)
        {
            return holiday.Type == Holiday.CompanyType ? OvertimeDayType.CompanyHoliday : OvertimeDayType.PublicHoliday;
        }

        return day.IsWorkDay ? OvertimeDayType.Normal : OvertimeDayType.RestDay;
    }

    /// <summary>The length of a shift in minutes, break included; over midnight when the end is not after the start.</summary>
    public static int LengthMinutes(Shift shift)
    {
        var start = AttendanceRules.ToMinutes(shift.StartTime);
        var end = AttendanceRules.ToMinutes(shift.EndTime);
        return end > start ? end - start : end - start + 1440;
    }

    /// <summary>The hours of a shift without its break.</summary>
    public static decimal HoursOf(Shift shift) => (LengthMinutes(shift) - shift.BreakMinutes) / 60m;
}
