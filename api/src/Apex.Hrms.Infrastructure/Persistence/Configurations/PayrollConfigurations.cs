using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Payroll;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Apex.Hrms.Infrastructure.Persistence.Configurations;

// The pay schema. CHECK constraints, defaults, triggers and the system versioning of the temporal tables stay in the SSDT
// project (SQL Server keeps pay.SalaryAssignmentHistory and pay.PayrollRunHistory itself, so the period columns and the
// history tables are not mapped). EF never creates or migrates any of it.

/// <summary>Maps pay.SalaryComponent.</summary>
internal sealed class SalaryComponentConfiguration : IEntityTypeConfiguration<SalaryComponent>
{
    public void Configure(EntityTypeBuilder<SalaryComponent> builder)
    {
        builder.ToTable("SalaryComponent", "pay");
        builder.HasKey(component => component.Id).HasName("PK_SalaryComponent");
        builder.Property(component => component.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(component => component.Code).HasMaxLength(20);
        builder.HasIndex(component => component.Code).IsUnique().HasDatabaseName("UQ_SalaryComponent_Code");
        builder.Property(component => component.Status).HasConversion<string>().HasMaxLength(30).IsUnicode(false);
        builder.Property(component => component.Name).HasMaxLength(60);
        builder.Property(component => component.Type).HasTextConversion(ComponentTypeText.Map);
        builder.Property(component => component.Calculation).HasTextConversion(CalculationMethodText.Map);
        builder.Property(component => component.Value).HasColumnType("decimal(18,2)");
        builder.Property(component => component.Description).HasMaxLength(250);
    }
}

/// <summary>Maps pay.SalaryStructure and its components (owned by the structure: the database removes them with it).</summary>
internal sealed class SalaryStructureConfiguration : IEntityTypeConfiguration<SalaryStructure>
{
    public void Configure(EntityTypeBuilder<SalaryStructure> builder)
    {
        builder.ToTable("SalaryStructure", "pay");
        builder.HasKey(structure => structure.Id).HasName("PK_SalaryStructure");
        builder.Property(structure => structure.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(structure => structure.Code).HasMaxLength(20);
        builder.HasIndex(structure => structure.Code).IsUnique().HasDatabaseName("UQ_SalaryStructure_Code");
        builder.Property(structure => structure.Status).HasConversion<string>().HasMaxLength(30).IsUnicode(false);
        builder.Property(structure => structure.Name).HasMaxLength(60);
        builder.Property(structure => structure.Description).HasMaxLength(250);

        builder.Ignore(structure => structure.ComponentIds);
        builder.HasMany(structure => structure.Components).WithOne()
            .HasForeignKey(link => link.SalaryStructureId)
            .HasConstraintName("FK_SalaryStructureComponent_SalaryStructure")
            .OnDelete(DeleteBehavior.Cascade);
        builder.Navigation(structure => structure.Components).UsePropertyAccessMode(PropertyAccessMode.Field).AutoInclude();
    }
}

internal sealed class SalaryStructureComponentConfiguration : IEntityTypeConfiguration<SalaryStructureComponent>
{
    public void Configure(EntityTypeBuilder<SalaryStructureComponent> builder)
    {
        builder.ToTable("SalaryStructureComponent", "pay");
        builder.HasKey(link => new { link.SalaryStructureId, link.SalaryComponentId }).HasName("PK_SalaryStructureComponent");
        builder.Property(link => link.SortOrder).HasColumnType("smallint");
        builder.HasIndex(link => new { link.SalaryStructureId, link.SortOrder }).IsUnique().HasDatabaseName("UQ_SalaryStructureComponent_SortOrder");
        builder.HasIndex(link => link.SalaryComponentId).HasDatabaseName("IX_SalaryStructureComponent_SalaryComponentId");

        builder.HasOne<SalaryComponent>().WithMany()
            .HasForeignKey(link => link.SalaryComponentId)
            .HasConstraintName("FK_SalaryStructureComponent_SalaryComponent")
            .OnDelete(DeleteBehavior.NoAction);
    }
}

/// <summary>Maps pay.SalaryAssignment (temporal).</summary>
internal sealed class SalaryAssignmentConfiguration : IEntityTypeConfiguration<SalaryAssignment>
{
    public void Configure(EntityTypeBuilder<SalaryAssignment> builder)
    {
        builder.ToTable("SalaryAssignment", "pay");
        builder.HasKey(assignment => assignment.Id).HasName("PK_SalaryAssignment");
        builder.Property(assignment => assignment.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(assignment => assignment.BasicSalary).HasColumnType("decimal(18,2)");
        builder.Property(assignment => assignment.EffectiveFrom).HasColumnType("date");
        builder.Property(assignment => assignment.Remarks).HasMaxLength(SalaryAssignment.RemarksMaxLength);

        builder.HasIndex(assignment => new { assignment.EmployeeId, assignment.EffectiveFrom })
            .IsUnique()
            .HasDatabaseName("UQ_SalaryAssignment_EmployeeId_EffectiveFrom");
        builder.HasIndex(assignment => assignment.SalaryStructureId).HasDatabaseName("IX_SalaryAssignment_SalaryStructureId");

        builder.HasOne<Employee>().WithMany()
            .HasForeignKey(assignment => assignment.EmployeeId)
            .HasConstraintName("FK_SalaryAssignment_Employee")
            .OnDelete(DeleteBehavior.NoAction);
        builder.HasOne<SalaryStructure>().WithMany()
            .HasForeignKey(assignment => assignment.SalaryStructureId)
            .HasConstraintName("FK_SalaryAssignment_SalaryStructure")
            .OnDelete(DeleteBehavior.NoAction);
    }
}

/// <summary>
/// Maps pay.PayItem (temporal: SQL Server keeps pay.PayItemHistory and the ValidFromUtc/ValidToUtc period columns itself, so neither
/// is mapped). pay.TR_PayItem_PaidRunIsFinal locks the items of a month whose run is approved or paid.
/// </summary>
internal sealed class PayItemConfiguration : IEntityTypeConfiguration<PayItem>
{
    public void Configure(EntityTypeBuilder<PayItem> builder)
    {
        builder.ToTable("PayItem", "pay", table => table.HasTrigger("TR_PayItem_PaidRunIsFinal"));
        builder.HasKey(item => item.Id).HasName("PK_PayItem");
        builder.Property(item => item.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(item => item.Year).HasColumnType("smallint").HasConversion<short>();
        builder.Property(item => item.Month).HasColumnType("tinyint").HasConversion<byte>();
        builder.Property(item => item.Amount).HasColumnType("decimal(18,2)");
        builder.Property(item => item.Note).HasMaxLength(PayItem.NoteMaxLength);
        builder.Property(item => item.Source).HasTextConversion(PayItemSourceText.Map);
        builder.Property(item => item.CountedDays).HasColumnType("decimal(4,1)");
        builder.Ignore(item => item.MonthStart);
        builder.Ignore(item => item.IsGenerated);

        builder.HasIndex(item => new { item.EmployeeId, item.Year, item.Month, item.SalaryComponentId })
            .IsUnique()
            .HasDatabaseName("UQ_PayItem_EmployeeId_Year_Month_SalaryComponentId");
        builder.HasIndex(item => new { item.Year, item.Month }).HasDatabaseName("IX_PayItem_Year_Month");
        builder.HasIndex(item => item.SalaryComponentId).HasDatabaseName("IX_PayItem_SalaryComponentId");

        builder.HasOne<Employee>().WithMany()
            .HasForeignKey(item => item.EmployeeId)
            .HasConstraintName("FK_PayItem_Employee")
            .OnDelete(DeleteBehavior.NoAction);
        builder.HasOne<SalaryComponent>().WithMany()
            .HasForeignKey(item => item.SalaryComponentId)
            .HasConstraintName("FK_PayItem_SalaryComponent")
            .OnDelete(DeleteBehavior.NoAction);
    }
}

/// <summary>
/// Maps pay.PayrollRun (temporal) and its warnings. Triggers lock an approved run: the run's status and the order of the
/// statements decide what the database accepts (see <see cref="Application.Abstractions.IPayrollRunOutput"/>).
/// </summary>
internal sealed class PayrollRunConfiguration : IEntityTypeConfiguration<PayrollRun>
{
    public void Configure(EntityTypeBuilder<PayrollRun> builder)
    {
        // The table has a trigger: EF must not use an OUTPUT clause when it saves (SQL Server refuses that on a table with triggers).
        builder.ToTable("PayrollRun", "pay", table => table.HasTrigger("TR_PayrollRun_PaidIsFinal"));
        builder.HasKey(run => run.Id).HasName("PK_PayrollRun");
        builder.Property(run => run.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(run => run.PeriodName).HasMaxLength(30);
        builder.Property(run => run.Year).HasColumnType("smallint").HasConversion<short>();
        builder.Property(run => run.Month).HasColumnType("tinyint").HasConversion<byte>();
        builder.Property(run => run.StartDate).HasColumnType("date");
        builder.Property(run => run.EndDate).HasColumnType("date");
        builder.Property(run => run.PayDate).HasColumnType("date");
        builder.Property(run => run.Status).HasTextConversion(PayrollRunStatusText.Map);
        builder.Property(run => run.TotalBasic).HasColumnType("decimal(18,2)");
        builder.Property(run => run.TotalAllowances).HasColumnType("decimal(18,2)");
        builder.Property(run => run.TotalGross).HasColumnType("decimal(18,2)");
        builder.Property(run => run.TotalDeductions).HasColumnType("decimal(18,2)");
        builder.Property(run => run.TotalNet).HasColumnType("decimal(18,2)");
        builder.Property(run => run.ProcessedOn).HasColumnType("date");
        builder.Property(run => run.ProcessedByName).HasMaxLength(PayrollRun.UserNameMaxLength);
        builder.Property(run => run.ApprovedByName).HasMaxLength(PayrollRun.UserNameMaxLength);
        builder.Property(run => run.ApprovedOn).HasColumnType("date");
        builder.Property(run => run.PaidOn).HasColumnType("date");

        builder.HasIndex(run => new { run.Year, run.Month }).IsUnique().HasDatabaseName("UQ_PayrollRun_Year_Month");

        builder.HasMany(run => run.Warnings).WithOne()
            .HasForeignKey(warning => warning.PayrollRunId)
            .HasConstraintName("FK_PayrollRunWarning_PayrollRun")
            .OnDelete(DeleteBehavior.Cascade);
        builder.Navigation(run => run.Warnings).UsePropertyAccessMode(PropertyAccessMode.Field).AutoInclude();
    }
}

internal sealed class PayrollRunWarningConfiguration : IEntityTypeConfiguration<PayrollRunWarning>
{
    public void Configure(EntityTypeBuilder<PayrollRunWarning> builder)
    {
        builder.ToTable("PayrollRunWarning", "pay", table => table.HasTrigger("TR_PayrollRunWarning_PaidRunIsFinal"));
        builder.HasKey(warning => warning.Id).HasName("PK_PayrollRunWarning");
        builder.Property(warning => warning.Id).UseIdentityColumn();
        builder.Property(warning => warning.Message).HasMaxLength(PayrollRunWarning.MessageMaxLength);
        builder.Property(warning => warning.CreatedAtUtc).HasColumnType("datetime2(3)");
        builder.HasIndex(warning => warning.PayrollRunId).HasDatabaseName("IX_PayrollRunWarning_PayrollRunId");
    }
}

/// <summary>
/// Maps pay.Payslip and its lines (owned by the payslip: the database removes them with it). The payslip holds only the
/// masked bank account; the table refuses anything but four bullets, a space and four digits. PaymentMethod is 'Bank' (both bank
/// columns set) or 'Cash' (both NULL); CK_Payslip_PaymentMethodBank enforces it.
/// </summary>
internal sealed class PayslipConfiguration : IEntityTypeConfiguration<Payslip>
{
    public void Configure(EntityTypeBuilder<Payslip> builder)
    {
        builder.ToTable("Payslip", "pay", table => table.HasTrigger("TR_Payslip_PaidRunIsFinal"));
        builder.HasKey(payslip => payslip.Id).HasName("PK_Payslip");
        builder.Property(payslip => payslip.Id).UseIdentityColumn();

        builder.Property(payslip => payslip.PeriodName).HasMaxLength(30);
        builder.Property(payslip => payslip.EmployeeCode).HasMaxLength(Employee.CodeMaxLength);
        builder.Property(payslip => payslip.EmployeeName).HasMaxLength(130);
        builder.Property(payslip => payslip.DepartmentName).HasMaxLength(100);
        builder.Property(payslip => payslip.PositionTitle).HasMaxLength(100);
        builder.Property(payslip => payslip.CompanyName).HasMaxLength(100);
        builder.Property(payslip => payslip.CompanyAddress).HasMaxLength(330);
        builder.Property(payslip => payslip.SalaryStructureName).HasMaxLength(60);
        builder.Property(payslip => payslip.BankName).HasMaxLength(60);
        builder.Property(payslip => payslip.AccountMasked).HasMaxLength(9);
        builder.Property(payslip => payslip.PaymentMethod).HasTextConversion(PaymentMethodText.Map, 10);
        builder.Property(payslip => payslip.BasicSalary).HasColumnType("decimal(18,2)");
        builder.Property(payslip => payslip.GrossSalary).HasColumnType("decimal(18,2)");
        builder.Property(payslip => payslip.TotalDeductions).HasColumnType("decimal(18,2)");
        builder.Property(payslip => payslip.NetSalary).HasColumnType("decimal(18,2)");
        builder.Property(payslip => payslip.PeriodDays).HasColumnType("tinyint").HasConversion<byte>();
        builder.Property(payslip => payslip.DaysEmployed).HasColumnType("tinyint").HasConversion<byte>();
        builder.Property(payslip => payslip.PaidDays).HasColumnType("tinyint").HasConversion<byte?>();
        builder.Property(payslip => payslip.PaidDaysOf).HasColumnType("tinyint").HasConversion<byte?>();
        builder.Property(payslip => payslip.WorkingDays).HasColumnType("tinyint").HasConversion<byte>();
        builder.Property(payslip => payslip.UnpaidLeaveDays).HasColumnType("decimal(4,1)");
        builder.Property(payslip => payslip.GeneratedOn).HasColumnType("date");
        builder.Property(payslip => payslip.CreatedAtUtc).HasColumnType("datetime2(3)");

        builder.HasIndex(payslip => new { payslip.PayrollRunId, payslip.EmployeeId }).IsUnique().HasDatabaseName("UQ_Payslip_PayrollRunId_EmployeeId");
        builder.HasIndex(payslip => payslip.EmployeeId).HasDatabaseName("IX_Payslip_EmployeeId");
        builder.HasIndex(payslip => payslip.DepartmentId).HasDatabaseName("IX_Payslip_DepartmentId");

        builder.HasOne<PayrollRun>().WithMany()
            .HasForeignKey(payslip => payslip.PayrollRunId)
            .HasConstraintName("FK_Payslip_PayrollRun")
            .OnDelete(DeleteBehavior.NoAction);
        builder.HasOne<Employee>().WithMany()
            .HasForeignKey(payslip => payslip.EmployeeId)
            .HasConstraintName("FK_Payslip_Employee")
            .OnDelete(DeleteBehavior.NoAction);

        // Removed with the payslip (ON DELETE CASCADE). Not loaded with it: only processing a run writes them.
        builder.HasMany(payslip => payslip.FineCharges).WithOne()
            .HasForeignKey(charge => charge.PayslipId)
            .HasConstraintName("FK_FineCharge_Payslip")
            .OnDelete(DeleteBehavior.Cascade);
        builder.Navigation(payslip => payslip.FineCharges).UsePropertyAccessMode(PropertyAccessMode.Field);

        builder.Ignore(payslip => payslip.Earnings);
        builder.Ignore(payslip => payslip.Deductions);
        builder.HasMany(payslip => payslip.Lines).WithOne()
            .HasForeignKey(line => line.PayslipId)
            .HasConstraintName("FK_PayslipLine_Payslip")
            .OnDelete(DeleteBehavior.Cascade);
        builder.Navigation(payslip => payslip.Lines).UsePropertyAccessMode(PropertyAccessMode.Field).AutoInclude();

        // Saved with the payslip, not loaded with it: the overtime details have their own reads.
        builder.HasMany(payslip => payslip.Overtime).WithOne()
            .HasForeignKey(row => row.PayslipId)
            .HasConstraintName("FK_PayslipOvertime_Payslip")
            .OnDelete(DeleteBehavior.Cascade);
        builder.Navigation(payslip => payslip.Overtime).UsePropertyAccessMode(PropertyAccessMode.Field);
    }
}

/// <summary>Maps pay.FinePolicy and its tiers (owned by the rule: the database removes them with it).</summary>
internal sealed class FinePolicyConfiguration : IEntityTypeConfiguration<FinePolicy>
{
    public void Configure(EntityTypeBuilder<FinePolicy> builder)
    {
        builder.ToTable("FinePolicy", "pay");
        builder.HasKey(policy => policy.Id).HasName("PK_FinePolicy");
        builder.Property(policy => policy.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(policy => policy.Mode).HasTextConversion(LateFineModeText.Map);
        builder.Property(policy => policy.EffectiveFrom).HasColumnType("date");
        builder.Property(policy => policy.FreeOccurrences).HasColumnType("tinyint").HasConversion<byte>();
        builder.Property(policy => policy.CapPercent).HasColumnType("decimal(5,2)");

        // The database constraint also allows only one NULL; a filtered index (EF's default for a nullable column) would not.
        builder.HasIndex(policy => policy.CompanyId).IsUnique().HasFilter(null).HasDatabaseName("UQ_FinePolicy_CompanyId");
        builder.HasOne<Domain.Organization.Company>().WithMany()
            .HasForeignKey(policy => policy.CompanyId)
            .HasConstraintName("FK_FinePolicy_Company")
            .OnDelete(DeleteBehavior.NoAction);

        builder.Ignore(policy => policy.OrderedTiers);
        builder.HasMany(policy => policy.Tiers).WithOne()
            .HasForeignKey(tier => tier.FinePolicyId)
            .HasConstraintName("FK_FinePolicyTier_FinePolicy")
            .OnDelete(DeleteBehavior.Cascade);
        builder.Navigation(policy => policy.Tiers).UsePropertyAccessMode(PropertyAccessMode.Field).AutoInclude();
    }
}

/// <summary>Maps pay.AttendanceBonusPolicy with its tiers and excluded job grades (owned by the rule: the database removes them with it).</summary>
internal sealed class AttendanceBonusPolicyConfiguration : IEntityTypeConfiguration<AttendanceBonusPolicy>
{
    public void Configure(EntityTypeBuilder<AttendanceBonusPolicy> builder)
    {
        builder.ToTable("AttendanceBonusPolicy", "pay");
        builder.HasKey(policy => policy.Id).HasName("PK_AttendanceBonusPolicy");
        builder.Property(policy => policy.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(policy => policy.EffectiveFrom).HasColumnType("date");

        // The database constraint also allows only one NULL; a filtered index (EF's default for a nullable column) would not.
        builder.HasIndex(policy => policy.CompanyId).IsUnique().HasFilter(null).HasDatabaseName("UQ_AttendanceBonusPolicy_CompanyId");
        builder.HasIndex(policy => policy.SalaryComponentId).HasDatabaseName("IX_AttendanceBonusPolicy_SalaryComponentId");
        builder.HasOne<Domain.Organization.Company>().WithMany()
            .HasForeignKey(policy => policy.CompanyId)
            .HasConstraintName("FK_AttendanceBonusPolicy_Company")
            .OnDelete(DeleteBehavior.NoAction);
        builder.HasOne<SalaryComponent>().WithMany()
            .HasForeignKey(policy => policy.SalaryComponentId)
            .HasConstraintName("FK_AttendanceBonusPolicy_SalaryComponent")
            .OnDelete(DeleteBehavior.NoAction);

        builder.Ignore(policy => policy.OrderedTiers);
        builder.Ignore(policy => policy.ExcludedJobGradeIds);
        builder.HasMany(policy => policy.Tiers).WithOne()
            .HasForeignKey(tier => tier.AttendanceBonusPolicyId)
            .HasConstraintName("FK_AttendanceBonusPolicyTier_AttendanceBonusPolicy")
            .OnDelete(DeleteBehavior.Cascade);
        builder.Navigation(policy => policy.Tiers).UsePropertyAccessMode(PropertyAccessMode.Field).AutoInclude();
        builder.HasMany(policy => policy.ExcludedGrades).WithOne()
            .HasForeignKey(grade => grade.AttendanceBonusPolicyId)
            .HasConstraintName("FK_AttendanceBonusPolicyExcludedGrade_AttendanceBonusPolicy")
            .OnDelete(DeleteBehavior.Cascade);
        builder.Navigation(policy => policy.ExcludedGrades).UsePropertyAccessMode(PropertyAccessMode.Field).AutoInclude();
    }
}

/// <summary>Maps pay.AbsenceDeductionPolicy: one rule per company and one for every company, a divisor method and its days.</summary>
internal sealed class AbsenceDeductionPolicyConfiguration : IEntityTypeConfiguration<AbsenceDeductionPolicy>
{
    public void Configure(EntityTypeBuilder<AbsenceDeductionPolicy> builder)
    {
        builder.ToTable("AbsenceDeductionPolicy", "pay");
        builder.HasKey(policy => policy.Id).HasName("PK_AbsenceDeductionPolicy");
        builder.Property(policy => policy.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(policy => policy.EffectiveFrom).HasColumnType("date");
        builder.Property(policy => policy.DivisorMethod).HasTextConversion(AbsenceDivisorMethodText.Map, maxLength: 20);
        builder.Property(policy => policy.DivisorDays).HasColumnType("tinyint").HasConversion<byte?>();

        // The database constraint also allows only one NULL; a filtered index (EF's default for a nullable column) would not.
        builder.HasIndex(policy => policy.CompanyId).IsUnique().HasFilter(null).HasDatabaseName("UQ_AbsenceDeductionPolicy_CompanyId");
        builder.HasOne<Domain.Organization.Company>().WithMany()
            .HasForeignKey(policy => policy.CompanyId)
            .HasConstraintName("FK_AbsenceDeductionPolicy_Company")
            .OnDelete(DeleteBehavior.NoAction);
    }
}

/// <summary>Maps pay.ProrationPolicy: one rule per company and one for every company, a method and the days of a fixed month.</summary>
internal sealed class ProrationPolicyConfiguration : IEntityTypeConfiguration<ProrationPolicy>
{
    public void Configure(EntityTypeBuilder<ProrationPolicy> builder)
    {
        builder.ToTable("ProrationPolicy", "pay");
        builder.HasKey(policy => policy.Id).HasName("PK_ProrationPolicy");
        builder.Property(policy => policy.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(policy => policy.EffectiveFrom).HasColumnType("date");
        builder.Property(policy => policy.Method).HasTextConversion(ProrationMethodText.Map, maxLength: 20);
        builder.Property(policy => policy.FixedDays).HasColumnType("tinyint").HasConversion<byte?>();
        builder.Ignore(policy => policy.Basis);

        // The database constraint also allows only one NULL; a filtered index (EF's default for a nullable column) would not.
        builder.HasIndex(policy => policy.CompanyId).IsUnique().HasFilter(null).HasDatabaseName("UQ_ProrationPolicy_CompanyId");
        builder.HasOne<Domain.Organization.Company>().WithMany()
            .HasForeignKey(policy => policy.CompanyId)
            .HasConstraintName("FK_ProrationPolicy_Company")
            .OnDelete(DeleteBehavior.NoAction);
    }
}

internal sealed class AttendanceBonusPolicyTierConfiguration : IEntityTypeConfiguration<AttendanceBonusPolicyTier>
{
    public void Configure(EntityTypeBuilder<AttendanceBonusPolicyTier> builder)
    {
        builder.ToTable("AttendanceBonusPolicyTier", "pay");
        builder.HasKey(tier => new { tier.AttendanceBonusPolicyId, tier.FromDays }).HasName("PK_AttendanceBonusPolicyTier");
        builder.Property(tier => tier.FromDays).HasColumnType("decimal(4,1)").ValueGeneratedNever();
        builder.Property(tier => tier.Amount).HasColumnType("decimal(18,2)");
        builder.Ignore(tier => tier.Details);
    }
}

internal sealed class AttendanceBonusPolicyExcludedGradeConfiguration : IEntityTypeConfiguration<AttendanceBonusPolicyExcludedGrade>
{
    public void Configure(EntityTypeBuilder<AttendanceBonusPolicyExcludedGrade> builder)
    {
        builder.ToTable("AttendanceBonusPolicyExcludedGrade", "pay");
        builder.HasKey(grade => new { grade.AttendanceBonusPolicyId, grade.JobGradeId }).HasName("PK_AttendanceBonusPolicyExcludedGrade");
        builder.HasIndex(grade => grade.JobGradeId).HasDatabaseName("IX_AttendanceBonusPolicyExcludedGrade_JobGradeId");
        builder.HasOne<Domain.Organization.JobGrade>().WithMany()
            .HasForeignKey(grade => grade.JobGradeId)
            .HasConstraintName("FK_AttendanceBonusPolicyExcludedGrade_JobGrade")
            .OnDelete(DeleteBehavior.NoAction);
    }
}

internal sealed class FinePolicyTierConfiguration : IEntityTypeConfiguration<FinePolicyTier>
{
    public void Configure(EntityTypeBuilder<FinePolicyTier> builder)
    {
        builder.ToTable("FinePolicyTier", "pay");
        builder.HasKey(tier => new { tier.FinePolicyId, tier.FromMinutes }).HasName("PK_FinePolicyTier");
        builder.Property(tier => tier.FromMinutes).HasColumnType("smallint").ValueGeneratedNever();
        builder.Property(tier => tier.Method).HasTextConversion(LateFineMethodText.Map);
        builder.Property(tier => tier.Value).HasColumnType("decimal(18,2)");
        builder.Ignore(tier => tier.Details);
    }
}

/// <summary>Maps pay.FineType.</summary>
internal sealed class FineTypeConfiguration : IEntityTypeConfiguration<FineType>
{
    public void Configure(EntityTypeBuilder<FineType> builder)
    {
        builder.ToTable("FineType", "pay");
        builder.HasKey(type => type.Id).HasName("PK_FineType");
        builder.Property(type => type.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(type => type.Code).HasMaxLength(FineType.CodeMaxLength);
        builder.HasIndex(type => type.Code).IsUnique().HasDatabaseName("UQ_FineType_Code");
        builder.Property(type => type.Status).HasConversion<string>().HasMaxLength(30).IsUnicode(false);
        builder.Property(type => type.Name).HasMaxLength(FineType.NameMaxLength);
        builder.Property(type => type.Kind).HasTextConversion(FineKindText.Map);
        builder.Property(type => type.DefaultAmount).HasColumnType("decimal(18,2)");
        builder.Property(type => type.ApprovalReference).HasMaxLength(FineType.ApprovalReferenceMaxLength);
        builder.Property(type => type.ApprovalDate).HasColumnType("date");
        builder.Property(type => type.Description).HasMaxLength(FineType.DescriptionMaxLength);
        builder.Ignore(type => type.LineCode);
    }
}

/// <summary>Maps pay.Fine. Its charges are always loaded with it: they decide whether it may change and what is left.</summary>
internal sealed class FineConfiguration : IEntityTypeConfiguration<Fine>
{
    public void Configure(EntityTypeBuilder<Fine> builder)
    {
        builder.ToTable("Fine", "pay");
        builder.HasKey(fine => fine.Id).HasName("PK_Fine");
        builder.Property(fine => fine.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(fine => fine.Date).HasColumnType("date");
        builder.Property(fine => fine.Amount).HasColumnType("decimal(18,2)");
        builder.Property(fine => fine.Reason).HasMaxLength(Fine.ReasonMaxLength);
        builder.Property(fine => fine.LateMinutes).HasColumnType("smallint").HasConversion<short?>();
        builder.Property(fine => fine.RuleText).HasMaxLength(Fine.RuleMaxLength);
        builder.Property(fine => fine.Status).HasTextConversion(FineStatusText.Map);
        builder.Property(fine => fine.DecidedByName).HasMaxLength(PayrollRun.UserNameMaxLength);
        builder.Property(fine => fine.DecidedOn).HasColumnType("date");
        builder.Property(fine => fine.DecisionReason).HasMaxLength(Fine.ReasonMaxLength);
        builder.Ignore(fine => fine.IsFromAttendance);
        builder.Ignore(fine => fine.Remaining);

        builder.HasIndex(fine => new { fine.EmployeeId, fine.Date })
            .IsUnique()
            .HasFilter("[LateMinutes] IS NOT NULL")
            .HasDatabaseName("UQ_Fine_EmployeeId_Date_Attendance");
        builder.HasIndex(fine => fine.EmployeeId).HasDatabaseName("IX_Fine_EmployeeId");
        builder.HasIndex(fine => fine.FineTypeId).HasDatabaseName("IX_Fine_FineTypeId");
        builder.HasIndex(fine => fine.Date).HasDatabaseName("IX_Fine_Date");
        builder.HasOne<Employee>().WithMany()
            .HasForeignKey(fine => fine.EmployeeId)
            .HasConstraintName("FK_Fine_Employee")
            .OnDelete(DeleteBehavior.NoAction);
        builder.HasOne<FineType>().WithMany()
            .HasForeignKey(fine => fine.FineTypeId)
            .HasConstraintName("FK_Fine_FineType")
            .OnDelete(DeleteBehavior.NoAction);
        builder.HasMany(fine => fine.Charges).WithOne()
            .HasForeignKey(charge => charge.FineId)
            .HasConstraintName("FK_FineCharge_Fine")
            .OnDelete(DeleteBehavior.NoAction);
        builder.Navigation(fine => fine.Charges).UsePropertyAccessMode(PropertyAccessMode.Field).AutoInclude();
    }
}

internal sealed class FineChargeConfiguration : IEntityTypeConfiguration<FineCharge>
{
    public void Configure(EntityTypeBuilder<FineCharge> builder)
    {
        builder.ToTable("FineCharge", "pay", table => table.HasTrigger("TR_FineCharge_PaidRunIsFinal"));
        builder.HasKey(charge => charge.Id).HasName("PK_FineCharge");
        builder.Property(charge => charge.Id).UseIdentityColumn();
        builder.Property(charge => charge.Amount).HasColumnType("decimal(18,2)");
        builder.Property(charge => charge.DroppedAmount).HasColumnType("decimal(18,2)");
        builder.HasIndex(charge => new { charge.PayslipId, charge.FineId }).IsUnique().HasDatabaseName("UQ_FineCharge_PayslipId_FineId");
        builder.HasIndex(charge => charge.FineId).HasDatabaseName("IX_FineCharge_FineId");
    }
}

/// <summary>Maps pay.PayslipView: the first time an employee opened a payslip. The database removes it with the payslip.</summary>
internal sealed class PayslipViewConfiguration : IEntityTypeConfiguration<PayslipView>
{
    public void Configure(EntityTypeBuilder<PayslipView> builder)
    {
        builder.ToTable("PayslipView", "pay");
        builder.HasKey(view => view.Id).HasName("PK_PayslipView");
        builder.Property(view => view.Id).UseIdentityColumn();
        builder.Property(view => view.FirstViewedAtUtc).HasColumnType("datetime2(3)");
        builder.HasIndex(view => view.PayslipId).IsUnique().HasDatabaseName("UQ_PayslipView_PayslipId");
        builder.HasOne<Payslip>().WithMany()
            .HasForeignKey(view => view.PayslipId)
            .HasConstraintName("FK_PayslipView_Payslip")
            .OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class PayslipLineConfiguration : IEntityTypeConfiguration<PayslipLine>
{
    public void Configure(EntityTypeBuilder<PayslipLine> builder)
    {
        builder.ToTable("PayslipLine", "pay", table => table.HasTrigger("TR_PayslipLine_PaidRunIsFinal"));
        builder.HasKey(line => line.Id).HasName("PK_PayslipLine");
        builder.Property(line => line.Id).UseIdentityColumn();

        builder.Property(line => line.LineType).HasTextConversion(PayLineTypeText.Map);
        builder.Property(line => line.SortOrder).HasColumnType("smallint");
        builder.Property(line => line.Code).HasMaxLength(20);
        builder.Property(line => line.Name).HasMaxLength(60);
        builder.Property(line => line.Amount).HasColumnType("decimal(18,2)");
        builder.Property(line => line.Basis).HasMaxLength(100);
        builder.HasIndex(line => new { line.PayslipId, line.LineType, line.SortOrder })
            .IsUnique()
            .HasDatabaseName("UQ_PayslipLine_PayslipId_LineType_SortOrder");
    }
}
