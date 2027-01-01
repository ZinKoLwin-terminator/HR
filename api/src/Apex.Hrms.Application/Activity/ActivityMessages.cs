using System.Globalization;

namespace Apex.Hrms.Application.Activity;

/// <summary>
/// The wording of the activity feed, ported from the frontend mock services so both feeds read alike. A subject is an
/// id or a code (a name for records that are not people), never personal data: the mock names employees, the API
/// uses the employee code.
/// </summary>
public static class ActivityMessages
{
    /// <summary>The generic CRUD wording: <c>Department "Engineering" created</c>.</summary>
    public static string Created(string label, string subject) => $"{label} \"{subject}\" created";

    public static string Updated(string label, string subject) => $"{label} \"{subject}\" updated";

    public static string Deleted(string label, string subject) => $"{label} \"{subject}\" deleted";

    /// <summary>
    /// An account was linked to its employee: <c>User #12 "Ada Test" linked to employee EMP-0007</c>. The account id tells the
    /// account apart from the employee, whose name it now carries; never the email.
    /// </summary>
    public static string UserLinkedToEmployee(int accountId, string displayName, string employeeCode) =>
        $"User #{accountId.ToString(CultureInfo.InvariantCulture)} \"{displayName}\" linked to employee {employeeCode}";

    /// <summary>A leave application moved on: <c>LV-2026-0004 submitted for approval</c>.</summary>
    public static string LeaveSubmitted(string applicationNo) => $"{applicationNo} submitted for approval";

    /// <summary>Approved or rejected: the decision in lower case, as the mock writes it.</summary>
    public static string LeaveDecided(string applicationNo, string decision) =>
        $"{applicationNo} {decision.ToLowerInvariant()}";

    public static string LeaveCancelled(string applicationNo) => $"{applicationNo} cancelled";

    public static string LeaveUnpaidDaysWaived(string applicationNo) => $"{applicationNo} unpaid days kept paid";

    public static string LeaveUnpaidDaysRefreshed(string applicationNo) => $"{applicationNo} unpaid days worked out again";

    /// <summary>A punch: <c>EMP-0007 checked in at 09:02</c> (the mock names the employee; the API uses the code).</summary>
    public static string Punch(string employeeCode, bool checkIn, TimeOnly time) =>
        $"{employeeCode} checked {(checkIn ? "in" : "out")} at {time.ToString("HH:mm", CultureInfo.InvariantCulture)}";

    /// <summary>
    /// Employees moved to a shift: <c>Shift "Morning" assigned to EMP001, EMP002 from 2026-12-01</c> (today: <c>from today</c>).
    /// Employees are named by code; after ten codes the rest are counted.
    /// </summary>
    public static string ShiftAssigned(string shiftName, IReadOnlyList<string> employeeCodes, DateOnly effectiveFrom, DateOnly today)
    {
        var from = effectiveFrom == today ? "today" : effectiveFrom.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        return $"Shift \"{shiftName}\" assigned to {EmployeeCodes(employeeCodes)} from {from}";
    }

    /// <summary>
    /// Employees moved to a rotation pattern: <c>Rotation "Two-week day/night" assigned to EMP001, EMP002 from 2027-01-04</c> (today:
    /// <c>from today</c>). Employees are named by code; after ten codes the rest are counted. The cycle start is not part of it.
    /// </summary>
    public static string RotationAssigned(string patternName, IReadOnlyList<string> employeeCodes, DateOnly effectiveFrom, DateOnly today)
    {
        var from = effectiveFrom == today ? "today" : effectiveFrom.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        return $"Rotation \"{patternName}\" assigned to {EmployeeCodes(employeeCodes)} from {from}";
    }

    /// <summary>One scheduled shift move was cancelled before it started: <c>Shift move of EMP012 from 2027-01-04 cancelled</c>.</summary>
    public static string ScheduledShiftCancelled(string employeeCode, DateOnly effectiveFrom) =>
        $"Shift move of {employeeCode} from {effectiveFrom.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)} cancelled";

    /// <summary>A record was made active: <c>Rotation pattern "Two-week day/night" activated</c>.</summary>
    public static string Activated(string label, string subject) => $"{label} \"{subject}\" activated";

    /// <summary>A record was made inactive: <c>Rotation pattern "Two-week day/night" deactivated</c>.</summary>
    public static string Deactivated(string label, string subject) => $"{label} \"{subject}\" deactivated";

    /// <summary>Scheduled shift moves that fell due were applied: <c>2 scheduled shift move(s) applied: EMP001, EMP002</c>.</summary>
    public static string ShiftMovesApplied(IReadOnlyList<string> employeeCodes) =>
        $"{employeeCodes.Count.ToString(CultureInfo.InvariantCulture)} scheduled shift move(s) applied: {EmployeeCodes(employeeCodes)}";

    /// <summary>An attendance adjustment decided: <c>ADJ-0004 approved for 2026-11-09</c>.</summary>
    public static string AdjustmentDecided(string label, string decision, DateOnly date) =>
        $"{label} {decision.ToLowerInvariant()} for {date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)}";

    /// <summary>
    /// Adjustment requests filed for many employees at once: <c>3 adjustment requests filed for 2026-11-09</c> (one:
    /// <c>1 adjustment request filed for 2026-11-09</c>). No names: the entries of the request list say who.
    /// </summary>
    public static string AdjustmentsFiled(int count, DateOnly date) =>
        $"{count.ToString(CultureInfo.InvariantCulture)} adjustment {(count == 1 ? "request" : "requests")} filed for {date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)}";

    /// <summary>An overtime request decided: <c>OT-0004 approved</c>.</summary>
    public static string OvertimeDecided(string label, string decision) => $"{label} {decision.ToLowerInvariant()}";

    /// <summary>A job opening was moved by a command: <c>Job opening "JOB-2026-007 Backend Engineer" set to On Hold</c>.</summary>
    public static string JobOpeningStatusSet(string subject, string status) => $"Job opening \"{subject}\" set to {status}";

    /// <summary>An opening became Filled (<c>filled</c>) or Open again (<c>reopened</c>) because of a selection.</summary>
    public static string JobOpeningFilled(string subject) => $"Job opening \"{subject}\" filled";

    public static string JobOpeningReopened(string subject) => $"Job opening \"{subject}\" reopened";

    /// <summary>An application moved to a stage: <c>Ada Test for Backend Engineer moved to Screening</c>.</summary>
    public static string StageMoved(string applicationLabel, string stage) => $"{applicationLabel} moved to {stage}";

    /// <summary>Do-not-rehire list changes: the employee code only, never the reason.</summary>
    public static string AddedToDoNotRehire(string employeeCode) => $"Employee {employeeCode} added to the do-not-rehire list";

    public static string RemovedFromDoNotRehire(string employeeCode) => $"Employee {employeeCode} removed from the do-not-rehire list";

    /// <summary>A new profile photo was uploaded: <c>Employee "EMP001" photo changed</c>. Nothing about the file.</summary>
    public static string PhotoChanged(string label, string subject) => $"{label} \"{subject}\" photo changed";

    /// <summary>The profile photo was removed: <c>Employee "EMP001" photo removed</c>.</summary>
    public static string PhotoRemoved(string label, string subject) => $"{label} \"{subject}\" photo removed";

    /// <summary>A company logo was uploaded: <c>Company "YN Group" logo changed</c>. Nothing about the file.</summary>
    public static string LogoChanged(string label, string subject) => $"{label} \"{subject}\" logo changed";

    /// <summary>A company logo was removed: <c>Company "YN Group" logo removed</c>.</summary>
    public static string LogoRemoved(string label, string subject) => $"{label} \"{subject}\" logo removed";

    /// <summary>
    /// How an employee's salary is paid changed: <c>Payment method of "EMP038" changed to Cash</c>. The employee code and the new
    /// method only, never anything about the bank account.
    /// </summary>
    public static string PaymentMethodChanged(string employeeCode, string paymentMethod) =>
        $"Payment method of \"{employeeCode}\" changed to {paymentMethod}";

    /// <summary>
    /// The check-in place rule of an employee changed: <c>"EMP038" may now check in from any place</c> or
    /// <c>"EMP038" must check in at the branch again</c>.
    /// </summary>
    public static string AttendanceLocationChanged(string employeeCode, bool anyLocation) => anyLocation
        ? $"\"{employeeCode}\" may now check in from any place"
        : $"\"{employeeCode}\" must check in at the branch again";

    /// <summary>An employee's salary bank account was set or replaced: <c>Bank account of "EMP038" updated</c>. Never the bank or the number.</summary>
    public static string BankAccountUpdated(string employeeCode) => $"Bank account of \"{employeeCode}\" updated";

    /// <summary>An administrator approved a hire although the candidate matches the list: the application, never the reason or the employee.</summary>
    public static string HireApprovedDespiteMatch(string applicationNo) =>
        $"Hire of {applicationNo} approved despite a do-not-rehire match";

    /// <summary>At most ten codes, then the rest counted: <c>EMP001, EMP002 ... EMP010 and 3 more</c>.</summary>
    private static string EmployeeCodes(IReadOnlyList<string> employeeCodes)
    {
        const int Listed = 10;
        var codes = string.Join(", ", employeeCodes.Take(Listed));
        return employeeCodes.Count > Listed
            ? $"{codes} and {(employeeCodes.Count - Listed).ToString(CultureInfo.InvariantCulture)} more"
            : codes;
    }
}
