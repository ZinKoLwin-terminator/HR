using System.Linq.Expressions;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Payroll.OvertimePolicies;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Payroll.Overtime;

namespace Apex.Hrms.Application.Tests.Fakes;

/// <summary>Counts the component links of the policies in the fake repository (the table has no repository of its own).</summary>
internal sealed class PolicyComponentCounter(InMemoryRepository<OvertimePolicy> policies) : IRecordCounter<OvertimePolicyComponent>
{
    public Task<int> CountAsync(Expression<Func<OvertimePolicyComponent, bool>> predicate, CancellationToken cancellationToken) =>
        Task.FromResult(policies.Items.SelectMany(policy => policy.Components).Count(predicate.Compile()));
}

/// <summary>Counts the excluded job grades of the attendance bonus rules (owned by the rule, like the components of a policy).</summary>
internal sealed class BonusGradeCounter(InMemoryRepository<AttendanceBonusPolicy> policies) : IRecordCounter<AttendanceBonusPolicyExcludedGrade>
{
    public Task<int> CountAsync(Expression<Func<AttendanceBonusPolicyExcludedGrade, bool>> predicate, CancellationToken cancellationToken) =>
        Task.FromResult(policies.Items.SelectMany(policy => policy.ExcludedGrades).Count(predicate.Compile()));
}

/// <summary>Fictional overtime policies and the handler calls the overtime tests share. Today is Monday 2026-11-09 in the fake clock.</summary>
internal static class OvertimeFixtures
{
    public const string LockName = "overtime-pay";

    public static readonly DateOnly NewYear = new(2026, 1, 1);

    /// <summary>The policy the database project seeds: 1.5 times basic / (working days x 8) on every kind of day, for everyone.</summary>
    public static OvertimePolicy DefaultPolicy() => OvertimePolicy.Create(new OvertimePolicyDetails(
        new OvertimeGroup(null, null, null),
        new DateOnly(2000, 1, 1),
        null,
        new OvertimePolicyTerms(
            "Default",
            true,
            null,
            OvertimeBaseType.Basic,
            [],
            OvertimeDivisorMethod.ActualWorkingDays,
            null,
            OvertimeHoursMethod.Fixed,
            8m,
            OvertimeMinutesSource.Approved,
            15,
            720,
            0,
            OvertimeThresholdMode.CountAll,
            OvertimeRoundingMode.None,
            1,
            null,
            null,
            null,
            false,
            null,
            null,
            null,
            null,
            OvertimeLateApproval.Exclude,
            30,
            true,
            true,
            15,
            [.. Enum.GetValues<OvertimeDayType>().Select(dayType => new OvertimeRateDetails(dayType, 0, null, OvertimeRateType.Multiplier, 1.5m))]))).Value;

    public static OvertimeRateDto[] Rates(string type = "Multiplier", decimal value = 1.5m) =>
        [.. Enum.GetValues<OvertimeDayType>().Select(dayType => new OvertimeRateDto(OvertimeDayTypeText.ToText(dayType), 0, null, type, value))];

    /// <summary>A policy like the default one, for a company from 2026-01-01.</summary>
    public static OvertimePolicyCreateRequest NewPolicy(int? companyId, string name = "Company overtime") => new()
    {
        Name = name,
        CompanyId = companyId,
        EffectiveFrom = NewYear,
        DivisorMethod = "ActualWorkingDays",
        Rates = Rates(),
    };

    public static OvertimePolicyUpdateRequest UpdateOf(OvertimePolicyDto current) => new()
    {
        Name = current.Name,
        CompanyId = current.CompanyId,
        JobGradeId = current.JobGradeId,
        EmploymentType = current.EmploymentType,
        EffectiveFrom = current.EffectiveFrom,
        EffectiveTo = current.EffectiveTo,
        DivisorMethod = current.DivisorMethod,
        DivisorValue = current.DivisorValue,
        Rates = current.Rates,
        RowVersion = Requests.Version(current.RowVersion),
    };

    public static OvertimePolicyReviseRequest RevisionOf(OvertimePolicyDto current, DateOnly from, string name = "Revised overtime") => new()
    {
        Name = name,
        EffectiveFrom = from,
        DivisorMethod = current.DivisorMethod,
        DivisorValue = current.DivisorValue,
        Rates = Rates(value: 2m),
        RowVersion = Requests.Version(current.RowVersion),
    };

    public static Task<Result<OvertimePolicyDto>> CreatePolicy(this TestHost host, OvertimePolicyCreateRequest request) =>
        host.Get<ICreateHandler<OvertimePolicyCreateRequest, OvertimePolicyDto>>().HandleAsync(request, default);

    public static async Task<OvertimePolicyDto> CreatePolicyAsync(this TestHost host, OvertimePolicyCreateRequest request) =>
        ResultAssert.Succeeded(await host.CreatePolicy(request));

    public static Task<Result<OvertimePolicyDto>> UpdatePolicy(this TestHost host, int id, OvertimePolicyUpdateRequest request) =>
        host.Get<IUpdateHandler<OvertimePolicyUpdateRequest, OvertimePolicyDto>>().HandleAsync(id, request, default);

    public static Task<Result> DeletePolicy(this TestHost host, OvertimePolicyDto policy) =>
        host.Get<IDeleteHandler<OvertimePolicyDto>>().HandleAsync(policy.Id, Requests.Version(policy.RowVersion), default);

    public static Task<Result<OvertimePolicyDto>> RevisePolicy(this TestHost host, int id, OvertimePolicyReviseRequest request) =>
        host.Command<ReviseOvertimePolicyCommand, OvertimePolicyDto>(new ReviseOvertimePolicyCommand(id, request));

    public static Task<Result<OvertimePolicyDto>> EndPolicy(this TestHost host, OvertimePolicyDto policy, DateOnly? to) =>
        host.Command<EndOvertimePolicyCommand, OvertimePolicyDto>(new EndOvertimePolicyCommand(policy.Id, Requests.Version(policy.RowVersion), to));

    public static async Task<OvertimePolicyDto> GetPolicyAsync(this TestHost host, int id) =>
        ResultAssert.Succeeded(await host.Get<IGetByIdHandler<OvertimePolicyDto>>().HandleAsync(id, default));

    public static async Task<IReadOnlyList<OvertimePolicyDto>> PoliciesAsync(this TestHost host) =>
        ResultAssert.Succeeded(await host.Get<IGetAllHandler<OvertimePolicyDto>>().HandleAsync(default));

    /// <summary>The seeded policy for everyone.</summary>
    public static async Task<OvertimePolicyDto> DefaultPolicyAsync(this TestHost host) =>
        (await host.PoliciesAsync()).Single(policy => policy.IsDefault && policy.EffectiveFrom == new DateOnly(2000, 1, 1));

    public static void RemoveEveryPolicy(this TestHost host)
    {
        foreach (var policy in host.Repository<OvertimePolicy>().Items.ToList())
        {
            host.Repository<OvertimePolicy>().Remove(policy);
        }
    }

    public static Task<Result<IReadOnlyList<PayslipOvertimeDto>>> PayslipOvertime(this TestHost host, int payslipId) =>
        host.Get<IPayslipOvertimeHandler>().HandleAsync(payslipId, default);
}
