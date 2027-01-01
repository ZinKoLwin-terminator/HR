using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Organization;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Payroll.Overtime;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Apex.Hrms.Infrastructure.Persistence.Configurations;

/// <summary>
/// Maps pay.OvertimePolicy with its rates and components, which the database removes with it. All three tables are temporal: SQL
/// Server keeps their history itself and their period columns are hidden, so neither is mapped. CHECK constraints and defaults stay
/// in the SSDT project.
/// </summary>
internal sealed class OvertimePolicyConfiguration : IEntityTypeConfiguration<OvertimePolicy>
{
    public void Configure(EntityTypeBuilder<OvertimePolicy> builder)
    {
        builder.ToTable("OvertimePolicy", "pay");
        builder.HasKey(policy => policy.Id).HasName("PK_OvertimePolicy");
        builder.Property(policy => policy.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(policy => policy.Name).HasMaxLength(OvertimePolicy.NameMaxLength);
        builder.Property(policy => policy.EmploymentType).HasTextConversion(EmploymentTypeText.Map);
        builder.Property(policy => policy.EffectiveFrom).HasColumnType("date");
        builder.Property(policy => policy.EffectiveTo).HasColumnType("date");
        builder.Property(policy => policy.MaxBasicSalary).HasColumnType("decimal(18,2)");
        builder.Property(policy => policy.BaseType).HasTextConversion(OvertimeBaseTypeText.Map);
        builder.Property(policy => policy.DivisorMethod).HasTextConversion(OvertimeDivisorMethodText.Map);
        builder.Property(policy => policy.DivisorValue).HasColumnType("decimal(9,4)");
        builder.Property(policy => policy.HoursMethod).HasTextConversion(OvertimeHoursMethodText.Map);
        builder.Property(policy => policy.HoursPerDay).HasColumnType("decimal(5,2)");
        builder.Property(policy => policy.MinutesSource).HasTextConversion(OvertimeMinutesSourceText.Map);
        builder.Property(policy => policy.MinMinutes).HasColumnType("smallint");
        builder.Property(policy => policy.MaxMinutes).HasColumnType("smallint");
        builder.Property(policy => policy.ThresholdMinutes).HasColumnType("smallint");
        builder.Property(policy => policy.ThresholdMode).HasTextConversion(OvertimeThresholdModeText.Map);
        builder.Property(policy => policy.RoundingMode).HasTextConversion(OvertimeRoundingModeText.Map);
        builder.Property(policy => policy.RoundingMinutes).HasColumnType("smallint");
        builder.Property(policy => policy.NightStart).HasColumnType("time(0)");
        builder.Property(policy => policy.NightEnd).HasColumnType("time(0)");
        builder.Property(policy => policy.NightRateType).HasTextConversion(OvertimeRateTypeText.Map);
        builder.Property(policy => policy.NightRateValue).HasColumnType("decimal(18,4)");
        builder.Property(policy => policy.LateApproval).HasTextConversion(OvertimeLateApprovalText.Map);
        builder.Property(policy => policy.PunchThresholdMinutes).HasColumnType("smallint");
        builder.Property(policy => policy.PromptMinMinutes).HasColumnType("smallint");

        builder.Ignore(policy => policy.ComponentIds);
        builder.Ignore(policy => policy.Group);
        builder.Ignore(policy => policy.IsDefault);

        // A unique constraint, not a filtered index: the table treats NULLs of the group as equal.
        builder.HasIndex(policy => new { policy.CompanyId, policy.JobGradeId, policy.EmploymentType, policy.EffectiveFrom })
            .IsUnique()
            .HasFilter(null)
            .HasDatabaseName("UQ_OvertimePolicy_Group_EffectiveFrom");
        builder.HasIndex(policy => policy.JobGradeId).HasDatabaseName("IX_OvertimePolicy_JobGradeId");

        builder.HasOne<Company>().WithMany()
            .HasForeignKey(policy => policy.CompanyId)
            .HasConstraintName("FK_OvertimePolicy_Company")
            .OnDelete(DeleteBehavior.NoAction);
        builder.HasOne<JobGrade>().WithMany()
            .HasForeignKey(policy => policy.JobGradeId)
            .HasConstraintName("FK_OvertimePolicy_JobGrade")
            .OnDelete(DeleteBehavior.NoAction);
        builder.HasMany(policy => policy.Rates).WithOne()
            .HasForeignKey(rate => rate.OvertimePolicyId)
            .HasConstraintName("FK_OvertimePolicyRate_OvertimePolicy")
            .OnDelete(DeleteBehavior.Cascade);
        builder.Navigation(policy => policy.Rates).UsePropertyAccessMode(PropertyAccessMode.Field).AutoInclude();
        builder.HasMany(policy => policy.Components).WithOne()
            .HasForeignKey(link => link.OvertimePolicyId)
            .HasConstraintName("FK_OvertimePolicyComponent_OvertimePolicy")
            .OnDelete(DeleteBehavior.Cascade);
        builder.Navigation(policy => policy.Components).UsePropertyAccessMode(PropertyAccessMode.Field).AutoInclude();
    }
}

/// <summary>Maps pay.OvertimePolicyRate (temporal: earlier rates stay in pay.OvertimePolicyRateHistory, which is not mapped).</summary>
internal sealed class OvertimePolicyRateConfiguration : IEntityTypeConfiguration<OvertimePolicyRate>
{
    public void Configure(EntityTypeBuilder<OvertimePolicyRate> builder)
    {
        builder.ToTable("OvertimePolicyRate", "pay");
        builder.HasKey(rate => rate.Id).HasName("PK_OvertimePolicyRate");
        builder.Property(rate => rate.Id).UseIdentityColumn();
        builder.Property(rate => rate.DayType).HasTextConversion(OvertimeDayTypeText.Map);
        builder.Property(rate => rate.FromMinutes).HasColumnType("smallint");
        builder.Property(rate => rate.ToMinutes).HasColumnType("smallint");
        builder.Property(rate => rate.RateType).HasTextConversion(OvertimeRateTypeText.Map);
        builder.Property(rate => rate.Value).HasColumnType("decimal(18,4)");
        builder.Ignore(rate => rate.Details);

        // Modelled so that EF deletes removed tiers before it inserts new ones.
        builder.HasIndex(rate => new { rate.OvertimePolicyId, rate.DayType, rate.FromMinutes })
            .IsUnique()
            .HasDatabaseName("UQ_OvertimePolicyRate_Tier");
    }
}

/// <summary>Maps pay.OvertimePolicyComponent (temporal: earlier choices stay in pay.OvertimePolicyComponentHistory, which is not mapped).</summary>
internal sealed class OvertimePolicyComponentConfiguration : IEntityTypeConfiguration<OvertimePolicyComponent>
{
    public void Configure(EntityTypeBuilder<OvertimePolicyComponent> builder)
    {
        builder.ToTable("OvertimePolicyComponent", "pay");
        builder.HasKey(link => new { link.OvertimePolicyId, link.SalaryComponentId }).HasName("PK_OvertimePolicyComponent");
        builder.HasIndex(link => link.SalaryComponentId).HasDatabaseName("IX_OvertimePolicyComponent_SalaryComponentId");

        builder.HasOne<SalaryComponent>().WithMany()
            .HasForeignKey(link => link.SalaryComponentId)
            .HasConstraintName("FK_OvertimePolicyComponent_SalaryComponent")
            .OnDelete(DeleteBehavior.NoAction);
    }
}

/// <summary>
/// Maps pay.PayslipOvertime, owned by the payslip (the database removes it with the payslip). It is saved with the payslip and has
/// its own reads, so it is not loaded with it. The unique key on the entry keeps an entry on one payslip.
/// </summary>
internal sealed class PayslipOvertimeConfiguration : IEntityTypeConfiguration<PayslipOvertime>
{
    public void Configure(EntityTypeBuilder<PayslipOvertime> builder)
    {
        builder.ToTable("PayslipOvertime", "pay", table => table.HasTrigger("TR_PayslipOvertime_PaidRunIsFinal"));
        builder.HasKey(row => row.Id).HasName("PK_PayslipOvertime");
        builder.Property(row => row.Id).UseIdentityColumn();
        builder.Property(row => row.SortOrder).HasColumnType("smallint");
        builder.Property(row => row.EntryRow).HasColumnType("smallint");
        builder.Property(row => row.Date).HasColumnType("date");
        builder.Property(row => row.Kind).HasTextConversion(OvertimeRowKindText.Map);
        builder.Property(row => row.DayType).HasTextConversion(OvertimeDayTypeText.Map);
        builder.Property(row => row.ApprovedMinutes).HasColumnType("smallint");
        builder.Property(row => row.RateType).HasTextConversion(OvertimeRateTypeText.Map);
        builder.Property(row => row.RateValue).HasColumnType("decimal(18,4)");
        builder.Property(row => row.HourlyRate).HasColumnType("decimal(18,4)");
        builder.Property(row => row.Amount).HasColumnType("decimal(18,4)");
        builder.Property(row => row.Note).HasMaxLength(PayslipOvertime.NoteMaxLength);

        builder.HasIndex(row => new { row.PayslipId, row.SortOrder }).IsUnique().HasDatabaseName("UQ_PayslipOvertime_PayslipId_SortOrder");
        builder.HasIndex(row => new { row.OvertimeRecordId, row.EntryRow })
            .IsUnique()
            .IncludeProperties(row => new { row.PayslipId, row.Date, row.Minutes, row.Kind })
            .HasDatabaseName("UQ_PayslipOvertime_OvertimeRecordId_EntryRow");
        builder.HasIndex(row => new { row.OvertimePolicyId, row.Date })
            .IncludeProperties(row => row.PayslipId)
            .HasDatabaseName("IX_PayslipOvertime_OvertimePolicyId_Date");

        builder.HasOne<OvertimeRecord>().WithMany()
            .HasForeignKey(row => row.OvertimeRecordId)
            .HasConstraintName("FK_PayslipOvertime_OvertimeRecord")
            .OnDelete(DeleteBehavior.NoAction);
        builder.HasOne<OvertimePolicy>().WithMany()
            .HasForeignKey(row => row.OvertimePolicyId)
            .HasConstraintName("FK_PayslipOvertime_OvertimePolicy")
            .OnDelete(DeleteBehavior.NoAction);
    }
}
