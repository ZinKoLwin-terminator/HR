using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Domain.Payroll.Overtime;

/// <summary>The kind of day a date is for one employee, and the shift in force on it.</summary>
public static class OvertimeDayClassifier
{
    /// <summary>
    /// A holiday that applies to the company wins; otherwise a day the shift in force does not work is a rest day (the business
    /// weekend without a shift); otherwise it is a normal day.
    /// </summary>
    public static OvertimeDayType Classify(
        DateOnly date,
        int companyId,
        Shift? shift,
        IEnumerable<Holiday> holidays,
        IReadOnlySet<DayOfWeek> weekendDays)
    {
        // Under the save rules at most one holiday on a date applies to a company.
        if (holidays.FirstOrDefault(candidate => candidate.Date == date && candidate.AppliesToCompany(companyId)) is { } holiday)
        {
            return holiday.Type == Holiday.CompanyType ? OvertimeDayType.CompanyHoliday : OvertimeDayType.PublicHoliday;
        }

        var works = shift is null ? !weekendDays.Contains(date.DayOfWeek) : shift.WorksOn(date);
        return works ? OvertimeDayType.Normal : OvertimeDayType.RestDay;
    }

    /// <summary>
    /// The shift in force on <paramref name="date"/>: that of the latest timeline row starting on or before it (applied or still
    /// scheduled; null when the row removed the shift), else the employee's current one.
    /// </summary>
    public static int? ShiftIdOn(int? currentShiftId, IEnumerable<EmployeeShiftAssignment>? timeline, DateOnly date) =>
        timeline?.Where(row => row.EffectiveFrom <= date).OrderBy(row => row.EffectiveFrom).ThenBy(row => row.Id).LastOrDefault() is { } row
            ? row.ShiftId
            : currentShiftId;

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
