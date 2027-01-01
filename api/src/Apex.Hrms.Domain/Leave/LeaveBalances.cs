using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Domain.Leave;

/// <summary>One leave type's figures for one employee and year.</summary>
/// <param name="LeaveTypeId">The leave type.</param>
/// <param name="Code">The type's code.</param>
/// <param name="Name">The type's name.</param>
/// <param name="Color">The type's display colour.</param>
/// <param name="Entitled">Days granted for the year (after policy, accrual and service rules), including the days carried in.</param>
/// <param name="Taken">Days of approved leave that starts in the year, without the days the sandwich rule made unpaid.</param>
/// <param name="Pending">Days of submitted leave, not yet decided.</param>
/// <param name="Available">Entitled minus taken minus pending, never below zero.</param>
/// <param name="CarriedForward">The part of <paramref name="Entitled"/> that came over from earlier years (0 without carry forward).</param>
public sealed record LeaveBalanceLine(
    int LeaveTypeId,
    string Code,
    string Name,
    string Color,
    decimal Entitled,
    decimal Taken,
    decimal Pending,
    decimal Available,
    decimal CarriedForward = 0);

/// <summary>
/// Balances are never stored: they are worked out from the leave applications whenever they are asked for. Only active
/// types the employee is eligible for are returned. Leave counts in the year it starts.
/// <para>
/// Carry forward: a type with <see cref="LeaveType.CarryForward"/> moves what is left at the end of a year (entitled,
/// including what came into that year, minus taken and pending) into the next year, at most
/// <see cref="LeaveType.MaxCarryForwardDays"/>. It is worked out year by year from <c>firstYear</c> (the year the
/// employee started), so what was carried in earlier is used up first and only the rest can move on. The carried days
/// are part of the year's entitlement; <see cref="LeaveBalanceLine.CarriedForward"/> says how many they are.
/// </para>
/// </summary>
public static class LeaveBalances
{
    /// <param name="types">The leave types.</param>
    /// <param name="applications">The employee's applications of <paramref name="year"/>, and of earlier years for carry forward.</param>
    /// <param name="gender">The employee's gender, for types limited to one.</param>
    /// <param name="year">The year to work out.</param>
    /// <param name="entitlementFor">The year's own entitlement of a type.</param>
    /// <param name="entitlementOfYear">
    /// The own entitlement of a type in an earlier year (worked out as of its last day). Null means no carry forward.
    /// </param>
    /// <param name="firstYear">The first year anything can be carried from. Without it, none is.</param>
    public static IReadOnlyList<LeaveBalanceLine> Compute(
        IEnumerable<LeaveType> types,
        IEnumerable<LeaveApplication> applications,
        Gender gender,
        int year,
        Func<LeaveType, decimal> entitlementFor,
        Func<LeaveType, int, decimal>? entitlementOfYear = null,
        int? firstYear = null)
    {
        var all = applications.ToList();
        var inYear = all.Where(application => application.StartDate?.Year == year).ToList();
        return
        [
            .. types
                .Where(type => type.Status == RecordStatus.Active && (type.EligibleGender is null || type.EligibleGender == gender))
                .Select(type =>
                {
                    var mine = inYear.Where(application => application.LeaveTypeId == type.Id).ToList();
                    var taken = Sum(mine, LeaveStatus.Approved);
                    var pending = Sum(mine, LeaveStatus.Submitted);
                    var carried = entitlementOfYear is not null && firstYear is { } start
                        ? CarriedInto(type, all.Where(application => application.LeaveTypeId == type.Id).ToList(), year, start, entitlementOfYear)
                        : 0m;
                    var entitled = entitlementFor(type) + carried;
                    return new LeaveBalanceLine(
                        type.Id,
                        type.Code,
                        type.Name,
                        type.Color,
                        entitled,
                        taken,
                        pending,
                        Math.Max(0, entitled - taken - pending),
                        carried);
                }),
        ];
    }

    /// <summary>The days that come into <paramref name="year"/> from the years since <paramref name="firstYear"/>.</summary>
    private static decimal CarriedInto(
        LeaveType type,
        List<LeaveApplication> mine,
        int year,
        int firstYear,
        Func<LeaveType, int, decimal> entitlementOfYear)
    {
        if (!type.CarryForward || type.MaxCarryForwardDays <= 0)
        {
            return 0;
        }

        var carried = 0m;
        for (var earlier = firstYear; earlier < year; earlier++)
        {
            var inThatYear = mine.Where(application => application.StartDate?.Year == earlier).ToList();
            var used = Sum(inThatYear, LeaveStatus.Approved) + Sum(inThatYear, LeaveStatus.Submitted);
            var left = Math.Max(0, entitlementOfYear(type, earlier) + carried - used);
            carried = Math.Min(type.MaxCarryForwardDays, left);
        }

        return carried;
    }

    private static decimal Sum(IEnumerable<LeaveApplication> applications, LeaveStatus status) =>
        applications.Where(application => application.Status == status).Sum(application => application.BalanceDays);
}
