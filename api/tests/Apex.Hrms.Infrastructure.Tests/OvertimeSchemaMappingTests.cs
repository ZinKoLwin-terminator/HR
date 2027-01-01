using System.Reflection;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Payroll.Overtime;
using Apex.Hrms.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;

namespace Apex.Hrms.Infrastructure.Tests;

/// <summary>
/// Checks the overtime part of the EF model against the pay tables of the SSDT project, and what EF would write when the rates of a
/// policy change. No connection is opened.
/// </summary>
public sealed class OvertimeSchemaMappingTests : IDisposable
{
    private readonly HrmsDbContext context = new(
        new DbContextOptionsBuilder<HrmsDbContext>()
            .UseSqlServer("Server=.;Database=HR;Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
            .Options);

    public void Dispose() => context.Dispose();

    private IEntityType Entity<T>() => context.Model.FindEntityType(typeof(T))!;

    private static string? ColumnType(IEntityType type, string property) => type.FindProperty(property)!.GetColumnType();

    [Theory]
    [InlineData(typeof(OvertimePolicy), "OvertimePolicy")]
    [InlineData(typeof(OvertimePolicyRate), "OvertimePolicyRate")]
    [InlineData(typeof(OvertimePolicyComponent), "OvertimePolicyComponent")]
    [InlineData(typeof(PayslipOvertime), "PayslipOvertime")]
    public void Tables_map_to_the_pay_schema(Type entity, string table)
    {
        var type = context.Model.FindEntityType(entity)!;

        Assert.Equal("pay", type.GetSchema());
        Assert.Equal(table, type.GetTableName());
    }

    [Fact]
    public void The_policy_has_exactly_the_columns_of_the_table()
    {
        var policy = Entity<OvertimePolicy>();
        Assert.Equal(
            [
                "BaseType", "CompanyId", "CreatedAtUtc", "CreatedByUserId", "DailyCapMinutes", "DivisorMethod", "DivisorValue", "EffectiveFrom", "EffectiveTo",
                "EmploymentType", "HoursMethod", "HoursPerDay", "Id", "IsEligible", "JobGradeId", "LateApproval", "MaxBasicSalary", "MaxMinutes", "MinMinutes",
                "MinutesSource", "ModifiedAtUtc", "ModifiedByUserId", "MonthlyCapMinutes", "Name", "NightEnd", "NightRateType", "NightRateValue", "NightStart",
                "PromptAfterCheckOut", "PromptMinMinutes", "PunchThresholdMinutes", "RoundingMinutes", "RoundingMode", "RowVersion", "ShowMissingRequest", "SplitAtMidnight", "ThresholdMinutes", "ThresholdMode", "WeeklyCapMinutes",
            ],
            policy.GetProperties().Select(property => property.GetColumnName()).Order(StringComparer.Ordinal));
        Assert.Equal("nvarchar(100)", ColumnType(policy, "Name"));
        Assert.Equal("decimal(18,2)", ColumnType(policy, "MaxBasicSalary"));
        Assert.Equal("decimal(9,4)", ColumnType(policy, "DivisorValue"));
        Assert.Equal("decimal(5,2)", ColumnType(policy, "HoursPerDay"));
        Assert.Equal("decimal(18,4)", ColumnType(policy, "NightRateValue"));
        Assert.Equal("time(0)", ColumnType(policy, "NightStart"));
        Assert.Equal("time(0)", ColumnType(policy, "NightEnd"));
        Assert.Equal("date", ColumnType(policy, "EffectiveFrom"));
        Assert.Equal("date", ColumnType(policy, "EffectiveTo"));
        Assert.Equal("int", ColumnType(policy, "WeeklyCapMinutes"));
        foreach (var text in new[] { "EmploymentType", "BaseType", "DivisorMethod", "HoursMethod", "MinutesSource", "ThresholdMode", "RoundingMode", "NightRateType", "LateApproval" })
        {
            Assert.Equal("varchar(30)", ColumnType(policy, text));
        }

        foreach (var small in new[] { "MinMinutes", "MaxMinutes", "ThresholdMinutes", "RoundingMinutes", "PunchThresholdMinutes", "PromptMinMinutes" })
        {
            Assert.Equal("smallint", ColumnType(policy, small));
        }

        foreach (var optional in new[] { "CompanyId", "JobGradeId", "EmploymentType", "EffectiveTo", "MaxBasicSalary", "DivisorMethod", "DivisorValue", "NightStart", "NightEnd", "NightRateType", "NightRateValue", "DailyCapMinutes" })
        {
            Assert.True(policy.FindProperty(optional)!.IsNullable, optional);
        }

        Assert.True(policy.FindProperty("RowVersion")!.IsConcurrencyToken);
        Assert.Equal("datetime2(3)", ColumnType(policy, "ModifiedAtUtc"));
    }

    [Fact]
    public void The_rates_and_the_payslip_rows_use_the_ssdt_types()
    {
        var rate = Entity<OvertimePolicyRate>();
        Assert.Equal("varchar(30)", ColumnType(rate, "DayType"));
        Assert.Equal("varchar(30)", ColumnType(rate, "RateType"));
        Assert.Equal("smallint", ColumnType(rate, "FromMinutes"));
        Assert.Equal("smallint", ColumnType(rate, "ToMinutes"));
        Assert.Equal("decimal(18,4)", ColumnType(rate, "Value"));

        var row = Entity<PayslipOvertime>();
        Assert.Equal(
            [
                "Amount", "ApprovedMinutes", "Date", "DayType", "EntryRow", "HourlyRate", "Id", "Kind", "Minutes", "Note", "OvertimePolicyId", "OvertimeRecordId",
                "PayslipId", "RateType", "RateValue", "SortOrder",
            ],
            row.GetProperties().Select(property => property.GetColumnName()).Order(StringComparer.Ordinal));
        Assert.Equal("smallint", ColumnType(row, "SortOrder"));
        Assert.Equal("smallint", ColumnType(row, "EntryRow"));
        Assert.Equal("smallint", ColumnType(row, "ApprovedMinutes"));
        Assert.Equal("int", ColumnType(row, "Minutes"));
        Assert.Equal("date", ColumnType(row, "Date"));
        Assert.Equal("varchar(30)", ColumnType(row, "Kind"));
        Assert.Equal("varchar(30)", ColumnType(row, "DayType"));
        Assert.Equal("varchar(30)", ColumnType(row, "RateType"));
        Assert.Equal("decimal(18,4)", ColumnType(row, "RateValue"));
        Assert.Equal("decimal(18,4)", ColumnType(row, "HourlyRate"));
        Assert.Equal("decimal(18,4)", ColumnType(row, "Amount"));
        Assert.Equal("nvarchar(200)", ColumnType(row, "Note"));
        Assert.Null(row.FindProperty("RowVersion"));
    }

    [Fact]
    public void Unique_keys_and_foreign_keys_carry_the_names_the_error_translation_reads()
    {
        var group = Entity<OvertimePolicy>().GetIndexes().Single(index => index.GetDatabaseName() == "UQ_OvertimePolicy_Group_EffectiveFrom");
        Assert.True(group.IsUnique);
        Assert.Null(group.GetFilter());
        Assert.Equal(["CompanyId", "JobGradeId", "EmploymentType", "EffectiveFrom"], group.Properties.Select(property => property.Name));
        Assert.Contains(Entity<OvertimePolicyRate>().GetIndexes(), index => index.GetDatabaseName() == "UQ_OvertimePolicyRate_Tier" && index.IsUnique);
        var entry = Entity<PayslipOvertime>().GetIndexes().Single(index => index.GetDatabaseName() == "UQ_PayslipOvertime_OvertimeRecordId_EntryRow");
        Assert.True(entry.IsUnique);
        Assert.Equal(["OvertimeRecordId", "EntryRow"], entry.Properties.Select(property => property.Name));
        Assert.Contains(Entity<PayslipOvertime>().GetIndexes(), index => index.GetDatabaseName() == "UQ_PayslipOvertime_PayslipId_SortOrder" && index.IsUnique);
        Assert.Contains(Entity<PayslipOvertime>().GetIndexes(), index => index.GetDatabaseName() == "IX_PayslipOvertime_OvertimePolicyId_Date" && !index.IsUnique);

        Assert.Equal(
            ["FK_OvertimePolicy_Company", "FK_OvertimePolicy_JobGrade"],
            Entity<OvertimePolicy>().GetForeignKeys().Select(key => key.GetConstraintName()).Order(StringComparer.Ordinal));
        Assert.Equal(
            ["FK_OvertimePolicyComponent_OvertimePolicy", "FK_OvertimePolicyComponent_SalaryComponent"],
            Entity<OvertimePolicyComponent>().GetForeignKeys().Select(key => key.GetConstraintName()).Order(StringComparer.Ordinal));
        Assert.Equal(
            ["FK_PayslipOvertime_OvertimePolicy", "FK_PayslipOvertime_OvertimeRecord", "FK_PayslipOvertime_Payslip"],
            Entity<PayslipOvertime>().GetForeignKeys().Select(key => key.GetConstraintName()).Order(StringComparer.Ordinal));
        Assert.Equal(
            [DeleteBehavior.NoAction, DeleteBehavior.NoAction, DeleteBehavior.Cascade],
            Entity<PayslipOvertime>().GetForeignKeys().OrderBy(key => key.GetConstraintName(), StringComparer.Ordinal).Select(key => key.DeleteBehavior));
    }

    [Fact]
    public void The_history_tables_and_hidden_period_columns_of_the_temporal_tables_are_not_mapped()
    {
        foreach (var type in new[] { Entity<OvertimePolicy>(), Entity<OvertimePolicyRate>(), Entity<OvertimePolicyComponent>() })
        {
            Assert.False(type.IsTemporal(), type.Name);
            Assert.Null(type.FindProperty("ValidFromUtc"));
            Assert.Null(type.FindProperty("ValidToUtc"));
            Assert.Empty(type.GetDeclaredTriggers()); // a system-versioned table accepts an OUTPUT clause
        }

        Assert.DoesNotContain(context.Model.GetEntityTypes(), type => type.GetTableName() is { } table && type.GetSchema() == "pay" && table.EndsWith("History", StringComparison.Ordinal));
        Assert.Equal(
            ["DayType", "FromMinutes", "Id", "OvertimePolicyId", "RateType", "ToMinutes", "Value"],
            Entity<OvertimePolicyRate>().GetProperties().Select(property => property.GetColumnName()).Order(StringComparer.Ordinal));
        Assert.Equal(
            ["OvertimePolicyId", "SalaryComponentId"],
            Entity<OvertimePolicyComponent>().GetProperties().Select(property => property.GetColumnName()).Order(StringComparer.Ordinal));
    }

    [Fact]
    public void The_payslip_rows_declare_their_trigger_and_are_not_loaded_with_the_payslip()
    {
        Assert.Equal(["TR_PayslipOvertime_PaidRunIsFinal"], Entity<PayslipOvertime>().GetDeclaredTriggers().Select(trigger => trigger.GetDatabaseName()));
        Assert.False(Entity<Payslip>().FindNavigation(nameof(Payslip.Overtime))!.IsEagerLoaded);
        Assert.True(Entity<OvertimePolicy>().FindNavigation(nameof(OvertimePolicy.Rates))!.IsEagerLoaded);
        Assert.True(Entity<OvertimePolicy>().FindNavigation(nameof(OvertimePolicy.Components))!.IsEagerLoaded);
    }

    [Fact]
    public void Texts_round_trip_through_the_converters()
    {
        Check<OvertimePolicyRate, OvertimeDayType>("DayType", "Normal", "RestDay", "PublicHoliday", "CompanyHoliday");
        Check<OvertimePolicyRate, OvertimeRateType>("RateType", "Multiplier", "FixedPerHour", "FixedPerDay");
        Check<PayslipOvertime, OvertimeRowKind>("Kind", "Overtime", "NightPremium", "None");
        Check<OvertimePolicy, OvertimeDivisorMethod>("DivisorMethod", "ActualWorkingDays", "FixedDays", "FixedMonthlyHours", "AnnualWeekly");
        Check<OvertimePolicy, OvertimeRoundingMode>("RoundingMode", "None", "Down", "Nearest", "Up");

        void Check<TEntity, TEnum>(string property, params string[] texts)
            where TEnum : struct, Enum
        {
            var converter = Entity<TEntity>().FindProperty(property)!.GetValueConverter()!;
            Assert.Equal(texts, Enum.GetValues<TEnum>().Select(value => (string)converter.ConvertToProvider(value)!));
        }
    }

    // ---- What EF would write when only the rates change ----

    [Fact]
    public void A_change_of_the_rates_deletes_the_removed_tier_keeps_the_others_and_moves_the_row_version()
    {
        var policy = OvertimePolicy.Create(Details(Rates(1.5m))).Value;
        Set(policy, "Id", 7);
        Set(policy, "RowVersion", new byte[8]);
        var id = 0;
        foreach (var rate in policy.Rates)
        {
            Set(rate, "Id", ++id);
            Set(rate, "OvertimePolicyId", 7);
        }

        context.Attach(policy);
        new EfRepository<OvertimePolicy>(context).MarkModified(policy);
        Assert.True(policy.Update(
            Details([
                .. Rates(1.5m).Where(rate => rate.DayType != OvertimeDayType.Normal),
                new(OvertimeDayType.Normal, 0, 120, OvertimeRateType.Multiplier, 1.5m),
                new(OvertimeDayType.Normal, 120, null, OvertimeRateType.Multiplier, 2m),
            ]),
            null).IsSuccess);
        context.ChangeTracker.DetectChanges();

        Assert.Equal(EntityState.Modified, context.Entry(policy).State);
        Assert.Equal(
            [(0, EntityState.Modified), (120, EntityState.Added)],
            policy.RatesOf(OvertimeDayType.Normal).Select(rate => (rate.FromMinutes, context.Entry(rate).State)));
        Assert.All(policy.RatesOf(OvertimeDayType.RestDay), rate => Assert.Equal(EntityState.Unchanged, context.Entry(rate).State));

        Assert.True(policy.Update(Details(Rates(1.5m)), null).IsSuccess);
        context.ChangeTracker.DetectChanges();
        Assert.DoesNotContain(context.ChangeTracker.Entries<OvertimePolicyRate>(), entry => entry.Entity.FromMinutes == 120 && entry.State == EntityState.Added);
    }

    private static List<OvertimeRateDetails> Rates(decimal value) =>
        [.. Enum.GetValues<OvertimeDayType>().Select(dayType => new OvertimeRateDetails(dayType, 0, null, OvertimeRateType.Multiplier, value))];

    private static OvertimePolicyDetails Details(IReadOnlyList<OvertimeRateDetails> rates) => new(
        new OvertimeGroup(1, null, null),
        new DateOnly(2026, 1, 1),
        null,
        new OvertimePolicyTerms(
            "Test", true, null, OvertimeBaseType.Basic, [], OvertimeDivisorMethod.ActualWorkingDays, null, OvertimeHoursMethod.Fixed, 8m, OvertimeMinutesSource.Approved,
            15, 720, 0, OvertimeThresholdMode.CountAll, OvertimeRoundingMode.None, 1, null, null, null, false, null, null, null, null, OvertimeLateApproval.Exclude, 30, true, true, 15, rates));

    private static void Set(object entity, string property, object value)
    {
        for (var type = entity.GetType(); type is not null; type = type.BaseType)
        {
            if (type.GetProperty(property, BindingFlags.Instance | BindingFlags.Public | BindingFlags.DeclaredOnly) is { } found)
            {
                found.SetValue(entity, value);
                return;
            }
        }
    }
}
