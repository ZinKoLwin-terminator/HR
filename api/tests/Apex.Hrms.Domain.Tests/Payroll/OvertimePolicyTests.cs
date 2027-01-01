using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Payroll.Overtime;

namespace Apex.Hrms.Domain.Tests.Payroll;

/// <summary>The rules of an overtime policy that need no other record. They mirror every CHECK of the pay.OvertimePolicy tables. Fictional figures.</summary>
public sealed class OvertimePolicyTests
{
    private static readonly OvertimeGroup Everyone = new(null, null, null);

    internal static IReadOnlyList<OvertimeRateDetails> SameRates(OvertimeRateType type = OvertimeRateType.Multiplier, decimal value = 1.5m) =>
        [.. Enum.GetValues<OvertimeDayType>().Select(dayType => new OvertimeRateDetails(dayType, 0, null, type, value))];

    internal static OvertimePolicyTerms Terms() => new(
        "Default",
        IsEligible: true,
        MaxBasicSalary: null,
        OvertimeBaseType.Basic,
        [],
        OvertimeDivisorMethod.ActualWorkingDays,
        DivisorValue: null,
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
        SplitAtMidnight: false,
        null,
        null,
        null,
        null,
        OvertimeLateApproval.Exclude,
        30,
        PromptAfterCheckOut: true,
        ShowMissingRequest: true,
        PromptMinMinutes: 15,
        SameRates());

    internal static OvertimePolicyDetails Details(OvertimePolicyTerms? terms = null, OvertimeGroup? group = null, DateOnly? from = null, DateOnly? to = null) =>
        new(group ?? Everyone, from ?? new DateOnly(2000, 1, 1), to, terms ?? Terms());

    /// <summary>The policy the database project seeds.</summary>
    internal static OvertimePolicy Default() => OvertimePolicy.Create(Details()).Value;

    private static void Fails(OvertimePolicyTerms terms, string field)
    {
        var result = OvertimePolicy.Create(Details(terms));
        Assert.True(result.IsFailure, $"Expected a violation on {field}.");
        Assert.Equal(ErrorType.Validation, result.Error.Type);
        Assert.Contains(field, result.Error.FieldErrors!.Keys);
    }

    private static void Passes(OvertimePolicyTerms terms)
    {
        var result = OvertimePolicy.Create(Details(terms));
        Assert.True(result.IsSuccess, result.IsFailure ? string.Join(", ", result.Error.FieldErrors!.SelectMany(pair => pair.Value)) : null);
    }

    [Fact]
    public void The_default_policy_is_valid_for_everyone_and_keeps_its_values()
    {
        var policy = Default();

        Assert.True(policy.IsDefault);
        Assert.Equal("Default", policy.Name);
        Assert.Equal(4, policy.Rates.Count);
        Assert.All(policy.Rates, rate => Assert.Equal(1.5m, rate.Value));
        Assert.Equal(OvertimePolicyStatus.Current, policy.StatusOn(new DateOnly(2026, 11, 9)));
        Assert.Equal(OvertimePolicyStatus.Upcoming, policy.StatusOn(new DateOnly(1999, 12, 31)));
    }

    [Fact]
    public void Name_and_dates_are_checked()
    {
        Fails(Terms() with { Name = "  " }, "name");
        Fails(Terms() with { Name = new string('x', 101) }, "name");
        Assert.True(OvertimePolicy.Create(Details(from: default(DateOnly))).IsFailure);
        Assert.Contains("effectiveTo", OvertimePolicy.Create(Details(from: new DateOnly(2026, 2, 1), to: new DateOnly(2026, 1, 31))).Error.FieldErrors!.Keys);
        Assert.True(OvertimePolicy.Create(Details(from: new DateOnly(2026, 2, 1), to: new DateOnly(2026, 2, 1))).IsSuccess);
    }

    [Fact]
    public void Numbers_outside_the_table_checks_are_refused()
    {
        var terms = Terms();
        Fails(terms with { MaxBasicSalary = 0m }, "maxBasicSalary");
        Fails(terms with { MaxBasicSalary = 10.001m }, "maxBasicSalary");
        Passes(terms with { MaxBasicSalary = 0.01m });
        Fails(terms with { HoursPerDay = 0m }, "hoursPerDay");
        Fails(terms with { HoursPerDay = 24.01m }, "hoursPerDay");
        Fails(terms with { HoursPerDay = 7.555m }, "hoursPerDay");
        Passes(terms with { HoursPerDay = 24m });
        Fails(terms with { MinMinutes = 14 }, "minMinutes");
        Fails(terms with { MaxMinutes = 721 }, "maxMinutes");
        Fails(terms with { MinMinutes = 120, MaxMinutes = 60 }, "maxMinutes");
        Passes(terms with { MinMinutes = 60, MaxMinutes = 60 });
        Fails(terms with { ThresholdMinutes = -1 }, "thresholdMinutes");
        Fails(terms with { ThresholdMinutes = 721 }, "thresholdMinutes");
        Fails(terms with { RoundingMinutes = 0 }, "roundingMinutes");
        Fails(terms with { RoundingMinutes = 61 }, "roundingMinutes");
        Fails(terms with { DailyCapMinutes = 0 }, "dailyCapMinutes");
        Fails(terms with { WeeklyCapMinutes = 0 }, "weeklyCapMinutes");
        Fails(terms with { MonthlyCapMinutes = -5 }, "monthlyCapMinutes");
        Passes(terms with { DailyCapMinutes = 1, WeeklyCapMinutes = 1, MonthlyCapMinutes = 1 });
        Fails(terms with { PunchThresholdMinutes = -1 }, "punchThresholdMinutes");
        Fails(terms with { PunchThresholdMinutes = 721 }, "punchThresholdMinutes");
        Passes(terms with { PunchThresholdMinutes = 0 });
        Fails(terms with { PromptMinMinutes = 14 }, "promptMinMinutes");
        Fails(terms with { PromptMinMinutes = 721 }, "promptMinMinutes");
        Passes(terms with { PromptMinMinutes = 720, PromptAfterCheckOut = false, ShowMissingRequest = false });
    }

    [Theory]
    [InlineData(OvertimeDivisorMethod.FixedDays, 31)]
    [InlineData(OvertimeDivisorMethod.FixedMonthlyHours, 744)]
    [InlineData(OvertimeDivisorMethod.AnnualWeekly, 168)]
    public void A_divisor_is_at_least_1_and_has_a_limit_for_its_method(OvertimeDivisorMethod method, int max)
    {
        var terms = Terms() with { DivisorMethod = method };
        Fails(terms with { DivisorValue = null }, "divisorValue");
        Fails(terms with { DivisorValue = 0.9999m }, "divisorValue");
        Fails(terms with { DivisorValue = max + 0.0001m }, "divisorValue");
        Fails(terms with { DivisorValue = 1.00001m }, "divisorValue");
        Passes(terms with { DivisorValue = 1m });
        Passes(terms with { DivisorValue = max });
    }

    [Fact]
    public void A_divisor_is_required_when_any_rate_is_a_multiplier_and_has_no_value_for_actual_working_days()
    {
        var fixedOnly = Terms() with { DivisorMethod = null, Rates = SameRates(OvertimeRateType.FixedPerHour, 1700m) };
        Passes(fixedOnly);
        Fails(fixedOnly with { DivisorValue = 22m }, "divisorValue");
        Fails(Terms() with { DivisorMethod = null }, "divisorMethod");
        Fails(
            fixedOnly with
            {
                NightStart = new TimeOnly(22, 0),
                NightEnd = new TimeOnly(6, 0),
                NightRateType = OvertimeRateType.Multiplier,
                NightRateValue = 0.25m,
            },
            "divisorMethod");
        Fails(Terms() with { DivisorValue = 22m }, "divisorValue");
    }

    [Fact]
    public void The_night_premium_is_all_or_nothing_and_never_an_amount_per_day()
    {
        var night = Terms() with
        {
            NightStart = new TimeOnly(22, 0),
            NightEnd = new TimeOnly(6, 0),
            NightRateType = OvertimeRateType.Multiplier,
            NightRateValue = 0.25m,
        };
        Passes(night);
        Passes(night with { NightRateType = OvertimeRateType.FixedPerHour, NightRateValue = 500m });
        Fails(night with { NightStart = null }, "nightStart");
        Fails(night with { NightEnd = null }, "nightEnd");
        Fails(night with { NightEnd = night.NightStart }, "nightEnd");
        Fails(night with { NightRateType = null }, "nightRateType");
        Fails(night with { NightRateType = OvertimeRateType.FixedPerDay }, "nightRateType");
        Fails(night with { NightRateValue = null }, "nightRateValue");
        Fails(night with { NightRateValue = 0m }, "nightRateValue");
        Fails(night with { NightRateValue = 0.00001m }, "nightRateValue");

        // Seconds never reach the table, so two times that differ only in seconds are the same.
        Fails(night with { NightEnd = new TimeOnly(22, 0, 30) }, "nightEnd");
    }

    [Fact]
    public void Every_kind_of_day_needs_tiers_from_0_without_gaps_that_end_open()
    {
        var others = SameRates().Where(rate => rate.DayType != OvertimeDayType.Normal).ToList();
        OvertimePolicyTerms With(params (int From, int? To)[] tiers) => Terms() with
        {
            Rates = [.. others, .. tiers.Select(tier => new OvertimeRateDetails(OvertimeDayType.Normal, tier.From, tier.To, OvertimeRateType.Multiplier, 1m))],
        };

        Passes(With((0, 120), (120, 240), (240, null)));
        Passes(With((120, null), (0, 120))); // the order does not matter
        Fails(With(), "rates");
        Fails(With((15, null)), "rates");
        Fails(With((0, 120)), "rates");
        Fails(With((0, 120), (180, null)), "rates");
        Fails(With((0, 120), (60, null)), "rates");
        Fails(With((0, null), (120, null)), "rates");
        Fails(With((0, 0), (0, null)), "rates");
        Fails(With((0, 1441), (1441, null)), "rates");
        Fails(With((-30, 0), (0, null)), "rates");
        Fails(Terms() with { Rates = [] }, "rates");
    }

    [Fact]
    public void Rates_are_not_negative_and_have_at_most_4_decimals()
    {
        Passes(Terms() with { Rates = SameRates(value: 0m) });
        Passes(Terms() with { Rates = SameRates(value: 1.2345m) });
        Fails(Terms() with { Rates = SameRates(value: -0.5m) }, "rates");
        Fails(Terms() with { Rates = SameRates(value: 1.23456m) }, "rates");
        Fails(Terms() with { Rates = SameRates(value: 100.0001m) }, "rates");
        Fails(Terms() with { Rates = SameRates(OvertimeRateType.FixedPerHour, 1_000_000_000.0001m) }, "rates");
    }

    [Fact]
    public void A_base_with_components_needs_some_and_a_basic_base_keeps_none()
    {
        var terms = Terms() with { BaseType = OvertimeBaseType.BasicPlusComponents };
        Fails(terms, "componentIds");
        Fails(terms with { ComponentIds = [1, 1] }, "componentIds");
        Passes(terms with { ComponentIds = [1, 2] });
        Assert.Empty(OvertimePolicy.Create(Details(Terms() with { ComponentIds = [1, 2] })).Value.ComponentIds);
    }

    [Fact]
    public void A_policy_used_by_a_payslip_is_not_edited()
    {
        var policy = Default();

        var refused = policy.Update(Details(Terms() with { Name = "Changed" }), lastUsedOn: new DateOnly(2026, 11, 3));

        Assert.Equal(ErrorType.Conflict, refused.Error.Type);
        Assert.Equal("Default", policy.Name);
        Assert.True(policy.Update(Details(Terms() with { Name = "Changed" }), lastUsedOn: null).IsSuccess);
        Assert.Equal("Changed", policy.Name);
    }

    [Fact]
    public void An_edit_replaces_the_rates_and_keeps_the_rows_of_tiers_that_stay()
    {
        var policy = Default();
        var kept = policy.Rates.Single(rate => rate.DayType == OvertimeDayType.RestDay);

        Assert.True(policy.Update(
            Details(Terms() with
            {
                Rates =
                [
                    .. SameRates(value: 2m).Where(rate => rate.DayType != OvertimeDayType.Normal),
                    new(OvertimeDayType.Normal, 0, 120, OvertimeRateType.Multiplier, 1.5m),
                    new(OvertimeDayType.Normal, 120, null, OvertimeRateType.Multiplier, 2m),
                ],
            }),
            null).IsSuccess);

        Assert.Equal(5, policy.Rates.Count);
        Assert.Same(kept, policy.Rates.Single(rate => rate.DayType == OvertimeDayType.RestDay));
        Assert.Equal(2m, kept.Value);
        Assert.Equal([(0, (int?)120), (120, null)], policy.RatesOf(OvertimeDayType.Normal).Select(rate => (rate.FromMinutes, rate.ToMinutes)));
    }

    [Fact]
    public void A_revision_ends_the_version_the_day_before_and_takes_over_its_end()
    {
        var group = new OvertimeGroup(10, null, EmploymentType.Contract);
        var policy = OvertimePolicy.Create(Details(group: group, from: new DateOnly(2026, 1, 1), to: new DateOnly(2026, 12, 31))).Value;

        var revised = policy.Revise(new DateOnly(2026, 7, 1), Terms() with { Name = "Second half" }, lastUsedOn: new DateOnly(2026, 6, 30)).Value;

        Assert.Equal(new DateOnly(2026, 6, 30), policy.EffectiveTo);
        Assert.Equal(group, revised.Group);
        Assert.Equal(new DateOnly(2026, 7, 1), revised.EffectiveFrom);
        Assert.Equal(new DateOnly(2026, 12, 31), revised.EffectiveTo);
        Assert.Equal("Second half", revised.Name);
    }

    [Theory]
    [InlineData("2026-01-01", null)] // the start itself
    [InlineData("2025-12-31", null)] // before it
    [InlineData("2027-01-01", null)] // after the end
    [InlineData("2026-06-30", "2026-06-30")] // a date a payslip used
    [InlineData("0001-01-01", null)] // none given
    public void A_revision_starts_inside_the_version_after_its_start_and_after_the_last_used_date(string from, string? lastUsed)
    {
        var policy = OvertimePolicy.Create(Details(group: new OvertimeGroup(10, null, null), from: new DateOnly(2026, 1, 1), to: new DateOnly(2026, 12, 31))).Value;

        var result = policy.Revise(Iso(from), Terms(), lastUsed is null ? null : Iso(lastUsed));

        Assert.Contains("effectiveFrom", result.Error.FieldErrors!.Keys);
        Assert.Equal(new DateOnly(2026, 12, 31), policy.EffectiveTo);
    }

    [Fact]
    public void A_version_ends_on_or_after_its_start_and_the_last_used_date_and_the_one_for_everyone_never()
    {
        var policy = OvertimePolicy.Create(Details(group: new OvertimeGroup(10, null, null), from: new DateOnly(2026, 1, 1))).Value;
        var used = new DateOnly(2026, 11, 3);

        Assert.Contains("effectiveTo", policy.End(null, null).Error.FieldErrors!.Keys);
        Assert.Contains("effectiveTo", policy.End(new DateOnly(2025, 12, 31), null).Error.FieldErrors!.Keys);
        Assert.Contains("effectiveTo", policy.End(used.AddDays(-1), used).Error.FieldErrors!.Keys);
        Assert.Null(policy.EffectiveTo);
        Assert.True(policy.End(used.AddDays(5), used).IsSuccess);
        var later = policy.End(used.AddDays(6), used);
        Assert.Equal(["Must be on or before 2026-11-08."], later.Error.FieldErrors!["effectiveTo"]);
        Assert.True(policy.End(used.AddDays(5), used).IsSuccess); // the same day again changes nothing
        Assert.True(policy.End(used, used).IsSuccess);
        Assert.Equal(used, policy.EffectiveTo);
        Assert.Equal(OvertimePolicyStatus.Ended, policy.StatusOn(used.AddDays(1)));
        Assert.Equal(ErrorType.Conflict, Default().End(new DateOnly(2030, 1, 1), null).Error.Type);
    }

    private static DateOnly Iso(string date) => DateOnly.ParseExact(date, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
}
