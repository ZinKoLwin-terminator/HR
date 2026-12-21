using System.Globalization;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Payroll.Overtime;

namespace Apex.Hrms.Domain.Payroll;

/// <summary>
/// The days that lower an employee's attendance bonus in one month, by reason, in half days. <see cref="AbsentDates"/> are the
/// dates that counted (wholly or half) as absent; <see cref="Notes"/> say what counted on which date.
/// </summary>
public sealed record BonusCount(
    decimal Leave,
    decimal Absent,
    decimal NotEmployed,
    IReadOnlyList<DateOnly> AbsentDates,
    IReadOnlyList<string> Notes)
{
    /// <summary>The dates of <see cref="AbsentDates"/> that count half (half-day leave without a check-in for the other half).</summary>
    public IReadOnlyList<DateOnly> HalfAbsentDates { get; init; } = [];

    public decimal Total => Leave + Absent + NotEmployed;

    /// <summary>The absent days from <paramref name="from"/> to <paramref name="to"/>, both included.</summary>
    public decimal AbsentBetween(DateOnly from, DateOnly to) =>
        AbsentDates.Where(date => date >= from && date <= to).Sum(date => HalfAbsentDates.Contains(date) ? 0.5m : 1m);
}

/// <summary>
/// What the count of one month needs that is the same for everybody: the month, the last day whose attendance counts (the day
/// before today in the current month), the shifts by id, the holidays of the month, the business weekend and the rotation patterns
/// the timelines name.
/// </summary>
public sealed record AttendanceBonusCalendar(
    DateOnly MonthStart,
    DateOnly LastCountedDay,
    IReadOnlyDictionary<int, Shift> Shifts,
    IReadOnlyList<Holiday> Holidays,
    IReadOnlySet<DayOfWeek> WeekendDays,
    IReadOnlyList<RotationPattern>? Patterns = null)
{
    public DateOnly MonthEnd => MonthStart.AddMonths(1).AddDays(-1);

    /// <summary>
    /// What <see cref="ShiftSchedule"/> reads: the shifts, the patterns and the weekend. Built anew on every call: build it once per
    /// month and pass it to <see cref="AttendanceBonusDays.Count"/> for every person.
    /// </summary>
    public ShiftCatalog ToCatalog() => new(Shifts.Values, Patterns ?? [], WeekendDays);
}

/// <summary>
/// One employee as the count sees them: company, employment dates, the current shift and the shift timeline (applied and scheduled
/// rows), the attendance records of the month and the approved leave that overlaps it.
/// </summary>
public sealed record AttendanceBonusPerson(
    int CompanyId,
    DateOnly JoiningDate,
    DateOnly? ExitDate,
    int? ShiftId,
    IReadOnlyList<EmployeeShiftAssignment> Timeline,
    IReadOnlyList<AttendanceRecord> Records,
    IReadOnlyList<LeaveApplication> ApprovedLeaves);

/// <summary>
/// Counts the days that lower the attendance bonus, day by day. Only scheduled days count: a day is scheduled when it is a
/// normal day of the employee's schedule (<see cref="ShiftSchedule"/> and <see cref="OvertimeDayClassifier"/>: holidays that apply to
/// the company, days the shift does not work and a rotation's days off are never counted; without a shift, the business weekend is
/// off). On a scheduled day:
/// <list type="bullet">
/// <item>before joining or after exit: 1 not employed;</item>
/// <item>approved whole-day leave: 1 leave;</item>
/// <item>approved half-day leave: 0.5 leave, plus 0.5 absent when there is no check-in;</item>
/// <item>a record with a check-in (with or without a check-out): nothing;</item>
/// <item>no record, or a record without a check-in (status Absent among them): 1 absent.</item>
/// </list>
/// Days after <see cref="AttendanceBonusCalendar.LastCountedDay"/> are not over yet: only approved leave and days outside
/// employment count there. Lateness never counts. SAMPLE rule, confirmed for demonstration only.
/// </summary>
public static class AttendanceBonusDays
{
    /// <param name="person">The employee.</param>
    /// <param name="calendar">The month.</param>
    /// <param name="catalog">The calendar's catalog (<see cref="AttendanceBonusCalendar.ToCatalog"/>), built once for the whole month; null builds it here.</param>
    public static BonusCount Count(AttendanceBonusPerson person, AttendanceBonusCalendar calendar, ShiftCatalog? catalog = null)
    {
        decimal leave = 0m, absent = 0m, notEmployed = 0m;
        var absentDates = new List<DateOnly>();
        var halfAbsentDates = new List<DateOnly>();
        var notes = new List<string>();
        var records = person.Records.GroupBy(record => record.Date).ToDictionary(group => group.Key, group => group.First());
        catalog ??= calendar.ToCatalog();
        for (var date = calendar.MonthStart; date <= calendar.MonthEnd; date = date.AddDays(1))
        {
            if (!IsScheduled(person, calendar, date, catalog))
            {
                continue;
            }

            var day = date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            if (date < person.JoiningDate || person.ExitDate is { } exit && date > exit)
            {
                notEmployed += 1m;
                notes.Add($"{day} not employed");
                continue;
            }

            var past = date <= calendar.LastCountedDay;
            var checkedIn = records.TryGetValue(date, out var record) && record.CheckIn is not null;
            var onLeave = person.ApprovedLeaves.FirstOrDefault(item =>
                item.Status == LeaveStatus.Approved && item.StartDate <= date && item.EndDate >= date);
            if (onLeave is { HalfDay: false })
            {
                leave += 1m;
                notes.Add($"{day} leave");
            }
            else if (onLeave is not null)
            {
                leave += 0.5m;
                if (past && !checkedIn)
                {
                    absent += 0.5m;
                    absentDates.Add(date);
                    halfAbsentDates.Add(date);
                    notes.Add($"{day} half-day leave, half absent (no check-in)");
                }
                else
                {
                    notes.Add($"{day} half-day leave");
                }
            }
            else if (past && !checkedIn)
            {
                absent += 1m;
                absentDates.Add(date);
                notes.Add($"{day} absent");
            }
        }

        return new BonusCount(leave, absent, notEmployed, absentDates, notes) { HalfAbsentDates = halfAbsentDates };
    }

    /// <summary>A normal day of the employee's schedule on <paramref name="date"/> (<see cref="ShiftSchedule"/>; holidays and rest days are not).</summary>
    /// <param name="person">The employee.</param>
    /// <param name="calendar">The month.</param>
    /// <param name="date">The day.</param>
    /// <param name="catalog">The calendar's catalog, built once by a caller that asks about many days; null builds it here.</param>
    public static bool IsScheduled(AttendanceBonusPerson person, AttendanceBonusCalendar calendar, DateOnly date, ShiftCatalog? catalog = null)
    {
        var day = ShiftSchedule.DayOn(date, person.ShiftId, person.Timeline, catalog ?? calendar.ToCatalog());
        return OvertimeDayClassifier.Classify(date, person.CompanyId, day, calendar.Holidays) == OvertimeDayType.Normal;
    }
}
