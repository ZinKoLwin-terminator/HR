using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Organization;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace Apex.Hrms.Infrastructure.Persistence.Configurations;

/// <summary>Maps att.Shift. CHECK constraints and defaults stay in the SSDT project.</summary>
internal sealed class ShiftConfiguration : IEntityTypeConfiguration<Shift>
{
    public void Configure(EntityTypeBuilder<Shift> builder)
    {
        builder.ToTable("Shift", "att");
        builder.HasKey(shift => shift.Id).HasName("PK_Shift");
        builder.Property(shift => shift.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(shift => shift.Code).HasMaxLength(20);
        builder.HasIndex(shift => shift.Code).IsUnique().HasDatabaseName("UQ_Shift_Code");
        builder.Property(shift => shift.Status).HasConversion<string>().HasMaxLength(30).IsUnicode(false);
        builder.Property(shift => shift.Name).HasMaxLength(60);
        builder.Property(shift => shift.StartTime).HasColumnType("time(0)");
        builder.Property(shift => shift.EndTime).HasColumnType("time(0)");
        builder.Property(shift => shift.SecondHalfStart).HasColumnType("time(0)");
        builder.Property(shift => shift.BreakMinutes).HasColumnType("smallint");
        builder.Property(shift => shift.GraceMinutes).HasColumnType("smallint");
        builder.Property(shift => shift.Color).HasMaxLength(7).IsUnicode(false);

        // Owned by the shift: the database removes them with it (ON DELETE CASCADE). Always loaded with the shift.
        builder.HasMany(shift => shift.WorkDays).WithOne()
            .HasForeignKey(day => day.ShiftId)
            .HasConstraintName("FK_ShiftWorkDay_Shift")
            .OnDelete(DeleteBehavior.Cascade);
        builder.Navigation(shift => shift.WorkDays).AutoInclude().UsePropertyAccessMode(PropertyAccessMode.Field);
    }
}

internal sealed class ShiftWorkDayConfiguration : IEntityTypeConfiguration<ShiftWorkDay>
{
    public void Configure(EntityTypeBuilder<ShiftWorkDay> builder)
    {
        builder.ToTable("ShiftWorkDay", "att");
        builder.HasKey(day => new { day.ShiftId, day.DayOfWeek }).HasName("PK_ShiftWorkDay");
        builder.Property(day => day.ShiftId).ValueGeneratedNever();
        builder.Property(day => day.DayOfWeek).HasColumnType("tinyint").ValueGeneratedNever();
    }
}

/// <summary>
/// Maps att.RotationPattern. The table is system-versioned (att.RotationPatternHistory, kept by SQL Server), so the history table
/// and the period columns are not mapped. CHECK constraints and defaults stay in the SSDT project.
/// </summary>
internal sealed class RotationPatternConfiguration : IEntityTypeConfiguration<RotationPattern>
{
    public void Configure(EntityTypeBuilder<RotationPattern> builder)
    {
        builder.ToTable("RotationPattern", "att");
        builder.HasKey(pattern => pattern.Id).HasName("PK_RotationPattern");
        builder.Property(pattern => pattern.Id).UseIdentityColumn();
        builder.ConfigureAudit();
        builder.Ignore(pattern => pattern.OrderedSteps);
        builder.Ignore(pattern => pattern.CycleDays);
        builder.Ignore(pattern => pattern.FirstWorkingShiftId);

        builder.Property(pattern => pattern.Code).HasMaxLength(20);
        builder.HasIndex(pattern => pattern.Code).IsUnique().HasDatabaseName("UQ_RotationPattern_Code");
        builder.Property(pattern => pattern.Status).HasConversion<string>().HasMaxLength(30).IsUnicode(false);
        builder.Property(pattern => pattern.Name).HasMaxLength(60);
        builder.Property(pattern => pattern.Color).HasMaxLength(7).IsUnicode(false);

        // Owned by the pattern: the database removes them with it (ON DELETE CASCADE). Always loaded with the pattern.
        builder.HasMany(pattern => pattern.Steps).WithOne()
            .HasForeignKey(step => step.RotationPatternId)
            .HasConstraintName("FK_RotationPatternStep_RotationPattern")
            .OnDelete(DeleteBehavior.Cascade);
        builder.Navigation(pattern => pattern.Steps).AutoInclude().UsePropertyAccessMode(PropertyAccessMode.Field);
    }
}

/// <summary>
/// Maps att.RotationPatternStep (system-versioned like its pattern; the history is not mapped). Its trigger
/// TR_RotationPatternStep_InUseIsFixed refuses (THROW 51201) any change to the steps of a pattern a timeline row names; EF is told
/// about it so it does not use OUTPUT without INTO on the table.
/// </summary>
internal sealed class RotationPatternStepConfiguration : IEntityTypeConfiguration<RotationPatternStep>
{
    public void Configure(EntityTypeBuilder<RotationPatternStep> builder)
    {
        builder.ToTable("RotationPatternStep", "att", table => table.HasTrigger("TR_RotationPatternStep_InUseIsFixed"));
        builder.HasKey(step => step.Id).HasName("PK_RotationPatternStep");
        builder.Property(step => step.Id).UseIdentityColumn();
        builder.Ignore(step => step.IsOff);

        builder.Property(step => step.Sequence).HasColumnType("smallint");
        builder.Property(step => step.Days).HasColumnType("smallint");
        builder.HasIndex(step => new { step.RotationPatternId, step.Sequence }).IsUnique().HasDatabaseName("UQ_RotationPatternStep_Sequence");
        builder.HasIndex(step => step.ShiftId).HasDatabaseName("IX_RotationPatternStep_ShiftId");

        // No cascade: a shift a step uses cannot be deleted (the API reports it as in use).
        builder.HasOne<Shift>().WithMany()
            .HasForeignKey(step => step.ShiftId)
            .HasConstraintName("FK_RotationPatternStep_Shift")
            .OnDelete(DeleteBehavior.NoAction);
    }
}

/// <summary>
/// Maps att.EmployeeShiftAssignment, the shift timeline of the employee aggregate (the relationship to the employee is
/// configured with it). The table is system-versioned: SQL Server keeps att.EmployeeShiftAssignmentHistory itself, so the
/// history table and the period columns are not mapped. A row is a fixed shift, a rotation (pattern and cycle start) or a removal;
/// CK_EmployeeShiftAssignment_Rotation in the SSDT project keeps the three apart.
/// </summary>
internal sealed class EmployeeShiftAssignmentConfiguration : IEntityTypeConfiguration<EmployeeShiftAssignment>
{
    public const string PendingFilter = "[AppliedOn] IS NULL";

    public void Configure(EntityTypeBuilder<EmployeeShiftAssignment> builder)
    {
        builder.ToTable("EmployeeShiftAssignment", "att");
        builder.HasKey(assignment => assignment.Id).HasName("PK_EmployeeShiftAssignment");
        builder.Property(assignment => assignment.Id).UseIdentityColumn();
        builder.ConfigureAudit();
        builder.Ignore(assignment => assignment.IsPending);
        builder.Ignore(assignment => assignment.Kind);

        builder.Property(assignment => assignment.EffectiveFrom).HasColumnType("date");
        builder.Property(assignment => assignment.AppliedOn).HasColumnType("date");
        builder.Property(assignment => assignment.RotationAnchorDate).HasColumnType("date");

        builder.HasIndex(assignment => new { assignment.EmployeeId, assignment.EffectiveFrom })
            .IsUnique()
            .HasDatabaseName("UQ_EmployeeShiftAssignment_EmployeeId_EffectiveFrom");
        builder.HasIndex(assignment => assignment.EmployeeId)
            .IsUnique()
            .HasFilter(PendingFilter)
            .HasDatabaseName("UQ_EmployeeShiftAssignment_OnePending");
        builder.HasIndex(assignment => assignment.EffectiveFrom)
            .IncludeProperties(assignment => new { assignment.EmployeeId, assignment.ShiftId, assignment.RotationPatternId })
            .HasFilter(PendingFilter)
            .HasDatabaseName("IX_EmployeeShiftAssignment_Due");
        builder.HasIndex(assignment => assignment.ShiftId).HasDatabaseName("IX_EmployeeShiftAssignment_ShiftId");
        builder.HasIndex(assignment => assignment.RotationPatternId).HasDatabaseName("IX_EmployeeShiftAssignment_RotationPatternId");

        builder.HasOne<Shift>().WithMany()
            .HasForeignKey(assignment => assignment.ShiftId)
            .HasConstraintName("FK_EmployeeShiftAssignment_Shift")
            .OnDelete(DeleteBehavior.NoAction);
        builder.HasOne<RotationPattern>().WithMany()
            .HasForeignKey(assignment => assignment.RotationPatternId)
            .HasConstraintName("FK_EmployeeShiftAssignment_RotationPattern")
            .OnDelete(DeleteBehavior.NoAction);
    }
}

/// <summary>
/// Maps att.AttendanceRecord. Its key is a bigint in the table; the entity id is an int like every other, so the key is
/// converted (the table would need billions of rows to outgrow it).
/// </summary>
internal sealed class AttendanceRecordConfiguration : IEntityTypeConfiguration<AttendanceRecord>
{
    public void Configure(EntityTypeBuilder<AttendanceRecord> builder)
    {
        builder.ToTable("AttendanceRecord", "att");
        builder.HasKey(record => record.Id).HasName("PK_AttendanceRecord");
        builder.Property(record => record.Id).HasConversion<long>().HasColumnType("bigint").UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Ignore(record => record.CanCheckIn);
        builder.Property(record => record.Date).HasColumnType("date");
        builder.Property(record => record.CheckIn).HasColumnType("time(0)");
        builder.Property(record => record.CheckOut).HasColumnType("time(0)");
        builder.Property(record => record.WorkedMinutes).HasColumnType("smallint");
        builder.Property(record => record.LateMinutes).HasColumnType("smallint");
        builder.Property(record => record.EarlyLeaveMinutes).HasColumnType("smallint");
        builder.Property(record => record.OvertimeMinutes).HasColumnType("smallint");
        builder.Property(record => record.Status).HasTextConversion(AttendanceStatusText.Map);
        builder.Property(record => record.CheckInSource).HasTextConversion(AttendanceSourceText.Map);
        builder.Property(record => record.CheckOutSource).HasTextConversion(AttendanceSourceText.Map);
        builder.Property(record => record.Remarks).HasMaxLength(AttendanceRecord.RemarksMaxLength);

        builder.HasIndex(record => new { record.EmployeeId, record.Date }).IsUnique().HasDatabaseName("UQ_AttendanceRecord_EmployeeId_Date");
        builder.HasIndex(record => record.Date).HasDatabaseName("IX_AttendanceRecord_Date");
        builder.HasIndex(record => record.ShiftId).HasDatabaseName("IX_AttendanceRecord_ShiftId");

        builder.HasOne<Employee>().WithMany()
            .HasForeignKey(record => record.EmployeeId)
            .HasConstraintName("FK_AttendanceRecord_Employee")
            .OnDelete(DeleteBehavior.NoAction);
        builder.HasOne<Shift>().WithMany()
            .HasForeignKey(record => record.ShiftId)
            .HasConstraintName("FK_AttendanceRecord_Shift")
            .OnDelete(DeleteBehavior.NoAction);
    }
}

/// <summary>
/// Maps att.AttendanceAdjustment. The table links to the employee (FK_AttendanceAdjustment_Employee), not to a record: a request
/// may be for a day without an attendance record, and approving it opens one. The record of a request, when there is one, is
/// found by employee and date. The filtered unique index of pending requests is left to the database: the handler explains a
/// clash first and the save translates the rest into a conflict.
/// </summary>
internal sealed class AttendanceAdjustmentConfiguration : IEntityTypeConfiguration<AttendanceAdjustment>
{
    public void Configure(EntityTypeBuilder<AttendanceAdjustment> builder)
    {
        builder.ToTable("AttendanceAdjustment", "att");
        builder.HasKey(adjustment => adjustment.Id).HasName("PK_AttendanceAdjustment");
        builder.Property(adjustment => adjustment.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(adjustment => adjustment.Date).HasColumnType("date");
        builder.Property(adjustment => adjustment.CurrentCheckIn).HasColumnType("time(0)");
        builder.Property(adjustment => adjustment.CurrentCheckOut).HasColumnType("time(0)");
        builder.Property(adjustment => adjustment.RequestedCheckIn).HasColumnType("time(0)");
        builder.Property(adjustment => adjustment.RequestedCheckOut).HasColumnType("time(0)");
        // A nullable enum: EF skips the converter for null, so the converter itself is the plain enum one.
        builder.Property(adjustment => adjustment.RequestedStatus)
            .HasConversion(new ValueConverter<AttendanceStatus, string>(
                status => AttendanceStatusText.ToText(status),
                text => AttendanceStatusText.Parse(text)))
            .HasMaxLength(30)
            .IsUnicode(false);
        builder.Property(adjustment => adjustment.Reason).HasMaxLength(AttendanceAdjustment.ReasonMaxLength);
        builder.Property(adjustment => adjustment.Status).HasTextConversion(ApprovalStatusText.Map);
        builder.Property(adjustment => adjustment.RequestedOn).HasColumnType("date");
        builder.Property(adjustment => adjustment.DecidedByName).HasMaxLength(130);
        builder.Property(adjustment => adjustment.DecidedOn).HasColumnType("date");
        builder.Property(adjustment => adjustment.Remarks).HasMaxLength(ApprovalRequest.RemarksMaxLength);

        builder.HasIndex(adjustment => new { adjustment.EmployeeId, adjustment.Date })
            .HasDatabaseName("IX_AttendanceAdjustment_EmployeeId_Date");
        builder.HasIndex(adjustment => adjustment.Status).HasDatabaseName("IX_AttendanceAdjustment_Status");
        builder.HasIndex(adjustment => new { adjustment.EmployeeId, adjustment.Date })
            .IsUnique()
            .HasFilter("[Status] = 'Pending'")
            .HasDatabaseName("UQ_AttendanceAdjustment_EmployeeId_Date_Pending");

        builder.HasOne<Employee>().WithMany()
            .HasForeignKey(adjustment => adjustment.EmployeeId)
            .HasConstraintName("FK_AttendanceAdjustment_Employee")
            .OnDelete(DeleteBehavior.NoAction);
    }
}

/// <summary>Maps att.PunchLocation, the log of location checks. It goes with its employee.</summary>
internal sealed class PunchLocationConfiguration : IEntityTypeConfiguration<PunchLocation>
{
    public void Configure(EntityTypeBuilder<PunchLocation> builder)
    {
        builder.ToTable("PunchLocation", "att");
        builder.HasKey(location => location.Id).HasName("PK_PunchLocation");
        builder.Property(location => location.Id).UseIdentityColumn();
        builder.Property(location => location.Kind).HasTextConversion(PunchKindText.Map);
        builder.Property(location => location.Channel).HasTextConversion(PunchChannelText.Map);
        builder.Property(location => location.AttemptedAtUtc).HasColumnType("datetime2(3)");
        builder.Property(location => location.Latitude).HasPrecision(9, 6);
        builder.Property(location => location.Longitude).HasPrecision(9, 6);
        builder.Property(location => location.Verdict).HasTextConversion(PunchLocationVerdictText.Map);

        builder.HasIndex(location => location.AttemptedAtUtc).HasDatabaseName("IX_PunchLocation_AttemptedAtUtc");
        builder.HasIndex(location => location.EmployeeId).HasDatabaseName("IX_PunchLocation_EmployeeId");
        builder.HasIndex(location => location.BranchId).HasDatabaseName("IX_PunchLocation_BranchId");

        builder.HasOne<Employee>().WithMany()
            .HasForeignKey(location => location.EmployeeId)
            .HasConstraintName("FK_PunchLocation_Employee")
            .OnDelete(DeleteBehavior.Cascade);
        builder.HasOne<Branch>().WithMany()
            .HasForeignKey(location => location.BranchId)
            .HasConstraintName("FK_PunchLocation_Branch")
            .OnDelete(DeleteBehavior.SetNull);
    }
}

/// <summary>Maps att.OvertimeRecord.</summary>
internal sealed class OvertimeRecordConfiguration : IEntityTypeConfiguration<OvertimeRecord>
{
    public void Configure(EntityTypeBuilder<OvertimeRecord> builder)
    {
        builder.ToTable("OvertimeRecord", "att");
        builder.HasKey(overtime => overtime.Id).HasName("PK_OvertimeRecord");
        builder.Property(overtime => overtime.Id).UseIdentityColumn();
        builder.ConfigureAudit();

        builder.Property(overtime => overtime.Date).HasColumnType("date");
        builder.Property(overtime => overtime.StartTime).HasColumnType("time(0)");
        builder.Property(overtime => overtime.EndTime).HasColumnType("time(0)");
        builder.Property(overtime => overtime.Minutes).HasColumnType("smallint");
        builder.Property(overtime => overtime.Reason).HasMaxLength(OvertimeRecord.ReasonMaxLength);
        builder.Property(overtime => overtime.Status).HasTextConversion(ApprovalStatusText.Map);
        builder.Property(overtime => overtime.RequestedOn).HasColumnType("date");
        builder.Property(overtime => overtime.DecidedByName).HasMaxLength(130);
        builder.Property(overtime => overtime.DecidedOn).HasColumnType("date");
        builder.Property(overtime => overtime.Remarks).HasMaxLength(ApprovalRequest.RemarksMaxLength);

        builder.HasIndex(overtime => new { overtime.EmployeeId, overtime.Date }).IsUnique().HasDatabaseName("UQ_OvertimeRecord_EmployeeId_Date");
        builder.HasIndex(overtime => new { overtime.Status, overtime.Date }).HasDatabaseName("IX_OvertimeRecord_Status_Date");

        builder.HasOne<Employee>().WithMany()
            .HasForeignKey(overtime => overtime.EmployeeId)
            .HasConstraintName("FK_OvertimeRecord_Employee")
            .OnDelete(DeleteBehavior.NoAction);
    }
}
