using System.Globalization;
using System.Text.RegularExpressions;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

namespace Apex.Hrms.Infrastructure.Persistence;

/// <summary>
/// Translates SQL Server errors raised while saving into AppError values. The raw SQL message is only read to find
/// the constraint name (it follows the FK_, UQ_ and CK_ naming convention of the database project) and is never
/// copied into the result: it can contain the duplicate value, which may be personal data.
/// </summary>
internal static partial class SqlConflicts
{
    private const int UniqueIndexViolation = 2601;
    private const int UniqueConstraintViolation = 2627;
    private const int ConstraintConflict = 547;

    // THROW numbers raised by the payroll lock triggers in the database project (pay schema): an approved run and its
    // payslips are locked, a paid run is final. 51101 is the grievance case lock, 51102 the grievance file lock (grv schema), 51201
    // the rotation pattern step lock (att schema).
    private static readonly Dictionary<int, string> FinalityMessages = new Dictionary<int, string>
    {
        [51001] = "A paid payroll run is final, and an approved one can only be marked as paid or returned to draft.",
        [51002] = "Payslips of an approved or paid payroll run are locked.",
        [51003] = "Payslip lines of an approved or paid payroll run are locked.",
        [51004] = "Warnings of an approved or paid payroll run are locked.",
        [51005] = "Overtime details of an approved or paid payroll run are locked.",
        [51006] = "Fines of an approved or paid payroll run are locked.",
        [51007] = "Pay items of an approved or paid payroll run are locked.",
        // grv.TR_Case_ClosedIsFinal and grv.TR_Case_SubmittedIsFixed: a closed or archived grievance case, and what submission
        // fixes, cannot change. As for every SQL error, the trigger text is never copied into the answer.
        [51101] = "This grievance case can no longer be changed this way. Reload it and try again.",
        [51102] = "A file of a grievance case cannot be changed or removed.",
        // att.TR_RotationPatternStep_InUseIsFixed: the steps of a rotation pattern a shift timeline row names cannot change (a row
        // that names it was added after the API checked). The API's own check gives the same answer.
        [51201] = Domain.Attendance.RotationPattern.InUseStepsMessage,
    };

    // Check constraints whose name does not end in the field they guard.
    private static readonly Dictionary<string, string> CheckFields = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["CK_JobGrade_SalaryBand"] = "maxSalary",
        ["CK_JobGrade_MinSalary"] = "minSalary",
        ["CK_Position_ReportsToNotSelf"] = "reportsToPositionId",
        ["CK_Employee_ManagerNotSelf"] = "managerId",
        ["CK_Employee_ExitDateRequired"] = "exitDate",
        ["CK_Employee_EmergencyContactRelationship"] = "emergencyContact.relationship",
        ["CK_LeaveApplication_DateOrder"] = "endDate",
        ["CK_LeaveApplication_HalfDay"] = "endDate",
        ["CK_LeaveApplication_DatesTogether"] = "endDate",
        ["CK_LeaveApplication_Complete"] = "startDate",
        ["CK_LeaveApplication_Days"] = "endDate",
        ["CK_LeaveApplication_HalfDayPeriod"] = "halfDayPeriod",
        ["CK_LeaveApplication_RejectionReason"] = "remarks",
        ["CK_Template_DefaultTarget"] = "defaultTarget",
        ["CK_Template_Capped"] = "maxAchievementPct",
        ["CK_Template_Uncapped"] = "maxAchievementPct",
        ["CK_Template_LowerCapped"] = "maxAchievementPct",
        ["CK_Template_Rating"] = "maxRating",
        ["CK_Template_Boolean"] = "scoringMethod",
        ["CK_Template_Range"] = "rangeMax",
        ["CK_EvaluationPeriod_DateOrder"] = "endDate",
        ["CK_OvertimePolicy_Effective"] = "effectiveTo",
        ["CK_OvertimePolicy_Divisor"] = "divisorValue",
        ["CK_OvertimePolicy_RequestMinutes"] = "maxMinutes",
        ["CK_OvertimePolicy_Night"] = "nightRateValue",
        ["CK_OvertimePolicyRate_DayType"] = "rates",
        ["CK_OvertimePolicyRate_Range"] = "rates",
        ["CK_OvertimePolicyRate_RateType"] = "rates",
        ["CK_OvertimePolicyRate_Value"] = "rates",
        ["CK_EmployeeShiftAssignment_Rotation"] = "rotationAnchorDate",
    };

    private static readonly AppError ShiftJustChanged = AppError.Conflict("The shift of this employee was just changed. Reload and try again.");

    // Unique indexes and checks whose name does not end in a field, or that are conflicts rather than bad input.
    private static readonly Dictionary<string, AppError> NamedConstraints = new Dictionary<string, AppError>(StringComparer.Ordinal)
    {
        ["UQ_LeavePolicy_ActiveGroup"] = AppError.Validation(
            "An active policy already exists for this leave type, grade and employment type.",
            "leaveTypeId",
            "Another active policy covers the same group."),
        ["UQ_LeaveApplication_ApplicationNo"] = AppError.Conflict("That application number is already in use. Try again."),
        ["CK_LeaveApplication_NotOwnApprover"] = AppError.Conflict("You cannot decide your own leave request."),
        ["UQ_AttendanceRecord_EmployeeId_Date"] = AppError.Conflict("Attendance for this employee and day was just recorded. Reload and try again."),
        ["UQ_AttendanceAdjustment_EmployeeId_Date_Pending"] = AppError.Validation(
            "A pending request already exists for this employee and date.",
            "date",
            "A pending request already exists for this date."),
        ["UQ_JobOpening_Code"] = AppError.Conflict("That job opening code is already in use. Try again."),
        ["UQ_EmployeeBlacklist_ActiveEmployee"] = AppError.Conflict("This employee is already on the do-not-rehire list."),
        ["UQ_Application_JobOpeningId_CandidateId"] = AppError.Validation(
            "This candidate has already applied for this job.",
            "candidateId",
            "Already applied for this opening."),
        ["CK_Application_RejectionReason"] = AppError.Validation(
            "Enter a reason for rejecting this application.",
            "reason",
            "A reason is required."),
        ["CK_Interview_CompletedOutcome"] = AppError.Validation(
            "A completed interview needs a score and a recommendation; other interviews have neither.",
            "score",
            "Check the score and recommendation."),
        ["UQ_PayrollRun_Year_Month"] = AppError.Validation(
            "A payroll period for that month already exists.",
            "month",
            "This period already exists."),
        ["UQ_SalaryAssignment_EmployeeId_EffectiveFrom"] = AppError.Validation(
            "This employee already has a salary starting on that date.",
            "effectiveFrom",
            "Another assignment starts on this date."),
        ["UQ_PayItem_EmployeeId_Year_Month_SalaryComponentId"] = AppError.Validation(
            "This employee already has an item of this component in that month.",
            "componentId",
            "Already entered for this month. Change that item instead."),
        ["UQ_FinePolicy_CompanyId"] = AppError.Validation(
            "An attendance fine rule already exists for this scope.",
            "companyId",
            "A rule already exists."),
        ["UQ_AttendanceBonusPolicy_CompanyId"] = AppError.Validation(
            "An attendance bonus rule already exists for this scope.",
            "companyId",
            "A rule already exists."),
        ["UQ_AbsenceDeductionPolicy_CompanyId"] = AppError.Validation(
            "An absence deduction rule already exists for this scope.",
            "companyId",
            "A rule already exists."),
        ["UQ_ProrationPolicy_CompanyId"] = AppError.Validation(
            "A proration rule already exists for this scope.",
            "companyId",
            "A rule already exists."),
        ["UQ_SandwichLeaveRule_CompanyId"] = AppError.Validation(
            "A sandwich leave rule already exists for this scope.",
            "companyId",
            "A rule already exists."),
        ["UQ_LeaveUnpaidDay_LeaveApplicationId_Date"] = AppError.Conflict(
            "The unpaid days of this leave were just worked out. Reload and try again."),
        ["UQ_Fine_EmployeeId_Date_Attendance"] = AppError.Conflict("Attendance fines were just generated. Reload and try again."),
        ["CK_PayrollRun_ApproverNotProcessor"] = AppError.Conflict(
            "You processed this payroll period, so you cannot approve it. Another approver must do it."),
        ["UQ_EvaluationPeriod_CompanyId_Name"] = AppError.Validation(
            "A period with that name already exists in this company.",
            "name",
            "Period name must be unique within the company."),
        ["UQ_RatingBand_MinScore"] = AppError.Validation(
            "A rating band with that minimum score already exists.",
            "minScore",
            "Minimum score must be unique."),
        ["UQ_Scorecard_EmployeeId_PeriodId"] = AppError.Conflict(
            "This employee already has a scorecard for this period. Reload and try again."),
        ["UQ_ScorecardItem_ScorecardId_TemplateId"] = AppError.Conflict(
            "A KPI of this template was just assigned to the scorecard. Reload and try again."),
        ["CK_Scorecard_NotOwnReviewer"] = AppError.Conflict(
            "An employee cannot review their own scorecard."),
        ["UQ_OvertimeRecord_EmployeeId_Date"] = AppError.Validation(
            "Overtime is already recorded for this employee on that date.",
            "date",
            "Already recorded for this date."),
        ["UQ_OvertimePolicy_Group_EffectiveFrom"] = AppError.Validation(
            "Another version of this group starts on that date.",
            "effectiveFrom",
            "Another version of this group starts on this date."),
        ["UQ_OvertimePolicyRate_Tier"] = AppError.Validation(
            "Two rates of a kind of day start at the same minute.",
            "rates",
            "Two rates of a kind of day start at the same minute."),
        ["UQ_PayslipOvertime_OvertimeRecordId_EntryRow"] = AppError.Conflict(
            "An overtime entry of this run is already on another payslip. Process the run again."),
        ["FK_OvertimePolicy_Company"] = AppError.Conflict("The company does not exist any more, or an overtime policy uses it."),
        ["FK_OvertimePolicy_JobGrade"] = AppError.Conflict("The job grade does not exist any more, or an overtime policy uses it."),
        ["FK_OvertimePolicyComponent_SalaryComponent"] = AppError.Conflict("The salary component does not exist any more, or an overtime policy uses it."),
        ["FK_PayslipOvertime_OvertimePolicy"] = AppError.Conflict("The overtime policy does not exist any more, or a payslip uses it."),
        ["FK_PayslipOvertime_OvertimeRecord"] = AppError.Conflict("The overtime entry does not exist any more, or a payslip holds it."),
        ["UQ_Case_CaseNo"] = AppError.Conflict("That grievance case number is already in use. Try again."),
        ["UQ_Assignment_CaseId_ActiveLead"] = AppError.Conflict("The case got a lead investigator in the meantime. Reload it and try again."),
        ["UQ_Assignment_CaseId_InvestigatorEmployeeId_Active"] = AppError.Conflict("This investigator is already assigned to the case."),
        ["UQ_ResolutionProposal_CaseId_Pending"] = AppError.Conflict("A resolution is already waiting for a decision on this case."),
        ["CK_ResolutionProposal_NotOwnDecision"] = AppError.Conflict("You cannot decide a resolution you proposed."),
        ["UQ_Escalation_CaseId_Open"] = AppError.Conflict("This case is already escalated."),

        // The shift timeline: a clash means another request or the activator changed the same employee's shift meanwhile.
        ["UQ_EmployeeShiftAssignment_EmployeeId_EffectiveFrom"] = ShiftJustChanged,
        ["CK_EmployeeShiftAssignment_AppliedOn"] = ShiftJustChanged,
    };

    private static readonly AppError ReferenceViolation = AppError.Conflict(
        "The change conflicts with related records.");

    private static readonly AppError Duplicate = AppError.Conflict(
        "A record with the same unique value already exists.");

    public static bool TryTranslate(DbUpdateException exception, out AppError error)
    {
        var translated = exception.InnerException is SqlException sql ? Translate(sql.Number, sql.Message) : null;
        error = translated!;
        return translated is not null;
    }

    /// <summary>Returns null for errors that are not constraint violations (they stay unexpected failures).</summary>
    internal static AppError? Translate(int sqlErrorNumber, string sqlMessage)
    {
        if (FinalityMessages.TryGetValue(sqlErrorNumber, out var finality))
        {
            return AppError.Conflict(finality);
        }

        var constraint = ConstraintName(sqlMessage);
        if (constraint is not null
            && sqlErrorNumber is UniqueIndexViolation or UniqueConstraintViolation or ConstraintConflict
            && NamedConstraints.TryGetValue(constraint, out var named))
        {
            return named;
        }

        return sqlErrorNumber switch
        {
            UniqueIndexViolation or UniqueConstraintViolation => Unique(constraint),
            ConstraintConflict => Constraint(constraint),
            _ => null,
        };
    }

    /// <summary>UQ_Company_Code becomes a validation error on code, UQ_Company_Name one on name.</summary>
    private static AppError Unique(string? constraint)
    {
        var field = FieldOf(constraint, "UQ_");
        if (field is null)
        {
            return Duplicate;
        }

        var words = Words(field);
        return AppError.Validation(
            $"A record with the same {words} already exists.",
            field,
            $"{char.ToUpper(words[0], CultureInfo.InvariantCulture)}{words[1..]} must be unique.");
    }

    /// <summary>A CHECK violation is bad input (validation); a FOREIGN KEY or REFERENCE violation is a conflict with other records.</summary>
    private static AppError Constraint(string? constraint)
    {
        if (constraint is null || !constraint.StartsWith("CK_", StringComparison.Ordinal))
        {
            return ReferenceViolation;
        }

        var field = CheckFields.TryGetValue(constraint, out var mapped) ? mapped : FieldOf(constraint, "CK_");
        return field is null
            ? AppError.Validation("A value is not allowed by a database rule.")
            : AppError.Validation("A value is not allowed by a database rule.", field, "This value is not allowed.");
    }

    /// <summary>Reads the field from a Prefix_Table_Field name; other shapes (composite keys) have no single field.</summary>
    private static string? FieldOf(string? constraint, string prefix)
    {
        if (constraint is null || !constraint.StartsWith(prefix, StringComparison.Ordinal))
        {
            return null;
        }

        var parts = constraint.Split('_');
        return parts.Length == 3 ? char.ToLower(parts[2][0], CultureInfo.InvariantCulture) + parts[2][1..] : null;
    }

    private static string Words(string camelCase) =>
        CamelBoundary().Replace(camelCase, " $1").ToLower(CultureInfo.InvariantCulture);

    private static string? ConstraintName(string message)
    {
        var match = ConstraintPattern().Match(message);
        return match.Success ? match.Value : null;
    }

    [GeneratedRegex(@"(?:UQ|FK|CK)_[A-Za-z0-9_]+", RegexOptions.CultureInvariant)]
    private static partial Regex ConstraintPattern();

    [GeneratedRegex(@"([A-Z])", RegexOptions.CultureInvariant)]
    private static partial Regex CamelBoundary();
}

/// <summary>Reads SQL Server diagnostics from an exception chain without exposing its message.</summary>
public static class DatabaseDiagnostics
{
    /// <summary>The SQL Server error number found in the exception chain, or null when no SQL error is involved.</summary>
    public static int? SqlErrorNumber(Exception exception)
    {
        for (var current = exception; current is not null; current = current.InnerException)
        {
            if (current is SqlException sql)
            {
                return sql.Number;
            }
        }

        return null;
    }
}
