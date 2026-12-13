using System.Linq.Expressions;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Performance;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.Application.Security;

// Row-level scoping of the per-employee data: see SelfService for the tiers. The scope is applied inside the database
// query by every read, update, delete and command, so a record outside it is simply "not found" (404).

internal sealed class LeaveApplicationScope(SelfService self) : IAccessScope<LeaveApplication>
{
    public Expression<Func<LeaveApplication, bool>> PredicateFor(ICurrentUser user) =>
        self.Rows<LeaveApplication>("leave", ids => application => ids.Contains(application.EmployeeId));
}

internal sealed class AttendanceRecordScope(SelfService self) : IAccessScope<AttendanceRecord>
{
    public Expression<Func<AttendanceRecord, bool>> PredicateFor(ICurrentUser user) =>
        self.Rows<AttendanceRecord>("attendance", ids => record => ids.Contains(record.EmployeeId));
}

internal sealed class AttendanceAdjustmentScope(SelfService self) : IAccessScope<AttendanceAdjustment>
{
    public Expression<Func<AttendanceAdjustment, bool>> PredicateFor(ICurrentUser user) =>
        self.Rows<AttendanceAdjustment>("attendance", ids => adjustment => ids.Contains(adjustment.EmployeeId));
}

internal sealed class OvertimeRecordScope(SelfService self) : IAccessScope<OvertimeRecord>
{
    public Expression<Func<OvertimeRecord, bool>> PredicateFor(ICurrentUser user) =>
        self.Rows<OvertimeRecord>("attendance", ids => overtime => ids.Contains(overtime.EmployeeId));
}

/// <summary>Employees: everyone for HR and payroll staff, otherwise the caller and their direct reports.</summary>
internal sealed class EmployeeAccessScope(SelfService self) : IAccessScope<Employee>
{
    public Expression<Func<Employee, bool>> PredicateFor(ICurrentUser user) =>
        self.EmployeeRows<Employee>(ids => employee => ids.Contains(employee.Id));
}

/// <summary>Employee documents follow the employee they belong to.</summary>
internal sealed class EmployeeDocumentScope(SelfService self) : IAccessScope<EmployeeDocument>
{
    public Expression<Func<EmployeeDocument, bool>> PredicateFor(ICurrentUser user) =>
        self.EmployeeRows<EmployeeDocument>(ids => document => ids.Contains(document.EmployeeId));
}

/// <summary>Payslips: payroll:Approve sees all, anyone else only their own.</summary>
internal sealed class PayslipScope(SelfService self) : IAccessScope<Payslip>
{
    public Expression<Func<Payslip, bool>> PredicateFor(ICurrentUser user) =>
        self.SalaryRows<Payslip>(ids => payslip => ids.Contains(payslip.EmployeeId));
}

/// <summary>Salary assignments carry the same figures as payslips and follow the same rule.</summary>
internal sealed class SalaryAssignmentScope(SelfService self) : IAccessScope<SalaryAssignment>
{
    public Expression<Func<SalaryAssignment, bool>> PredicateFor(ICurrentUser user) =>
        self.SalaryRows<SalaryAssignment>(ids => assignment => ids.Contains(assignment.EmployeeId));
}

/// <summary>Pay items carry salary figures too and follow the same rule.</summary>
internal sealed class PayItemScope(SelfService self) : IAccessScope<PayItem>
{
    public Expression<Func<PayItem, bool>> PredicateFor(ICurrentUser user) =>
        self.SalaryRows<PayItem>(ids => item => ids.Contains(item.EmployeeId));
}

/// <summary>
/// KPI scorecards (module <c>kpi</c>, like leave): <c>kpi:Approve</c> with <c>employees:Edit</c> sees every scorecard (HR staff),
/// <c>kpi:Approve</c> alone the caller's own, those of their direct reports and every scorecard they were made the reviewer of
/// (managers), anyone else only their own. The reviewer is fixed when the plan is finalized: a manager who later stops being the
/// employee's manager still sees and reviews it, while the new manager sees it (a direct report) but cannot review it; only
/// scorecards finalized after the change name the new manager. Applied by the scorecard reads and by every submission and review action. The HR writes of the plan
/// (<c>kpi-setup</c>) are not scoped: HR plans every employee's scorecard. Items have no scope of their own: they are read through
/// their scorecard. A caller of the Own tier never sees a scorecard in Planning (HR's targets are still in progress): it does not
/// exist for them (404) until the plan is finalized. The Team and All tiers see Planning rows, their own included (a manager may
/// follow a report's plan; HR's assignment screens and company-wide figures need every row). Seeing one's own planned targets early
/// is accepted for those tiers: changing one's own plan is refused separately (AssignmentRules.EnsureNotOwnPlan).
/// </summary>
internal sealed class ScorecardScope(SelfService self) : IAccessScope<Scorecard>
{
    public Expression<Func<Scorecard, bool>> PredicateFor(ICurrentUser user)
    {
        var tier = self.TierOf("kpi");
        if (tier == AccessTier.Team && user.EmployeeId is { } own)
        {
            return self.Rows<Scorecard>("kpi", ids => scorecard => ids.Contains(scorecard.EmployeeId) || scorecard.ReviewerEmployeeId == own);
        }

        var rows = self.Rows<Scorecard>("kpi", ids => scorecard => ids.Contains(scorecard.EmployeeId));
        return tier == AccessTier.Own ? rows.And(scorecard => scorecard.Status != ScorecardStatus.Planning) : rows;
    }
}

internal static class OwnRecordScopeExtensions
{
    public static IServiceCollection AddOwnRecordScopes(this IServiceCollection services) => services
        .AddScoped<IAccessScope<LeaveApplication>, LeaveApplicationScope>()
        .AddScoped<IAccessScope<AttendanceRecord>, AttendanceRecordScope>()
        .AddScoped<IAccessScope<AttendanceAdjustment>, AttendanceAdjustmentScope>()
        .AddScoped<IAccessScope<OvertimeRecord>, OvertimeRecordScope>()
        .AddScoped<IAccessScope<Employee>, EmployeeAccessScope>()
        .AddScoped<IAccessScope<EmployeeDocument>, EmployeeDocumentScope>()
        .AddScoped<IAccessScope<Payslip>, PayslipScope>()
        .AddScoped<IAccessScope<SalaryAssignment>, SalaryAssignmentScope>()
        .AddScoped<IAccessScope<PayItem>, PayItemScope>()
        .AddScoped<IAccessScope<Scorecard>, ScorecardScope>();
}
