using Apex.Hrms.Domain.Common;
using Apex.Hrms.Infrastructure.Persistence;

namespace Apex.Hrms.Infrastructure.Tests;

/// <summary>
/// Uses the message formats SQL Server produces. The messages here are fictional; the tests also prove that no part
/// of the raw message (which can hold the duplicate value) reaches the result.
/// </summary>
public sealed class SqlConflictsTests
{
    private const string DuplicateKey = "Violation of UNIQUE KEY constraint '{0}'. Cannot insert duplicate key in object 'org.X'. The duplicate key value is (SECRET-VALUE).";
    private const string DuplicateIndex = "Cannot insert duplicate key row in object 'org.X' with unique index '{0}'. The duplicate key value is (SECRET-VALUE).";

    [Theory]
    [InlineData(2627, "UQ_Company_Code", "code", true)]
    [InlineData(2627, "UQ_Branch_Code", "code", true)]
    [InlineData(2627, "UQ_Position_Code", "code", true)]
    [InlineData(2601, "UQ_Company_Name", "name", false)]
    [InlineData(2627, "UQ_Category_Code", "code", true)]
    [InlineData(2627, "UQ_Category_Name", "name", true)]
    [InlineData(2627, "UQ_Template_Code", "code", true)]
    [InlineData(2627, "UQ_RatingBand_Label", "label", true)]
    public void A_unique_violation_is_a_validation_error_on_the_field_named_by_the_constraint(
        int number,
        string constraint,
        string field,
        bool keyConstraint)
    {
        var message = (keyConstraint ? DuplicateKey : DuplicateIndex).Replace("{0}", constraint, StringComparison.Ordinal);

        var error = SqlConflicts.Translate(number, message)!;

        Assert.Equal(ErrorType.Validation, error.Type);
        Assert.Equal([field], error.FieldErrors!.Keys);
        Assert.Equal([$"{char.ToUpperInvariant(field[0])}{field[1..]} must be unique."], error.FieldErrors[field]);
        Assert.DoesNotContain("SECRET-VALUE", error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("SECRET-VALUE", error.FieldErrors[field][0], StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("UQ_EvaluationPeriod_CompanyId_Name", "name", "Period name must be unique within the company.")]
    [InlineData("UQ_RatingBand_MinScore", "minScore", "Minimum score must be unique.")]
    public void Kpi_unique_constraints_with_their_own_wording_are_validation_errors_on_their_field(string constraint, string field, string message)
    {
        var error = SqlConflicts.Translate(2627, DuplicateKey.Replace("{0}", constraint, StringComparison.Ordinal))!;

        Assert.Equal(ErrorType.Validation, error.Type);
        Assert.Equal([field], error.FieldErrors!.Keys);
        Assert.Equal([message], error.FieldErrors[field]);
        Assert.DoesNotContain("SECRET-VALUE", error.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("UQ_Scorecard_EmployeeId_PeriodId", "already has a scorecard")]
    [InlineData("UQ_ScorecardItem_ScorecardId_TemplateId", "was just assigned")]
    public void The_scorecard_races_are_conflicts_that_never_show_the_value(string constraint, string wording)
    {
        var error = SqlConflicts.Translate(2627, DuplicateKey.Replace("{0}", constraint, StringComparison.Ordinal))!;

        Assert.Equal(ErrorType.Conflict, error.Type);
        Assert.Contains(wording, error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("SECRET-VALUE", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void A_punch_that_opened_the_day_while_an_adjustment_was_approved_is_a_conflict()
    {
        // Approving a request for a day without a record opens that record; a punch may have opened it first.
        var error = SqlConflicts.Translate(2627, DuplicateKey.Replace("{0}", "UQ_AttendanceRecord_EmployeeId_Date", StringComparison.Ordinal))!;

        Assert.Equal(ErrorType.Conflict, error.Type);
        Assert.Equal("Attendance for this employee and day was just recorded. Reload and try again.", error.Message);
        Assert.DoesNotContain("SECRET-VALUE", error.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("UQ_OvertimePolicy_Group_EffectiveFrom", "effectiveFrom")]
    [InlineData("UQ_OvertimePolicyRate_Tier", "rates")]
    public void The_overtime_policy_keys_are_validation_errors_on_their_field(string constraint, string field)
    {
        var error = SqlConflicts.Translate(2627, DuplicateKey.Replace("{0}", constraint, StringComparison.Ordinal))!;

        Assert.Equal(ErrorType.Validation, error.Type);
        Assert.Equal([field], error.FieldErrors!.Keys);
        Assert.DoesNotContain("SECRET-VALUE", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void A_second_attendance_bonus_rule_of_a_company_is_a_validation_error_on_the_company()
    {
        var error = SqlConflicts.Translate(2627, DuplicateKey.Replace("{0}", "UQ_AttendanceBonusPolicy_CompanyId", StringComparison.Ordinal))!;

        Assert.Equal(ErrorType.Validation, error.Type);
        Assert.Equal("An attendance bonus rule already exists for this scope.", error.Message);
        Assert.Equal(["companyId"], error.FieldErrors!.Keys);
    }

    [Fact]
    public void A_second_absence_deduction_rule_of_a_company_is_a_validation_error_on_the_company()
    {
        var error = SqlConflicts.Translate(2627, DuplicateKey.Replace("{0}", "UQ_AbsenceDeductionPolicy_CompanyId", StringComparison.Ordinal))!;

        Assert.Equal(ErrorType.Validation, error.Type);
        Assert.Equal("An absence deduction rule already exists for this scope.", error.Message);
        Assert.Equal(["companyId"], error.FieldErrors!.Keys);
    }

    [Fact]
    public void A_second_proration_rule_of_a_company_is_a_validation_error_on_the_company()
    {
        var error = SqlConflicts.Translate(2627, DuplicateKey.Replace("{0}", "UQ_ProrationPolicy_CompanyId", StringComparison.Ordinal))!;

        Assert.Equal(ErrorType.Validation, error.Type);
        Assert.Equal("A proration rule already exists for this scope.", error.Message);
        Assert.Equal(["companyId"], error.FieldErrors!.Keys);
    }

    [Fact]
    public void A_second_pay_item_of_a_component_in_a_month_is_a_validation_error_on_the_component()
    {
        var error = SqlConflicts.Translate(2627, DuplicateKey.Replace("{0}", "UQ_PayItem_EmployeeId_Year_Month_SalaryComponentId", StringComparison.Ordinal))!;

        Assert.Equal(ErrorType.Validation, error.Type);
        Assert.Equal("This employee already has an item of this component in that month.", error.Message);
        Assert.Equal(["componentId"], error.FieldErrors!.Keys);
        Assert.DoesNotContain("SECRET-VALUE", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void An_overtime_entry_that_is_already_on_another_payslip_is_a_conflict()
    {
        var error = SqlConflicts.Translate(2601, DuplicateIndex.Replace("{0}", "UQ_PayslipOvertime_OvertimeRecordId_EntryRow", StringComparison.Ordinal))!;

        Assert.Equal(ErrorType.Conflict, error.Type);
        Assert.Equal("An overtime entry of this run is already on another payslip. Process the run again.", error.Message);
    }

    [Theory]
    [InlineData("FK_OvertimePolicy_Company", "overtime policy uses it")]
    [InlineData("FK_OvertimePolicy_JobGrade", "overtime policy uses it")]
    [InlineData("FK_OvertimePolicyComponent_SalaryComponent", "overtime policy uses it")]
    [InlineData("FK_PayslipOvertime_OvertimePolicy", "payslip uses it")]
    [InlineData("FK_PayslipOvertime_OvertimeRecord", "payslip holds it")]
    public void The_overtime_references_say_what_is_in_the_way(string constraint, string wording)
    {
        var error = SqlConflicts.Translate(547, $"The DELETE statement conflicted with the REFERENCE constraint \"{constraint}\".")!;

        Assert.Equal(ErrorType.Conflict, error.Type);
        Assert.Contains(wording, error.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("CK_OvertimePolicy_Divisor", "divisorValue")]
    [InlineData("CK_OvertimePolicy_Night", "nightRateValue")]
    [InlineData("CK_OvertimePolicy_HoursPerDay", "hoursPerDay")]
    [InlineData("CK_OvertimePolicy_WeeklyCapMinutes", "weeklyCapMinutes")]
    [InlineData("CK_OvertimePolicyRate_Range", "rates")]
    [InlineData("CK_EmployeeShiftAssignment_Rotation", "rotationAnchorDate")]
    public void The_overtime_checks_name_their_field(string constraint, string field)
    {
        var error = SqlConflicts.Translate(547, $"The INSERT statement conflicted with the CHECK constraint \"{constraint}\".")!;

        Assert.Equal([field], error.FieldErrors!.Keys);
    }

    [Fact]
    public void A_scorecard_whose_reviewer_is_the_employee_is_a_conflict()
    {
        var error = SqlConflicts.Translate(547, "The INSERT statement conflicted with the CHECK constraint \"CK_Scorecard_NotOwnReviewer\".")!;

        Assert.Equal(ErrorType.Conflict, error.Type);
    }

    [Theory]
    [InlineData("UQ_Branch_Id_CompanyId")]
    [InlineData("something unexpected")]
    public void A_unique_violation_without_a_single_field_is_a_generic_conflict(string constraint)
    {
        var error = SqlConflicts.Translate(2627, DuplicateKey.Replace("{0}", constraint, StringComparison.Ordinal))!;

        Assert.Equal(ErrorType.Conflict, error.Type);
        Assert.Null(error.FieldErrors);
        Assert.DoesNotContain("SECRET-VALUE", error.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(51001, "A paid payroll run is final, and an approved one can only be marked as paid or returned to draft.")]
    [InlineData(51002, "Payslips of an approved or paid payroll run are locked.")]
    [InlineData(51003, "Payslip lines of an approved or paid payroll run are locked.")]
    [InlineData(51004, "Warnings of an approved or paid payroll run are locked.")]
    [InlineData(51005, "Overtime details of an approved or paid payroll run are locked.")]
    [InlineData(51006, "Fines of an approved or paid payroll run are locked.")]
    [InlineData(51007, "Pay items of an approved or paid payroll run are locked.")]
    [InlineData(51201, "The steps of a rotation pattern in use cannot change. Copy the pattern instead.")]
    public void Payroll_finality_triggers_are_conflicts(int number, string message)
    {
        var error = SqlConflicts.Translate(number, "raw trigger text with PII")!;

        Assert.Equal(ErrorType.Conflict, error.Type);
        Assert.Equal(message, error.Message);
    }

    [Theory]
    [InlineData("The UPDATE statement conflicted with the FOREIGN KEY constraint \"FK_Department_Branch\". The conflict occurred in database \"HR\", table \"org.Branch\", column 'Id'.")]
    [InlineData("The DELETE statement conflicted with the REFERENCE constraint \"FK_Position_Department\". The conflict occurred in database \"HR\", table \"org.Position\", column 'DepartmentId'.")]
    [InlineData("The statement conflicted with a constraint.")]
    public void Foreign_key_and_reference_violations_are_conflicts(string message)
    {
        var error = SqlConflicts.Translate(547, message)!;

        Assert.Equal(ErrorType.Conflict, error.Type);
        Assert.Null(error.FieldErrors);
    }

    [Theory]
    [InlineData("CK_Branch_Code", "code")]
    [InlineData("CK_Position_Headcount", "headcount")]
    [InlineData("CK_JobGrade_SalaryBand", "maxSalary")]
    [InlineData("CK_Position_ReportsToNotSelf", "reportsToPositionId")]
    [InlineData("CK_Template_LowerCapped", "maxAchievementPct")]
    [InlineData("CK_Template_Capped", "maxAchievementPct")]
    [InlineData("CK_Template_Rating", "maxRating")]
    [InlineData("CK_Template_Range", "rangeMax")]
    [InlineData("CK_Template_DefaultTarget", "defaultTarget")]
    [InlineData("CK_EvaluationPeriod_DateOrder", "endDate")]
    [InlineData("CK_RatingBand_MinScore", "minScore")]
    public void A_check_violation_is_a_validation_error_on_the_guarded_field(string constraint, string field)
    {
        var error = SqlConflicts.Translate(
            547,
            $"The INSERT statement conflicted with the CHECK constraint \"{constraint}\". The conflict occurred in database \"HR\", table \"org.X\".")!;

        Assert.Equal(ErrorType.Validation, error.Type);
        Assert.Contains(field, error.FieldErrors!.Keys);
    }

    [Fact]
    public void A_check_violation_with_an_unknown_name_is_a_validation_error_without_a_field()
    {
        var error = SqlConflicts.Translate(547, "conflicted with the CHECK constraint \"CK_Some_Odd_Rule\".")!;

        Assert.Equal(ErrorType.Validation, error.Type);
        Assert.Null(error.FieldErrors);
    }

    [Theory]
    [InlineData(1205)]
    [InlineData(-2)]
    [InlineData(8152)]
    public void Other_sql_errors_are_not_translated(int number) =>
        Assert.Null(SqlConflicts.Translate(number, "UQ_Company_Code"));

    [Theory]
    [InlineData(2601, "Cannot insert duplicate key row in object 'att.EmployeeShiftAssignment' with unique index 'UQ_EmployeeShiftAssignment_EmployeeId_EffectiveFrom'. The duplicate key value is (SECRET-VALUE).")]
    [InlineData(2627, "Violation of UNIQUE KEY constraint 'UQ_EmployeeShiftAssignment_EmployeeId_EffectiveFrom'. Cannot insert duplicate key in object 'att.EmployeeShiftAssignment'. The duplicate key value is (SECRET-VALUE).")]
    [InlineData(547, "The UPDATE statement conflicted with the CHECK constraint \"CK_EmployeeShiftAssignment_AppliedOn\". The conflict occurred in database \"HR\", table \"att.EmployeeShiftAssignment\".")]
    public void A_shift_timeline_clash_is_a_conflict_asking_to_reload(int number, string message)
    {
        var error = SqlConflicts.Translate(number, message)!;

        Assert.Equal(ErrorType.Conflict, error.Type);
        Assert.Equal("The shift of this employee was just changed. Reload and try again.", error.Message);
        Assert.Null(error.FieldErrors);
        Assert.DoesNotContain("SECRET-VALUE", error.Message, StringComparison.Ordinal);
    }
}
