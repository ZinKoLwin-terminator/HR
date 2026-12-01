using Apex.Hrms.Application.Payroll.OvertimePolicies;
using Apex.Hrms.Application.Organization.Companies;
using Apex.Hrms.Application.Organization.JobGrades;
using Apex.Hrms.Application.Payroll.Components;
using Apex.Hrms.Application.Tests.Fakes;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll.Overtime;
using static Apex.Hrms.Application.Tests.Fakes.OvertimeFixtures;

namespace Apex.Hrms.Application.Tests.Payroll;

/// <summary>
/// Overtime policies through the real handlers: create, edit, delete, revise, end, read and preview. Today is Monday 2026-11-09 in the
/// fake clock. The figures are fictional and the rules are samples.
/// </summary>
public sealed class OvertimePolicyHandlerTests : IDisposable
{
    private readonly TestHost host = new();

    public void Dispose() => host.Dispose();

    private async Task<OvertimePolicyDto> CompanyPolicyAsync()
    {
        var company = await host.CreateCompanyAsync();
        return await host.CreatePolicyAsync(NewPolicy(company.Id));
    }

    /// <summary>The seeded employee with one approved entry on 2026-11-03, processed: the default policy is used up to that date.</summary>
    private async Task<PayrollSeed> UsedDefaultAsync()
    {
        var seed = await host.SeedPayrollAsync();
        host.AddApprovedOvertime(seed.Employee.Id, new DateOnly(2026, 11, 3), new TimeOnly(18, 0), new TimeOnly(20, 0));
        await host.ProcessedAsync(await host.CreateRunAsync());
        return seed;
    }

    // ---- Reading ----

    [Fact]
    public async Task The_seeded_policy_is_listed_with_its_rates_and_read_only_fields()
    {
        var policy = Assert.Single(await host.PoliciesAsync());

        Assert.Equal("Default", policy.Name);
        Assert.True(policy.IsDefault);
        Assert.False(policy.IsUsed);
        Assert.Null(policy.LastUsedOn);
        Assert.Equal("Current", policy.Status);
        Assert.Equal("ActualWorkingDays", policy.DivisorMethod);
        Assert.Equal(["Normal", "RestDay", "PublicHoliday", "CompanyHoliday"], policy.Rates.Select(rate => rate.DayType));
        Assert.All(policy.Rates, rate => Assert.Equal((0, (int?)null, "Multiplier", 1.5m), (rate.FromMinutes, rate.ToMinutes, rate.RateType, rate.Value)));
    }

    [Fact]
    public async Task A_policy_a_payslip_used_says_so_with_the_last_date()
    {
        await UsedDefaultAsync();

        var policy = await host.DefaultPolicyAsync();

        Assert.True(policy.IsUsed);
        Assert.Equal(new DateOnly(2026, 11, 3), policy.LastUsedOn);
        Assert.Equal(new DateOnly(2026, 11, 3), (await host.GetPolicyAsync(policy.Id)).LastUsedOn);
    }

    [Fact]
    public async Task The_query_filters_by_status_and_group_and_sorts()
    {
        var company = await host.CreateCompanyAsync();
        await host.CreatePolicyAsync(NewPolicy(company.Id, "Past") with { EffectiveFrom = new DateOnly(2025, 1, 1), EffectiveTo = new DateOnly(2025, 12, 31) });
        await host.CreatePolicyAsync(NewPolicy(company.Id, "Now"));
        await host.CreatePolicyAsync(NewPolicy(null, "Interns later") with { EmploymentType = "Intern", EffectiveFrom = new DateOnly(2027, 1, 1) });

        async Task<string[]> Names(OvertimePolicyFilter filter, string? search = null) =>
            [.. ResultAssert.Succeeded(await host.Get<IQueryHandler<OvertimePolicyDto, OvertimePolicyFilter>>()
                .HandleAsync(new PageRequest<OvertimePolicyFilter>(0, 50, new SortState("name", "asc"), search, filter), default)).Items.Select(item => item.Name)];

        Assert.Equal(["Past"], await Names(new OvertimePolicyFilter("Ended")));
        Assert.Equal(["Default", "Now"], await Names(new OvertimePolicyFilter("Current")));
        Assert.Equal(["Interns later"], await Names(new OvertimePolicyFilter("Upcoming")));
        Assert.Equal(["Now", "Past"], await Names(new OvertimePolicyFilter(CompanyId: company.Id)));
        Assert.Equal(["Interns later"], await Names(new OvertimePolicyFilter(EmploymentType: "Intern")));
        Assert.Equal(["Interns later"], await Names(new OvertimePolicyFilter(), "later"));
        Assert.Empty(await Names(new OvertimePolicyFilter("Nonsense")));
    }

    // ---- Creating ----

    [Fact]
    public async Task A_policy_is_created_for_a_group_and_the_activity_names_it_without_figures()
    {
        var company = await host.CreateCompanyAsync();
        var grade = await host.CreateJobGradeAsync();

        var policy = await host.CreatePolicyAsync(NewPolicy(company.Id) with
        {
            JobGradeId = grade.Id,
            EmploymentType = "Contract",
            MaxBasicSalary = 123456m,
            NightStart = new TimeOnly(22, 0),
            NightEnd = new TimeOnly(6, 0),
            NightRateType = "Multiplier",
            NightRateValue = 0.25m,
            Rates =
            [
                .. Rates(value: 2m).Where(rate => rate.DayType != "Normal"),
                new OvertimeRateDto("Normal", 120, null, "Multiplier", 2m),
                new OvertimeRateDto("Normal", 0, 120, "Multiplier", 1.5m),
            ],
        });

        Assert.Equal((company.Id, grade.Id, "Contract"), (policy.CompanyId!.Value, policy.JobGradeId!.Value, policy.EmploymentType));
        Assert.False(policy.IsDefault);
        Assert.Equal([0, 120], policy.Rates.Where(rate => rate.DayType == "Normal").Select(rate => rate.FromMinutes));
        Assert.Equal(new TimeOnly(22, 0), policy.NightStart);
        Assert.Equal("Overtime policy \"Company overtime\" created", host.ActivityLog.LastMessage);
    }

    [Fact]
    public async Task Unknown_texts_and_a_missing_name_are_field_errors()
    {
        var request = NewPolicy(null) with { EmploymentType = "Intern" };

        ResultAssert.FailedOnField(await host.CreatePolicy(request with { Name = " " }), "name");
        ResultAssert.FailedOnField(await host.CreatePolicy(request with { BaseType = "Gross" }), "baseType");
        ResultAssert.FailedOnField(await host.CreatePolicy(request with { DivisorMethod = "Guess" }), "divisorMethod");
        ResultAssert.FailedOnField(await host.CreatePolicy(request with { HoursMethod = null }), "hoursMethod");
        ResultAssert.FailedOnField(await host.CreatePolicy(request with { LateApproval = "Maybe" }), "lateApproval");
        ResultAssert.FailedOnField(await host.CreatePolicy(request with { EmploymentType = "Seasonal" }), "employmentType");
        ResultAssert.FailedOnField(await host.CreatePolicy(request with { Rates = null }), "rates");
        ResultAssert.FailedOnField(await host.CreatePolicy(request with { Rates = [new OvertimeRateDto("Sunday", 0, null, "Multiplier", 1m)] }), "rates");
        ResultAssert.FailedOnField(await host.CreatePolicy(request with { Rates = Rates("Triple") }), "rates");
        ResultAssert.FailedOnField(await host.CreatePolicy(request with { EffectiveFrom = default }), "effectiveFrom");
    }

    [Fact]
    public async Task The_company_job_grade_and_components_must_exist_and_every_component_must_be_an_earning()
    {
        var company = await host.CreateCompanyAsync();
        var housing = await host.CreateComponentAsync(PayrollFixtures.NewComponent());
        var transport = await host.CreateComponentAsync(PayrollFixtures.NewComponent("TRANSPORT", "Transport", "Earning", "Fixed", 50m));
        var tax = await host.CreateComponentAsync(PayrollFixtures.NewComponent("TAX", "Tax", "Deduction", "PercentOfGross", 5m));
        var request = NewPolicy(company.Id) with { BaseType = "BasicPlusComponents" };

        ResultAssert.FailedOnField(await host.CreatePolicy(NewPolicy(999)), "companyId");
        ResultAssert.FailedOnField(await host.CreatePolicy(NewPolicy(company.Id) with { JobGradeId = 999 }), "jobGradeId");
        ResultAssert.FailedOnField(await host.CreatePolicy(request), "componentIds");
        ResultAssert.FailedOnField(await host.CreatePolicy(request with { ComponentIds = [999] }), "componentIds");
        var mixed = ResultAssert.FailedOnField(
            await host.CreatePolicy(request with { ComponentIds = [housing.Id, tax.Id] }), "componentIds", "Every chosen component must be an earning.");
        Assert.Equal(["Choose earnings only."], mixed.FieldErrors!["componentIds"]);
        ResultAssert.FailedOnField(await host.CreatePolicy(request with { ComponentIds = [tax.Id] }), "componentIds");
        Assert.Equal([housing.Id, transport.Id], (await host.CreatePolicyAsync(request with { ComponentIds = [transport.Id, housing.Id] })).ComponentIds);
    }

    [Fact]
    public async Task Versions_of_a_group_do_not_overlap_but_other_groups_are_free()
    {
        var company = await host.CreateCompanyAsync();
        await host.CreatePolicyAsync(NewPolicy(company.Id) with { EffectiveTo = new DateOnly(2026, 6, 30) });

        ResultAssert.FailedOnField(await host.CreatePolicy(NewPolicy(company.Id)), "effectiveFrom");
        ResultAssert.FailedOnField(await host.CreatePolicy(NewPolicy(company.Id) with { EffectiveFrom = new DateOnly(2026, 6, 30) }), "effectiveFrom");
        ResultAssert.FailedOnField(await host.CreatePolicy(NewPolicy(company.Id) with { EffectiveFrom = new DateOnly(2025, 1, 1) }), "effectiveFrom");
        await host.CreatePolicyAsync(NewPolicy(company.Id) with { EmploymentType = "Contract" });

        // A gap is allowed for a group other than everyone: the less specific policy applies meanwhile.
        await host.CreatePolicyAsync(NewPolicy(company.Id) with { EffectiveFrom = new DateOnly(2026, 9, 1) });
    }

    [Fact]
    public async Task The_group_for_everyone_takes_no_second_policy_and_no_gap()
    {
        ResultAssert.FailedOnField(await host.CreatePolicy(NewPolicy(null)), "effectiveFrom");
        ResultAssert.FailedOnField(
            await host.CreatePolicy(NewPolicy(null) with { EffectiveFrom = new DateOnly(1990, 1, 1), EffectiveTo = new DateOnly(1998, 12, 31) }),
            "effectiveFrom",
            "The policy for everyone must always be in force.");
        await host.CreatePolicyAsync(NewPolicy(null) with { EffectiveFrom = new DateOnly(1990, 1, 1), EffectiveTo = new DateOnly(1999, 12, 31) });
    }

    [Fact]
    public async Task Without_any_policy_for_everyone_one_without_an_end_can_be_created()
    {
        host.RemoveEveryPolicy();

        ResultAssert.FailedOnField(await host.CreatePolicy(NewPolicy(null) with { EffectiveTo = new DateOnly(2030, 1, 1) }), "effectiveTo");
        Assert.True((await host.CreatePolicyAsync(NewPolicy(null))).IsDefault);
    }

    // ---- Editing ----

    [Fact]
    public async Task An_unused_policy_is_edited_and_its_row_version_moves_even_when_only_the_rates_change()
    {
        var policy = await CompanyPolicyAsync();

        var edited = ResultAssert.Succeeded(await host.UpdatePolicy(policy.Id, UpdateOf(policy) with { Rates = Rates(value: 2m) }));

        Assert.All(edited.Rates, rate => Assert.Equal(2m, rate.Value));
        Assert.NotEqual(policy.RowVersion, edited.RowVersion);
        Assert.Equal("Overtime policy \"Company overtime\" updated", host.ActivityLog.LastMessage);
        ResultAssert.Failed(await host.UpdatePolicy(policy.Id, UpdateOf(policy)), ErrorType.Conflict); // stale
        ResultAssert.FailedOnField(await host.UpdatePolicy(policy.Id, UpdateOf(policy) with { RowVersion = null }), "rowVersion");
        ResultAssert.Failed(await host.UpdatePolicy(999, UpdateOf(edited)), ErrorType.NotFound);
    }

    [Fact]
    public async Task A_used_policy_is_not_edited_or_deleted()
    {
        await UsedDefaultAsync();
        var policy = await host.DefaultPolicyAsync();

        ResultAssert.Failed(await host.UpdatePolicy(policy.Id, UpdateOf(policy)), ErrorType.Conflict, OvertimePolicy.UsedMessage);
        policy = await host.DefaultPolicyAsync();
        ResultAssert.Failed(await host.DeletePolicy(policy), ErrorType.Conflict, OvertimePolicy.UsedMessage);
    }

    [Fact]
    public async Task An_edit_keeps_the_group_free_of_overlap_and_the_one_for_everyone_always_in_force()
    {
        var company = await host.CreateCompanyAsync();
        await host.CreatePolicyAsync(NewPolicy(company.Id, "First") with { EffectiveTo = new DateOnly(2026, 6, 30) });
        var second = await host.CreatePolicyAsync(NewPolicy(company.Id, "Second") with { EffectiveFrom = new DateOnly(2026, 7, 1) });
        ResultAssert.FailedOnField(await host.UpdatePolicy(second.Id, UpdateOf(second) with { EffectiveFrom = new DateOnly(2026, 6, 1) }), "effectiveFrom");
        second = await host.GetPolicyAsync(second.Id);
        second = ResultAssert.Succeeded(await host.UpdatePolicy(second.Id, UpdateOf(second) with { EffectiveFrom = new DateOnly(2026, 8, 1) }));

        var everyone = await host.DefaultPolicyAsync();
        ResultAssert.FailedOnField(await host.UpdatePolicy(everyone.Id, UpdateOf(everyone) with { EffectiveTo = new DateOnly(2030, 1, 1) }), "effectiveTo");
        everyone = await host.DefaultPolicyAsync();
        ResultAssert.FailedOnField(await host.UpdatePolicy(everyone.Id, UpdateOf(everyone) with { EffectiveFrom = new DateOnly(2010, 1, 1) }), "effectiveFrom");
    }

    [Fact]
    public async Task No_version_of_the_policy_for_everyone_moves_to_another_group()
    {
        var company = await host.CreateCompanyAsync();
        var grade = await host.CreateJobGradeAsync();
        var first = await host.DefaultPolicyAsync();
        var second = ResultAssert.Succeeded(await host.RevisePolicy(first.Id, RevisionOf(first, new DateOnly(2026, 12, 1))));
        await host.CreatePolicyAsync(NewPolicy(null) with { EffectiveFrom = new DateOnly(1990, 1, 1), EffectiveTo = new DateOnly(1999, 12, 31) });

        foreach (var id in (await host.PoliciesAsync()).Where(policy => policy.IsDefault).Select(policy => policy.Id).ToList())
        {
            foreach (var move in new Func<OvertimePolicyUpdateRequest, OvertimePolicyUpdateRequest>[]
            {
                request => request with { CompanyId = company.Id },
                request => request with { JobGradeId = grade.Id },
                request => request with { EmploymentType = "Intern" },
            })
            {
                var error = ResultAssert.FailedOnField(
                    await host.UpdatePolicy(id, move(UpdateOf(await host.GetPolicyAsync(id)))), "companyId", "The policy for everyone must stay for everyone.");
                Assert.Equal(["The policy for everyone must stay for everyone."], error.FieldErrors!["companyId"]);
            }
        }

        Assert.Equal(3, (await host.PoliciesAsync()).Count(policy => policy.IsDefault));
        Assert.True((await host.GetPolicyAsync(second.Id)).IsDefault);
    }

    [Fact]
    public async Task A_policy_of_another_group_may_move_to_a_free_group()
    {
        var policy = await CompanyPolicyAsync();

        var moved = ResultAssert.Succeeded(await host.UpdatePolicy(policy.Id, UpdateOf(policy) with { CompanyId = null, EmploymentType = "Intern" }));

        Assert.Equal(((int?)null, "Intern"), (moved.CompanyId, moved.EmploymentType));
    }

    // ---- Deleting ----

    [Fact]
    public async Task Deleting_a_version_gives_its_end_to_the_version_right_before_it()
    {
        var first = await CompanyPolicyAsync();
        var second = ResultAssert.Succeeded(await host.RevisePolicy(first.Id, RevisionOf(first, new DateOnly(2026, 12, 1))));
        Assert.Equal(new DateOnly(2026, 11, 30), (await host.GetPolicyAsync(first.Id)).EffectiveTo);

        Assert.True((await host.DeletePolicy(second)).IsSuccess);

        Assert.Null((await host.GetPolicyAsync(first.Id)).EffectiveTo);
        Assert.Equal("Overtime policy \"Revised overtime\" deleted", host.ActivityLog.LastMessage);
        ResultAssert.Failed(await host.Get<IGetByIdHandler<OvertimePolicyDto>>().HandleAsync(second.Id, default), ErrorType.NotFound);
    }

    [Fact]
    public async Task The_only_or_first_version_for_everyone_stays()
    {
        var only = await host.DefaultPolicyAsync();
        ResultAssert.Failed(await host.DeletePolicy(only), ErrorType.Conflict, "The only version of the policy for everyone cannot be deleted.");

        only = await host.DefaultPolicyAsync();
        var revised = ResultAssert.Succeeded(await host.RevisePolicy(only.Id, RevisionOf(only, new DateOnly(2026, 12, 1))));
        var first = await host.DefaultPolicyAsync();
        ResultAssert.Failed(await host.DeletePolicy(first), ErrorType.Conflict);

        // The later one may go: the first takes over.
        Assert.True((await host.DeletePolicy(await host.GetPolicyAsync(revised.Id))).IsSuccess);
        Assert.Null((await host.DefaultPolicyAsync()).EffectiveTo);
    }

    [Fact]
    public async Task The_first_version_of_another_group_may_be_deleted()
    {
        var policy = await CompanyPolicyAsync();

        Assert.True((await host.DeletePolicy(policy)).IsSuccess);
        Assert.Single(await host.PoliciesAsync());
    }

    // ---- Revising ----

    [Fact]
    public async Task A_revision_adds_a_version_with_the_same_group_and_returns_it()
    {
        var policy = await CompanyPolicyAsync();

        var revised = ResultAssert.Succeeded(await host.RevisePolicy(policy.Id, RevisionOf(policy, new DateOnly(2026, 12, 1))));

        Assert.NotEqual(policy.Id, revised.Id);
        Assert.Equal(policy.CompanyId, revised.CompanyId);
        Assert.Equal(new DateOnly(2026, 12, 1), revised.EffectiveFrom);
        Assert.Null(revised.EffectiveTo);
        Assert.Equal("Upcoming", revised.Status);
        Assert.All(revised.Rates, rate => Assert.Equal(2m, rate.Value));
        Assert.Equal("Overtime policy \"Revised overtime\" revised from 2026-12-01", host.ActivityLog.LastMessage);
    }

    [Fact]
    public async Task A_used_policy_is_revised_only_after_the_last_date_on_any_payslip_pending_approval_included()
    {
        await UsedDefaultAsync(); // the run is Pending Approval
        var policy = await host.DefaultPolicyAsync();

        ResultAssert.FailedOnField(await host.RevisePolicy(policy.Id, RevisionOf(policy, new DateOnly(2026, 11, 3))), "effectiveFrom");
        policy = await host.DefaultPolicyAsync();
        var revised = ResultAssert.Succeeded(await host.RevisePolicy(policy.Id, RevisionOf(policy, new DateOnly(2026, 11, 4))));

        Assert.True(revised.IsDefault);
        Assert.Equal(new DateOnly(2026, 11, 3), (await host.DefaultPolicyAsync()).EffectiveTo);
    }

    [Fact]
    public async Task A_revision_needs_a_row_version_valid_rules_and_existing_components()
    {
        var policy = await CompanyPolicyAsync();
        var request = RevisionOf(policy, new DateOnly(2026, 12, 1));

        ResultAssert.FailedOnField(await host.RevisePolicy(policy.Id, request with { RowVersion = null }), "rowVersion");
        ResultAssert.FailedOnField(await host.RevisePolicy(policy.Id, request with { HoursPerDay = 0 }), "hoursPerDay");
        policy = await host.GetPolicyAsync(policy.Id);
        ResultAssert.FailedOnField(
            await host.RevisePolicy(policy.Id, RevisionOf(policy, new DateOnly(2026, 12, 1)) with { BaseType = "BasicPlusComponents", ComponentIds = [999] }),
            "componentIds");
        ResultAssert.Failed(await host.Command<ReviseOvertimePolicyCommand, OvertimePolicyDto>(new ReviseOvertimePolicyCommand(policy.Id, null)), ErrorType.Validation);
        Assert.Null((await host.GetPolicyAsync(policy.Id)).EffectiveTo);
    }

    // ---- Ending ----

    [Fact]
    public async Task A_policy_ends_but_not_the_one_for_everyone()
    {
        var policy = await CompanyPolicyAsync();

        var ended = ResultAssert.Succeeded(await host.EndPolicy(policy, new DateOnly(2026, 11, 30)));

        Assert.Equal(new DateOnly(2026, 11, 30), ended.EffectiveTo);
        Assert.Equal("Overtime policy \"Company overtime\" ends on 2026-11-30", host.ActivityLog.LastMessage);
        ResultAssert.FailedOnField(await host.EndPolicy(ended, null), "effectiveTo");
        ResultAssert.Failed(await host.EndPolicy(await host.DefaultPolicyAsync(), new DateOnly(2030, 1, 1)), ErrorType.Conflict, OvertimePolicy.EveryoneCannotEndMessage);
    }

    [Fact]
    public async Task A_used_policy_does_not_end_before_the_last_used_date_and_an_end_never_moves_later()
    {
        var seed = await host.SeedPayrollAsync();
        var policy = await host.CreatePolicyAsync(NewPolicy(seed.Org.Company.Id));
        host.AddApprovedOvertime(seed.Employee.Id, new DateOnly(2026, 11, 3), new TimeOnly(18, 0), new TimeOnly(20, 0));
        await host.ProcessedAsync(await host.CreateRunAsync());

        ResultAssert.FailedOnField(await host.EndPolicy(await host.GetPolicyAsync(policy.Id), new DateOnly(2026, 11, 2)), "effectiveTo");
        ResultAssert.Succeeded(await host.EndPolicy(await host.GetPolicyAsync(policy.Id), new DateOnly(2026, 11, 30)));
        await host.CreatePolicyAsync(NewPolicy(seed.Org.Company.Id, "Later") with { EffectiveFrom = new DateOnly(2027, 1, 1) });

        // Not even into the gap before the next version.
        ResultAssert.FailedOnField(
            await host.EndPolicy(await host.GetPolicyAsync(policy.Id), new DateOnly(2026, 12, 15)),
            "effectiveTo",
            "The policy already ends on 2026-11-30; its end cannot move later.");
        ResultAssert.FailedOnField(await host.EndPolicy(await host.GetPolicyAsync(policy.Id), new DateOnly(2027, 1, 1)), "effectiveTo");
        ResultAssert.Succeeded(await host.EndPolicy(await host.GetPolicyAsync(policy.Id), new DateOnly(2026, 11, 3)));
        Assert.Equal(new DateOnly(2026, 11, 3), (await host.GetPolicyAsync(policy.Id)).EffectiveTo);
    }

    // ---- One at a time ----

    [Fact]
    public async Task Every_change_runs_under_the_overtime_lock_and_is_refused_while_another_holds_it()
    {
        var policy = await CompanyPolicyAsync();
        Assert.Equal([LockName], host.UnitOfWork.TransactionLocks);
        Assert.Equal(1, host.UnitOfWork.Commits);
        host.UnitOfWork.HeldElsewhere.Add(LockName);

        ResultAssert.Failed(await host.CreatePolicy(NewPolicy(null) with { EmploymentType = "Intern" }), ErrorType.Conflict);
        ResultAssert.Failed(await host.UpdatePolicy(policy.Id, UpdateOf(policy)), ErrorType.Conflict);
        ResultAssert.Failed(await host.RevisePolicy(policy.Id, RevisionOf(policy, new DateOnly(2026, 12, 1))), ErrorType.Conflict);
        ResultAssert.Failed(await host.EndPolicy(policy, new DateOnly(2026, 12, 1)), ErrorType.Conflict);
        ResultAssert.Failed(await host.DeletePolicy(policy), ErrorType.Conflict);
        Assert.Equal(Enumerable.Repeat(LockName, 6), host.UnitOfWork.TransactionLocks);
    }

    [Fact]
    public async Task The_usage_is_read_after_the_lock_is_held()
    {
        var seed = await host.SeedPayrollAsync();
        var policy = await host.CreatePolicyAsync(NewPolicy(seed.Org.Company.Id));
        host.AddApprovedOvertime(seed.Employee.Id, new DateOnly(2026, 11, 3), new TimeOnly(18, 0), new TimeOnly(20, 0));
        var run = await host.CreateRunAsync();

        // "Another request" processes the run just before this one gets the lock.
        var first = true;
        host.UnitOfWork.OnBeginTransaction = _ =>
        {
            if (first)
            {
                first = false;
                Assert.True(host.Process(run).GetAwaiter().GetResult().IsSuccess);
            }
        };

        ResultAssert.Failed(await host.UpdatePolicy(policy.Id, UpdateOf(policy)), ErrorType.Conflict, OvertimePolicy.UsedMessage);
    }

    // ---- References ----

    [Fact]
    public async Task A_company_job_grade_or_component_a_policy_uses_is_not_deleted()
    {
        var company = await host.CreateCompanyAsync();
        var grade = await host.CreateJobGradeAsync();
        var housing = await host.CreateComponentAsync(PayrollFixtures.NewComponent());
        await host.CreatePolicyAsync(NewPolicy(company.Id) with { JobGradeId = grade.Id, BaseType = "BasicPlusComponents", ComponentIds = [housing.Id] });

        async Task<string> Refused<TDto>(int id, byte[] rowVersion) => ResultAssert.Failed(
            await host.Get<IDeleteHandler<TDto>>().HandleAsync(id, Requests.Version(rowVersion), default), ErrorType.Conflict).Message;

        Assert.Contains("1 overtime policy(ies)", await Refused<CompanyDto>(company.Id, company.RowVersion), StringComparison.Ordinal);
        Assert.Contains("1 overtime policy(ies)", await Refused<JobGradeDto>(grade.Id, grade.RowVersion), StringComparison.Ordinal);
        Assert.Contains("1 overtime policy(ies)", await Refused<SalaryComponentDto>(housing.Id, housing.RowVersion), StringComparison.Ordinal);
    }

    // ---- Preview ----

    private Task<Result<OvertimePreviewDto>> Preview(OvertimePreviewRequest request) =>
        host.Get<IOvertimePreviewHandler>().HandleAsync(request, default);

    private static OvertimePreviewRequest NewPreview(OvertimePolicyCreateRequest? policy = null) => new()
    {
        Policy = policy ?? NewPolicy(null),
        BasicSalary = 900_000m,
        WorkingDays = 20,
        DayType = "Normal",
        StartTime = new TimeOnly(18, 0),
        EndTime = new TimeOnly(20, 0),
    };

    [Fact]
    public async Task A_preview_works_out_one_entry_and_saves_nothing()
    {
        var preview = ResultAssert.Succeeded(await Preview(NewPreview()));

        Assert.True(preview.IsEligible);
        Assert.Equal((120, 120, (decimal?)5625m, 16_875m), (preview.ApprovedMinutes, preview.PayableMinutes, preview.HourlyRate, preview.Total));
        Assert.Equal("2 h × 5625 × 1.5", Assert.Single(preview.Lines).Basis);
        Assert.Null(preview.Note);
        Assert.Equal(0, host.UnitOfWork.SaveCount);
        Assert.Single(await host.PoliciesAsync());
    }

    [Fact]
    public async Task A_preview_counts_every_selected_component_the_shift_hours_and_the_approved_minutes()
    {
        var housing = await host.CreateComponentAsync(PayrollFixtures.NewComponent());

        var preview = ResultAssert.Succeeded(await Preview(NewPreview(NewPolicy(null) with
        {
            Name = "",
            EffectiveFrom = default,
            BaseType = "BasicPlusComponents",
            ComponentIds = [housing.Id],
            HoursMethod = "FromShift",
            MinutesSource = "LowerOfApprovedAndActual",
            DailyCapMinutes = 60,
        }) with { ShiftHours = 7.5m }));

        Assert.Equal(6600m, preview.HourlyRate); // (900,000 + 10%) / (20 x 7.5)
        Assert.Equal(60, preview.PayableMinutes);
        Assert.Equal("Over the daily cap.", preview.Note);
    }

    [Fact]
    public async Task A_preview_of_someone_above_the_limit_pays_nothing()
    {
        var preview = ResultAssert.Succeeded(await Preview(NewPreview(NewPolicy(null) with { MaxBasicSalary = 800_000m })));

        Assert.False(preview.IsEligible);
        Assert.Equal((0, 0m), (preview.PayableMinutes, preview.Total));
        Assert.Equal("Basic salary is above the policy limit.", preview.Note);
    }

    [Fact]
    public async Task A_preview_checks_its_input_and_needs_a_policy_for_everyone()
    {
        ResultAssert.FailedOnField(await Preview(NewPreview() with { Policy = null }), "policy");
        ResultAssert.FailedOnField(await Preview(NewPreview() with { BasicSalary = -1 }), "basicSalary");
        ResultAssert.FailedOnField(await Preview(NewPreview() with { WorkingDays = 32 }), "workingDays");
        ResultAssert.FailedOnField(await Preview(NewPreview() with { DayType = "Sunday" }), "dayType");
        ResultAssert.FailedOnField(await Preview(NewPreview() with { EndTime = new TimeOnly(18, 0) }), "endTime");
        ResultAssert.FailedOnField(await Preview(NewPreview(NewPolicy(null) with { HoursPerDay = 0 })), "hoursPerDay");
        host.RemoveEveryPolicy();
        ResultAssert.Failed(await Preview(NewPreview(NewPolicy(1))), ErrorType.Conflict, "There is no overtime policy for everyone. Add one first.");
        ResultAssert.Succeeded(await Preview(NewPreview()));
    }
}
