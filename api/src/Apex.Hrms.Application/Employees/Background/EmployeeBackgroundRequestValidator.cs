using System.Globalization;
using Apex.Hrms.Domain.Employees;
using FluentValidation;

namespace Apex.Hrms.Application.Employees.Background;

/// <summary>
/// The shape of <c>PUT /api/employees/{id}/background</c>: list sizes, rows present, known relationship and type texts, the phone
/// format (the shared <c>OptionalPhone</c> rule) and a well-formed version. Row errors are keyed like the domain's:
/// <c>family.0.phone</c>. The other row rules (required texts, lengths, dates, years) belong to <see cref="EmployeeBackgroundRules"/>.
/// </summary>
internal sealed class EmployeeBackgroundRequestValidator : RequestValidator<EmployeeBackgroundUpdateRequest>
{
    public EmployeeBackgroundRequestValidator()
    {
        RuleFor(x => x.Family)
            .Must(rows => rows is null || rows.Count <= EmployeeBackgroundRules.MaxRows)
            .WithMessage($"Add at most {EmployeeBackgroundRules.MaxRows} family members.");
        RuleFor(x => x.WorkExperience)
            .Must(rows => rows is null || rows.Count <= EmployeeBackgroundRules.MaxRows)
            .WithMessage($"Add at most {EmployeeBackgroundRules.MaxRows} previous jobs.");
        RuleFor(x => x.Qualifications)
            .Must(rows => rows is null || rows.Count <= EmployeeBackgroundRules.MaxRows)
            .WithMessage($"Add at most {EmployeeBackgroundRules.MaxRows} qualifications.");

        // ".0" instead of "[0]", so the keys match the domain's and the form's ("family.0.phone"). Every row is checked (Continue);
        // within a row the first failing rule of a field is reported (Stop).
        RuleForEach(x => x.Family)
            .Cascade(CascadeMode.Continue)
            .OverrideIndexer(DotIndex)
            .NotNull().WithMessage("Enter the family member.")
            .ChildRules(row =>
            {
                row.RuleLevelCascadeMode = CascadeMode.Stop;
                row.RuleFor(member => member!.Relationship)
                    .NotEmpty().WithMessage("Relationship is required.")
                    .Must(text => FamilyRelationshipText.TryParse(text?.Trim(), out _))
                    .WithMessage($"Relationship must be {FamilyRelationshipText.Map.OneOf}.");
                row.RuleFor(member => member!.Phone).OptionalPhone();
            });

        RuleForEach(x => x.WorkExperience)
            .Cascade(CascadeMode.Continue)
            .OverrideIndexer(DotIndex)
            .NotNull().WithMessage("Enter the previous job.");

        RuleForEach(x => x.Qualifications)
            .Cascade(CascadeMode.Continue)
            .OverrideIndexer(DotIndex)
            .NotNull().WithMessage("Enter the qualification.")
            .ChildRules(row =>
            {
                row.RuleLevelCascadeMode = CascadeMode.Stop;
                row.RuleFor(qualification => qualification!.Type)
                    .NotEmpty().WithMessage("Type is required.")
                    .Must(text => QualificationTypeText.TryParse(text?.Trim(), out _))
                    .WithMessage($"Type must be {QualificationTypeText.Map.OneOf}.");
            });

        RuleFor(x => x.Version)
            .Must(version => string.IsNullOrWhiteSpace(version) || BackgroundVersion.IsWellFormed(version))
            .WithMessage("Version is not valid. Use the value returned by the API.");
    }

    private static string DotIndex<TRow>(EmployeeBackgroundUpdateRequest request, IEnumerable<TRow> rows, TRow row, int index) =>
        "." + index.ToString(CultureInfo.InvariantCulture);
}
