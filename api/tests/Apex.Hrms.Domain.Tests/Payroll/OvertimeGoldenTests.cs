using System.Globalization;
using System.Reflection;
using System.Text.Json;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Payroll.Overtime;

namespace Apex.Hrms.Domain.Tests.Payroll;

/// <summary>
/// Every golden case of docs/test-data/overtime-golden.json: the figures of an independent exact-arithmetic reference that the demo
/// mock runs too. The file is linked, never copied.
/// </summary>
public sealed class OvertimeGoldenTests
{
    private static readonly JsonElement Golden = JsonElement.Parse(
        File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "TestData", "overtime-golden.json")));

    public static TheoryData<string> CaseNames()
    {
        var names = new TheoryData<string>();
        foreach (var item in Golden.GetProperty("cases").EnumerateArray())
        {
            names.Add(Text(item, "name")!);
        }

        return names;
    }

    public static TheoryData<int> ResolveCases()
    {
        var indexes = new TheoryData<int>();
        for (var index = 0; index < Golden.GetProperty("resolve").GetProperty("cases").GetArrayLength(); index++)
        {
            indexes.Add(index);
        }

        return indexes;
    }

    [Theory]
    [MemberData(nameof(CaseNames))]
    public void The_calculator_agrees_with_the_reference(string name)
    {
        var golden = Golden.GetProperty("cases").EnumerateArray().Single(item => Text(item, "name") == name);
        var policies = golden.GetProperty("policies").EnumerateObject().ToDictionary(item => item.Name, item => Policy(item.Value));
        var components = golden.GetProperty("components").EnumerateArray().Select(Component).ToList();
        var months = golden.GetProperty("months").EnumerateObject().ToDictionary(
            item => Date(item.Name + "-01"),
            item => new OvertimeMonth(Number(item.Value, "basicSalary")!.Value, (int)Number(item.Value, "workingDays")!, components));
        var days = golden.GetProperty("days").EnumerateObject().ToDictionary(
            item => Date(item.Name),
            item => new OvertimeDay(OvertimeDayTypeText.Parse(Text(item.Value, "dayType")), Number(item.Value, "shiftHours")));

        var result = OvertimeCalculator.Calculate(new OvertimeInput(
            [.. golden.GetProperty("entries").EnumerateArray().Select(item => new OvertimeEntry(
                item.GetProperty("id").GetInt32(),
                Date(Text(item, "date")!),
                Time(Text(item, "startTime"))!.Value,
                Time(Text(item, "endTime"))!.Value,
                policies[Text(item, "policy")!]))],
            date => months[new DateOnly(date.Year, date.Month, 1)],
            date => days[date],
            [.. golden.GetProperty("punches").EnumerateArray().Select(item => new OvertimePunches(
                Date(Text(item, "date")!), Time(Text(item, "checkIn")), Time(Text(item, "checkOut"))))],
            [.. golden.GetProperty("priorPaid").EnumerateArray().Select(item => new OvertimePaid(Date(Text(item, "date")!), (int)Number(item, "minutes")!))]));

        var expected = golden.GetProperty("expected");
        Assert.Equal((int)Number(expected, "payableMinutes")!, result.PayableMinutes);
        Assert.Equal(
            expected.GetProperty("lines").EnumerateArray().Select(item => new PayLineResult(
                Text(item, "code")!, Text(item, "name")!, Number(item, "amount")!.Value, Text(item, "basis")!)),
            result.Lines);
        Assert.Equal(
            expected.GetProperty("details").EnumerateArray().Select(item => (
                item.GetProperty("recordId").GetInt32(),
                Date(Text(item, "date")!),
                Text(item, "kind"),
                Text(item, "dayType"),
                (int)Number(item, "minutes")!,
                Text(item, "rateType"),
                Number(item, "rateValue"),
                Number(item, "hourlyRate"),
                Number(item, "amount")!.Value,
                (int)Number(item, "approvedMinutes")!,
                Text(item, "note"))),
            result.Details.Select(detail => (
                detail.RecordId,
                detail.Date,
                (string?)OvertimeRowKindText.ToText(detail.Kind),
                (string?)OvertimeDayTypeText.ToText(detail.DayType),
                detail.Minutes,
                detail.RateType is { } type ? OvertimeRateTypeText.ToText(type) : null,
                detail.RateValue,
                detail.HourlyRate,
                detail.Amount,
                detail.ApprovedMinutes,
                detail.Note)));

        // The rows of an entry are numbered from 1: the unique key on it keeps an entry on one payslip.
        Assert.All(result.Details.GroupBy(detail => detail.RecordId), entry =>
            Assert.Equal(Enumerable.Range(1, entry.Count()), entry.Select(detail => (int)detail.EntryRow)));
        Assert.Equal(result.PayableMinutes, result.Outcomes.Sum(outcome => outcome.PaidMinutes));
        Assert.All(result.Details, detail => Assert.True(detail.Note is null || detail.Note.Length <= PayslipOvertime.NoteMaxLength));
    }

    [Theory]
    [MemberData(nameof(ResolveCases))]
    public void The_resolver_agrees_with_the_reference(int index)
    {
        var resolve = Golden.GetProperty("resolve");
        var policies = resolve.GetProperty("policies").EnumerateArray()
            .Select(item => WithId(
                OvertimePolicy.Create(new OvertimePolicyDetails(
                    new OvertimeGroup(Integer(item, "companyId"), Integer(item, "jobGradeId"), EmploymentTypeOf(item)),
                    Date(Text(item, "effectiveFrom")!),
                    Text(item, "effectiveTo") is { } to ? Date(to) : null,
                    OvertimePolicyTests.Terms())).Value,
                item.GetProperty("id").GetInt32()))
            .ToList();
        var golden = resolve.GetProperty("cases")[index];

        var found = OvertimePolicyResolver.Resolve(
            policies,
            golden.GetProperty("companyId").GetInt32(),
            golden.GetProperty("jobGradeId").GetInt32(),
            EmploymentTypeOf(golden)!.Value,
            Date(Text(golden, "date")!));

        Assert.Equal(golden.GetProperty("expected").GetInt32(), found?.Id);
    }

    // ---- What the goldens do not show ----

    [Fact]
    public void An_amount_per_day_is_paid_once_when_midnight_splits_a_tier_of_the_same_kind_of_day()
    {
        var policy = OvertimePolicy.Create(OvertimePolicyTests.Details(OvertimePolicyTests.Terms() with
        {
            SplitAtMidnight = true,
            DivisorMethod = null,
            Rates = OvertimePolicyTests.SameRates(OvertimeRateType.FixedPerDay, 5000m),
        })).Value;

        var result = OvertimeCalculator.Calculate(new OvertimeInput(
            [new OvertimeEntry(1, new DateOnly(2026, 11, 3), new TimeOnly(22, 0), new TimeOnly(2, 0), policy)],
            _ => new OvertimeMonth(900_000m, 20, []),
            _ => new OvertimeDay(OvertimeDayType.Normal, 8m),
            [],
            []));

        Assert.Equal([new PayLineResult("OT", "Overtime pay", 5000m, "1 day(s) × 5000")], result.Lines);
        Assert.Equal([(120, 5000m), (120, 0m)], result.Details.Select(detail => (detail.Minutes, detail.Amount)));
        Assert.Equal(240, result.PayableMinutes);
    }

    [Fact]
    public void An_interval_that_starts_after_midnight_because_of_the_threshold_belongs_to_the_next_day()
    {
        var policy = OvertimePolicy.Create(OvertimePolicyTests.Details(OvertimePolicyTests.Terms() with
        {
            SplitAtMidnight = true,
            ThresholdMinutes = 60,
            ThresholdMode = OvertimeThresholdMode.ExcessOnly,
        })).Value;

        var result = OvertimeCalculator.Calculate(new OvertimeInput(
            [new OvertimeEntry(1, new DateOnly(2026, 11, 6), new TimeOnly(23, 30), new TimeOnly(2, 0), policy)],
            _ => new OvertimeMonth(900_000m, 20, []),
            date => new OvertimeDay(date.Day == 7 ? OvertimeDayType.RestDay : OvertimeDayType.Normal, 8m),
            [],
            []));

        Assert.Equal([(OvertimeDayType.RestDay, 90)], result.Details.Select(detail => (detail.DayType, detail.Minutes)));
    }

    [Fact]
    public void Equal_hourly_rates_of_different_months_are_one_line()
    {
        // 800,000 / 160 and 880,000 / 176 are both exactly 5,000.
        var result = OvertimeCalculator.Calculate(new OvertimeInput(
            [
                new OvertimeEntry(1, new DateOnly(2026, 10, 6), new TimeOnly(18, 0), new TimeOnly(19, 0), OvertimePolicyTests.Default()),
                new OvertimeEntry(2, new DateOnly(2026, 11, 6), new TimeOnly(18, 0), new TimeOnly(19, 0), OvertimePolicyTests.Default()),
            ],
            month => month.Month == 10 ? new OvertimeMonth(800_000m, 20, []) : new OvertimeMonth(880_000m, 22, []),
            _ => new OvertimeDay(OvertimeDayType.Normal, 8m),
            [],
            []));

        Assert.Equal([new PayLineResult("OT", "Overtime pay", 15_000m, "2 h × 5000 × 1.5")], result.Lines);
    }

    // ---- Reading the file ----

    private static OvertimePolicy Policy(JsonElement item)
    {
        var created = OvertimePolicy.Create(OvertimePolicyTests.Details(new OvertimePolicyTerms(
            "Golden",
            item.GetProperty("isEligible").GetBoolean(),
            Number(item, "maxBasicSalary"),
            OvertimeBaseTypeText.Parse(Text(item, "baseType")),
            [.. item.GetProperty("componentIds").EnumerateArray().Select(id => id.GetInt32())],
            Text(item, "divisorMethod") is { } divisor ? OvertimeDivisorMethodText.Parse(divisor) : null,
            Number(item, "divisorValue"),
            OvertimeHoursMethodText.Parse(Text(item, "hoursMethod")),
            Number(item, "hoursPerDay")!.Value,
            OvertimeMinutesSourceText.Parse(Text(item, "minutesSource")),
            Integer(item, "minMinutes")!.Value,
            Integer(item, "maxMinutes")!.Value,
            Integer(item, "thresholdMinutes")!.Value,
            OvertimeThresholdModeText.Parse(Text(item, "thresholdMode")),
            OvertimeRoundingModeText.Parse(Text(item, "roundingMode")),
            Integer(item, "roundingMinutes")!.Value,
            Integer(item, "dailyCapMinutes"),
            Integer(item, "weeklyCapMinutes"),
            Integer(item, "monthlyCapMinutes"),
            item.GetProperty("splitAtMidnight").GetBoolean(),
            Time(Text(item, "nightStart")),
            Time(Text(item, "nightEnd")),
            Text(item, "nightRateType") is { } night ? OvertimeRateTypeText.Parse(night) : null,
            Number(item, "nightRateValue"),
            OvertimeLateApproval.Exclude,
            30,
            true,
            true,
            15,
            [.. item.GetProperty("rates").EnumerateArray().Select(rate => new OvertimeRateDetails(
                OvertimeDayTypeText.Parse(Text(rate, "dayType")),
                Integer(rate, "fromMinutes")!.Value,
                Integer(rate, "toMinutes"),
                OvertimeRateTypeText.Parse(Text(rate, "rateType")),
                Number(rate, "value")!.Value))])));
        Assert.True(created.IsSuccess, created.IsFailure ? created.Error.Message : null);
        return created.Value;
    }

    private static SalaryComponent Component(JsonElement item) => WithId(
        SalaryComponent.Create(
            new SalaryComponentDetails(
                $"C{item.GetProperty("id").GetInt32()}",
                "Golden component",
                ComponentTypeText.Parse(Text(item, "type")),
                CalculationMethodText.Parse(Text(item, "calculation")),
                Number(item, "value")!.Value,
                null),
            Enum.Parse<RecordStatus>(Text(item, "status")!)).Value,
        item.GetProperty("id").GetInt32());

    private static T WithId<T>(T entity, int id)
        where T : Entity
    {
        typeof(Entity).GetProperty(nameof(Entity.Id), BindingFlags.Instance | BindingFlags.Public)!.SetValue(entity, id);
        return entity;
    }

    private static string? Text(JsonElement item, string name) => item.GetProperty(name).GetString();

    private static decimal? Number(JsonElement item, string name) =>
        item.GetProperty(name) is { ValueKind: JsonValueKind.Number } number ? number.GetDecimal() : null;

    private static int? Integer(JsonElement item, string name) =>
        item.GetProperty(name) is { ValueKind: JsonValueKind.Number } number ? number.GetInt32() : null;

    private static DateOnly Date(string iso) => DateOnly.ParseExact(iso, "yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static TimeOnly? Time(string? text) => text is null ? null : TimeOnly.ParseExact(text, "HH:mm", CultureInfo.InvariantCulture);

    private static EmploymentType? EmploymentTypeOf(JsonElement item) =>
        Text(item, "employmentType") is { } text ? EmploymentTypeText.Parse(text) : null;
}
