using System.Linq.Expressions;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Organization;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Organization;
using FluentValidation;

namespace Apex.Hrms.Application.Attendance.Holidays;

/// <summary>
/// Mirrors the Holiday interface in attendance.models.ts. <c>Type</c> is "Public" or "Company". <c>CompanyId</c> is the
/// company a company holiday is for; null means every company (always null on a public holiday).
/// </summary>
public sealed record HolidayDto(int Id, DateOnly Date, string Name, string Type, int? CompanyId, byte[] RowVersion) : IIdentified;

internal interface IHolidayFields
{
    DateOnly Date { get; }

    string Name { get; }

    string Type { get; }

    int? CompanyId { get; }
}

/// <summary>POST body. A holiday has no status. <c>CompanyId</c> null means every company.</summary>
public sealed record HolidayCreateRequest(DateOnly Date, string Name, string Type, int? CompanyId = null)
    : IHolidayFields, ICreateRequest<HolidayDetails>
{
    public HolidayDetails ToDetails() => new HolidayDetails(Date, Name, Type, CompanyId).Normalized();

    // Holidays have no status; the shared create flow asks for one and the factory ignores it.
    public RecordStatus ParseStatus() => RecordStatus.Active;
}

/// <summary>PUT body. Requires the row version. <c>CompanyId</c> null means every company.</summary>
public sealed record HolidayUpdateRequest(DateOnly Date, string Name, string Type, string? RowVersion, int? CompanyId = null)
    : IHolidayFields, IDetailsRequest<HolidayDetails>, IVersionedRequest
{
    public HolidayDetails ToDetails() => new HolidayDetails(Date, Name, Type, CompanyId).Normalized();
}

/// <summary>
/// Filters of the list: an inclusive date range (the calendar asks for a month), the type, and a company. With
/// <c>CompanyId</c> set, the list holds the holidays that apply to that company: those for it and those for every company.
/// </summary>
public sealed record HolidayFilter(DateOnly? DateFrom = null, DateOnly? DateTo = null, string? Type = null, int? CompanyId = null);

internal sealed class HolidayMapping :
    IEntityDescriptor<Holiday>,
    IDtoMapper<Holiday, HolidayDto>,
    IEntityFactory<Holiday, HolidayDetails>
{
    public string Label => "Holiday";

    public string ActivityCategory => Domain.Activity.ActivityCategories.Attendance;

    public string Describe(Holiday entity) => $"{entity.Name} ({entity.Date:yyyy-MM-dd})";

    public HolidayDto ToDto(Holiday entity) =>
        new(entity.Id, entity.Date, entity.Name, entity.Type, entity.CompanyId, entity.RowVersion);

    public Result Validate(HolidayDetails details, Holiday? existing) => Holiday.Validate(details);

    public Result<Holiday> Create(HolidayDetails details, RecordStatus status) => Holiday.Create(details);

    public Result Update(Holiday entity, HolidayDetails details) => entity.Update(details);
}

/// <summary>
/// A holiday for one company must name an existing company (an inactive one is allowed: the holiday only affects that
/// company's employees). Two holidays on the same date clash when either is for every company (every public holiday is) or
/// both are for the same company, so a date holds either one holiday for every company or any number of company holidays,
/// each for a different company, and every employee has at most one holiday on a date.
/// </summary>
internal sealed class HolidaySaveRules(IRepository<Holiday> holidays, IRepository<Company> companies) : ISaveRules<Holiday, HolidayDetails>
{
    public Task<Result> CheckCreateAsync(HolidayDetails details, CancellationToken cancellationToken) =>
        CheckAsync(details, excludedId: 0, cancellationToken);

    public Task<Result> CheckUpdateAsync(Holiday existing, HolidayDetails details, CancellationToken cancellationToken) =>
        CheckAsync(details, existing.Id, cancellationToken);

    private async Task<Result> CheckAsync(HolidayDetails details, int excludedId, CancellationToken cancellationToken)
    {
        if (details.CompanyId is { } companyId && await companies.FindAsync(companyId, cancellationToken) is null)
        {
            return Result.Failure(AppError.Validation(
                $"Company #{companyId} was not found.",
                "companyId",
                "Company not found."));
        }

        return await EnsureNoClashAsync(details, excludedId, cancellationToken);
    }

    private async Task<Result> EnsureNoClashAsync(HolidayDetails details, int excludedId, CancellationToken cancellationToken)
    {
        var date = details.Date;
        var sameDay = await holidays.ListAsync(holiday => holiday.Date == date && holiday.Id != excludedId, cancellationToken);
        if (sameDay.Where(holiday => holiday.CompanyId is null).OrderBy(holiday => holiday.Id).FirstOrDefault() is { } forEveryCompany)
        {
            var message = $"{forEveryCompany.Name} on {date:yyyy-MM-dd} already applies to every company.";
            return Result.Failure(AppError.Validation(message, "date", message));
        }

        // Any other clash: the same company, or a holiday for every company on a date that already has a company holiday.
        // The wording matches the UI mock.
        var companyId = details.CompanyId;
        if (sameDay.Any(holiday => companyId is null || holiday.CompanyId == companyId))
        {
            var message = $"A holiday for this company already exists on {date:yyyy-MM-dd}.";
            return Result.Failure(AppError.Validation(message, "date", message));
        }

        return Result.Success();
    }
}

internal sealed class HolidayQuerySpecification : IQuerySpecification<Holiday, HolidayFilter>
{
    public IReadOnlyDictionary<string, Expression<Func<Holiday, object>>> SortKeys { get; } =
        new Dictionary<string, Expression<Func<Holiday, object>>>(StringComparer.OrdinalIgnoreCase)
        {
            ["id"] = h => h.Id,
            ["date"] = h => h.Date,
            ["name"] = h => h.Name,
            ["type"] = h => h.Type,
        };

    public Expression<Func<Holiday, bool>> Search(string term) => Predicates.ContainsAny<Holiday>(term, h => h.Name);

    public Expression<Func<Holiday, bool>> Filter(HolidayFilter filter) => Predicates.Always<Holiday>()
        .And(filter.DateFrom is { } from ? h => h.Date >= from : Predicates.Always<Holiday>())
        .And(filter.DateTo is { } to ? h => h.Date <= to : Predicates.Always<Holiday>())
        .And(TypeFilter(filter.Type))
        .And(filter.CompanyId is { } companyId ? Holiday.AppliesTo(companyId) : Predicates.Always<Holiday>());

    private static Expression<Func<Holiday, bool>> TypeFilter(string? type) =>
        FilterPredicates.IsSet(type)
            ? type is Holiday.PublicType or Holiday.CompanyType ? h => h.Type == type : Predicates.Never<Holiday>()
            : Predicates.Always<Holiday>();
}

internal abstract class HolidayFieldsValidator<TRequest> : RequestValidator<TRequest>
    where TRequest : IHolidayFields
{
    protected HolidayFieldsValidator()
    {
        // A body without "date" binds to 0001-01-01: refuse it instead of moving the holiday there.
        RuleFor(x => x.Date).NotEqual(default(DateOnly)).WithMessage("Date is required.");
        RuleForText(x => x.Name, "Holiday name").RequiredText(100);
    }
}

internal sealed class HolidayCreateRequestValidator : HolidayFieldsValidator<HolidayCreateRequest>;

internal sealed class HolidayUpdateRequestValidator : HolidayFieldsValidator<HolidayUpdateRequest>
{
    public HolidayUpdateRequestValidator() => RuleForText(x => x.RowVersion).RequiredRowVersion();
}
