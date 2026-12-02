using System.Linq.Expressions;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Organization;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;
using FluentValidation;

namespace Apex.Hrms.Application.Payroll.Fines;

/// <summary>Mirrors FineType in fine.models.ts.</summary>
public sealed record FineTypeDto(
    int Id,
    string Code,
    string Name,
    string Kind,
    decimal? DefaultAmount,
    bool CarryOver,
    string ApprovalReference,
    DateOnly? ApprovalDate,
    string Description,
    string Status,
    byte[] RowVersion) : IIdentified;

internal interface IFineTypeFields
{
    string Code { get; }

    string Name { get; }

    decimal? DefaultAmount { get; }

    bool CarryOver { get; }

    string? ApprovalReference { get; }

    DateOnly? ApprovalDate { get; }

    string? Description { get; }
}

/// <summary>POST body. People add manual types only; the attendance type comes with the database.</summary>
public sealed record FineTypeCreateRequest(
    string Code,
    string Name,
    decimal? DefaultAmount,
    bool CarryOver,
    string? ApprovalReference,
    DateOnly? ApprovalDate,
    string? Description,
    string Status) : IFineTypeFields, ICreateRequest<FineTypeDetails>
{
    public FineTypeDetails ToDetails() => FineTypeDetailsFactory.From(this);

    public RecordStatus ParseStatus() => Enum.Parse<RecordStatus>(Status);
}

/// <summary>PUT body. It has no status (use activate and deactivate) and requires the row version.</summary>
public sealed record FineTypeUpdateRequest(
    string Code,
    string Name,
    decimal? DefaultAmount,
    bool CarryOver,
    string? ApprovalReference,
    DateOnly? ApprovalDate,
    string? Description,
    string? RowVersion) : IFineTypeFields, IDetailsRequest<FineTypeDetails>, IVersionedRequest
{
    public FineTypeDetails ToDetails() => FineTypeDetailsFactory.From(this);
}

internal static class FineTypeDetailsFactory
{
    public static FineTypeDetails From(IFineTypeFields fields) => new FineTypeDetails(
        fields.Code,
        fields.Name,
        fields.DefaultAmount,
        fields.CarryOver,
        fields.ApprovalReference,
        fields.ApprovalDate,
        fields.Description).Normalized();
}

public sealed record FineTypeFilter(string? Status = null);

internal sealed class FineTypeMapping :
    IEntityDescriptor<FineType>,
    IDtoMapper<FineType, FineTypeDto>,
    IEntityFactory<FineType, FineTypeDetails>
{
    public string Label => "Fine type";

    public string ActivityCategory => Domain.Activity.ActivityCategories.Payroll;

    public string Describe(FineType entity) => entity.Name;

    public FineTypeDto ToDto(FineType entity) => new(
        entity.Id,
        entity.Code,
        entity.Name,
        FineKindText.ToText(entity.Kind),
        entity.DefaultAmount,
        entity.CarryOver,
        entity.ApprovalReference ?? string.Empty,
        entity.ApprovalDate,
        entity.Description ?? string.Empty,
        entity.Status.ToString(),
        entity.RowVersion);

    public Result Validate(FineTypeDetails details, FineType? existing) => FineType.Validate(details);

    public Result<FineType> Create(FineTypeDetails details, RecordStatus status) => FineType.Create(details, status);

    public Result Update(FineType entity, FineTypeDetails details) => entity.Update(details);
}

/// <summary>The code of a fine type is unique.</summary>
internal sealed class FineTypeRules(IRepository<FineType> types) : ISaveRules<FineType, FineTypeDetails>
{
    public Task<Result> CheckCreateAsync(FineTypeDetails details, CancellationToken cancellationToken) =>
        EnsureUniqueCodeAsync(details, excludedId: 0, cancellationToken);

    public Task<Result> CheckUpdateAsync(FineType existing, FineTypeDetails details, CancellationToken cancellationToken) =>
        EnsureUniqueCodeAsync(details, existing.Id, cancellationToken);

    private Task<Result> EnsureUniqueCodeAsync(FineTypeDetails details, int excludedId, CancellationToken cancellationToken)
    {
        var code = details.Code;
        return HierarchyChecks.EnsureUniqueAsync(
            types, type => type.Code == code && type.Id != excludedId, "Fine code", "code", code, cancellationToken);
    }
}

/// <summary>Deletes a manual type that no fine uses. The attendance type stays.</summary>
internal sealed class FineTypeDeleteHandler(
    IRepository<FineType> types,
    DeleteHandler<FineType, FineTypeDto> delete) : IDeleteHandler<FineTypeDto>
{
    public async Task<Result> HandleAsync(int id, string? rowVersion, CancellationToken cancellationToken) =>
        await types.FindAsync(id, cancellationToken) is { Kind: FineKind.Attendance }
            ? Result.Failure(AppError.Conflict("The attendance fine type cannot be deleted. Deactivate it instead."))
            : await delete.HandleAsync(id, rowVersion, cancellationToken);
}

internal sealed class FineTypeQuerySpecification : IQuerySpecification<FineType, FineTypeFilter>
{
    public IReadOnlyDictionary<string, Expression<Func<FineType, object>>> SortKeys { get; } =
        new Dictionary<string, Expression<Func<FineType, object>>>(StringComparer.OrdinalIgnoreCase)
        {
            ["id"] = type => type.Id,
            ["code"] = type => type.Code,
            ["name"] = type => type.Name,
            ["status"] = type => type.Status,
        };

    public Expression<Func<FineType, bool>> Search(string term) =>
        Predicates.ContainsAny<FineType>(term, type => type.Code, type => type.Name);

    public Expression<Func<FineType, bool>> Filter(FineTypeFilter filter) => FilterPredicates.Status<FineType>(filter.Status);
}

internal abstract class FineTypeFieldsValidator<TRequest> : RequestValidator<TRequest>
    where TRequest : IFineTypeFields
{
    protected FineTypeFieldsValidator()
    {
        RuleForText(x => x.Code, "Code").RequiredCode(FineType.CodeMaxLength);
        RuleForText(x => x.Name, "Fine name").RequiredText(FineType.NameMaxLength);
        RuleForText(x => x.ApprovalReference, "Approval number").OptionalText(FineType.ApprovalReferenceMaxLength);
        RuleForText(x => x.Description, "Description").OptionalText(FineType.DescriptionMaxLength);
    }
}

internal sealed class FineTypeCreateRequestValidator : FineTypeFieldsValidator<FineTypeCreateRequest>
{
    public FineTypeCreateRequestValidator() => RuleFor(x => x.Status).RequiredStatus();
}

internal sealed class FineTypeUpdateRequestValidator : FineTypeFieldsValidator<FineTypeUpdateRequest>
{
    public FineTypeUpdateRequestValidator() => RuleForText(x => x.RowVersion).RequiredRowVersion();
}
