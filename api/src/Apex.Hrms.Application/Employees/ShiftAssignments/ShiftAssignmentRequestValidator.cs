using FluentValidation;

namespace Apex.Hrms.Application.Employees.ShiftAssignments;

/// <summary>
/// Shape of a shift assignment: 1 to 200 positive employee ids, a shift id and a start date. Whether the shift is active, the
/// employees exist and the date lies between today and a year ahead are checked by the handler.
/// </summary>
internal sealed class ShiftAssignmentRequestValidator : RequestValidator<ShiftAssignmentRequest>
{
    /// <summary>The largest page of the employee list, so a whole selected page can be assigned in one call.</summary>
    public const int MaxEmployees = Paging.MaxPageSize;

    public ShiftAssignmentRequestValidator()
    {
        RuleFor(x => x.EmployeeIds)
            .NotNull().WithMessage("Choose at least one employee.")
            .Must(ids => ids!.Count > 0).WithMessage("Choose at least one employee.")
            .Must(ids => ids!.Count <= MaxEmployees).WithMessage($"Choose at most {MaxEmployees} employees at a time.")
            .Must(ids => ids!.All(id => id > 0)).WithMessage("Every employee id must be a positive number.");
        RuleFor(x => x.ShiftId)
            .NotNull().WithMessage("Choose an active shift.")
            .GreaterThan(0).WithMessage("Choose an active shift.");
        RuleFor(x => x.EffectiveFrom).NotNull().WithMessage("Enter the date the shift starts.");
    }
}
