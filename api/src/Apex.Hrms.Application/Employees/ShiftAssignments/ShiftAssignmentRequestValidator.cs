using FluentValidation;

namespace Apex.Hrms.Application.Employees.ShiftAssignments;

/// <summary>
/// Shape of a shift assignment: 1 to 200 positive employee ids, exactly one of a shift id and a rotation pattern id, a start date,
/// and a cycle start only with a rotation (on or before the start date, at most <see cref="MaxAnchorDaysBefore"/> days before it).
/// Whether the shift or pattern is active, the employees exist and the date lies between today and a year ahead are checked by the
/// handler.
/// </summary>
internal sealed class ShiftAssignmentRequestValidator : RequestValidator<ShiftAssignmentRequest>
{
    /// <summary>The largest page of the employee list, so a whole selected page can be assigned in one call.</summary>
    public const int MaxEmployees = Paging.MaxPageSize;

    /// <summary>How far before the start date a cycle may start: one longest cycle.</summary>
    public const int MaxAnchorDaysBefore = 366;

    public const string ChooseOneMessage = "Choose a shift or a rotation.";

    public ShiftAssignmentRequestValidator()
    {
        RuleFor(x => x.EmployeeIds)
            .NotNull().WithMessage("Choose at least one employee.")
            .Must(ids => ids!.Count > 0).WithMessage("Choose at least one employee.")
            .Must(ids => ids!.Count <= MaxEmployees).WithMessage($"Choose at most {MaxEmployees} employees at a time.")
            .Must(ids => ids!.All(id => id > 0)).WithMessage("Every employee id must be a positive number.");
        // Separate rules: a When on a chained validator would also guard the validators before it.
        RuleFor(x => x.ShiftId)
            .Must((request, shiftId) => shiftId is null != request.RotationPatternId is null).WithMessage(ChooseOneMessage);
        RuleFor(x => x.ShiftId)
            .GreaterThan(0).WithMessage("Choose an active shift.")
            .When(x => x.ShiftId is not null && x.RotationPatternId is null);
        RuleFor(x => x.RotationPatternId)
            .GreaterThan(0).WithMessage("Choose an active rotation.")
            .When(x => x.RotationPatternId is not null && x.ShiftId is null);
        RuleFor(x => x.EffectiveFrom).NotNull().WithMessage("Enter the date the shift starts.");
        RuleFor(x => x.RotationAnchorDate)
            .Null().WithMessage("Only a rotation has a cycle start.")
            .When(x => x.RotationPatternId is null);
        RuleFor(x => x.RotationAnchorDate)
            .Must((request, anchor) => anchor <= request.EffectiveFrom).WithMessage("The cycle start cannot be after the start date.")
            .Must((request, anchor) => anchor >= request.EffectiveFrom!.Value.AddDays(-MaxAnchorDaysBefore))
            .WithMessage($"The cycle start can be at most {MaxAnchorDaysBefore} days before the start date.")
            .When(x => x.RotationPatternId is not null && x.RotationAnchorDate is not null && x.EffectiveFrom is not null);
    }
}
