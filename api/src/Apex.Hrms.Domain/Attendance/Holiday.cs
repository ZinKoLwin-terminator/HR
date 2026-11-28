using System.Linq.Expressions;
using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Attendance;

/// <summary>
/// The editable fields of a holiday. <see cref="Type"/> is "Public" or "Company". <see cref="CompanyId"/> is the company a
/// company holiday is for; null means every company (and is the only value a public holiday may have).
/// </summary>
public sealed record HolidayDetails(DateOnly Date, string Name, string Type, int? CompanyId)
{
    /// <summary>Trims the text. Idempotent.</summary>
    public HolidayDetails Normalized() => this with
    {
        Name = TextNormalization.Clean(Name),
        Type = TextNormalization.Clean(Type),
    };
}

/// <summary>
/// A public or company holiday (att.Holiday). The leave module leaves these dates out of working-day counts and shows
/// them on its calendar; attendance owns writing them. A date holds either one holiday for every company (every public
/// holiday is one) or any number of company holidays, each for a different company, so an employee has at most one
/// holiday on a date (checked by the Application layer: the table has no unique index on the date).
/// A holiday applies to an employee when it is for every company (<see cref="CompanyId"/> null, always so for a public
/// holiday) or for the employee's company: see <see cref="AppliesTo(int)"/> and <see cref="AppliesToCompany"/>.
/// </summary>
public sealed class Holiday : AuditedEntity
{
    public const string PublicType = "Public";
    public const string CompanyType = "Company";

    private Holiday()
    {
    }

    public DateOnly Date { get; private set; }

    public string Name { get; private set; } = string.Empty;

    /// <summary>"Public" or "Company".</summary>
    public string Type { get; private set; } = string.Empty;

    /// <summary>The company a company holiday is for (org.Company); null means every company. Always null on a public holiday.</summary>
    public int? CompanyId { get; private set; }

    /// <summary>
    /// "This holiday applies to employees of <paramref name="companyId"/>": it is for every company or for that one.
    /// Translatable by EF Core, so it can filter a query; <see cref="AppliesToCompany"/> is the in-memory twin.
    /// </summary>
    public static Expression<Func<Holiday, bool>> AppliesTo(int companyId) =>
        holiday => holiday.CompanyId == null || holiday.CompanyId == companyId;

    /// <summary>Whether this holiday applies to employees of <paramref name="companyId"/> (see <see cref="AppliesTo(int)"/>).</summary>
    public bool AppliesToCompany(int companyId) => CompanyId is null || CompanyId == companyId;

    public static Result<Holiday> Create(HolidayDetails details)
    {
        var holiday = new Holiday();
        var result = holiday.Update(details);
        return result.IsFailure ? Result.Failure<Holiday>(result.Error) : Result.Success(holiday);
    }

    public static Result Validate(HolidayDetails details)
    {
        var normalized = details.Normalized();
        return new Violations()
            .Require("name", "Holiday name", normalized.Name)
            .AddIf(
                normalized.Type is not (PublicType or CompanyType),
                "type",
                "Type must be Public or Company.")
            .AddIf(
                normalized.Type == PublicType && normalized.CompanyId is not null,
                "companyId",
                "A public holiday applies to every company.")
            .ToResult();
    }

    public Result Update(HolidayDetails details)
    {
        var valid = Validate(details);
        if (valid.IsFailure)
        {
            return valid;
        }

        var normalized = details.Normalized();
        Date = normalized.Date;
        Name = normalized.Name;
        Type = normalized.Type;
        CompanyId = normalized.CompanyId;
        return Result.Success();
    }
}
