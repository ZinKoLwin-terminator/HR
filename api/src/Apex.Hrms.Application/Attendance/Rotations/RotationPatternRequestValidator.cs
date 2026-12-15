using Apex.Hrms.Domain.Attendance;
using FluentValidation;

namespace Apex.Hrms.Application.Attendance.Rotations;

/// <summary>Limits of a rotation pattern that follow from the database columns.</summary>
public static class RotationPatternLimits
{
    public const int CodeMaxLength = 20;
    public const int NameMaxLength = 60;
}

/// <summary>
/// Shape rules shared by the create and update requests (lengths, code format, a step list of at most
/// <see cref="RotationPattern.MaxSteps"/>). Step days, the cycle length, a working step and the colour are the domain's rules;
/// whether the shifts exist and are active is checked by <see cref="RotationPatternSaveRules"/>.
/// </summary>
internal abstract class RotationPatternFieldsValidator<TRequest> : RequestValidator<TRequest>
    where TRequest : IRotationPatternFields
{
    protected RotationPatternFieldsValidator()
    {
        RuleForText(x => x.Code, "Code").RequiredCode(RotationPatternLimits.CodeMaxLength);
        RuleForText(x => x.Name, "Name").RequiredText(RotationPatternLimits.NameMaxLength);
        RuleFor(x => x.Steps)
            .NotNull().WithMessage("Add at least one working step.")
            .Must(steps => steps!.Count > 0).WithMessage("Add at least one working step.")
            .Must(steps => steps!.Count <= RotationPattern.MaxSteps).WithMessage($"A cycle can have at most {RotationPattern.MaxSteps} steps.")
            .Must(steps => steps!.All(step => step is not null)).WithMessage("Every step needs a number of days.");
    }
}

internal sealed class RotationPatternCreateRequestValidator : RotationPatternFieldsValidator<RotationPatternCreateRequest>
{
    public RotationPatternCreateRequestValidator() => RuleFor(x => x.Status).RequiredStatus();
}

internal sealed class RotationPatternUpdateRequestValidator : RotationPatternFieldsValidator<RotationPatternUpdateRequest>
{
    public RotationPatternUpdateRequestValidator() => RuleForText(x => x.RowVersion).RequiredRowVersion();
}
