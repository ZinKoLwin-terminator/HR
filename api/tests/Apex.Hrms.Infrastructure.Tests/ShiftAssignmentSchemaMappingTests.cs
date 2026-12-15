using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Metadata;

namespace Apex.Hrms.Infrastructure.Tests;

/// <summary>
/// att.EmployeeShiftAssignment (the effective-dated shift timeline) against the SSDT table: keys, the filtered unique index that
/// allows one scheduled row per employee, the due index, the foreign keys and the column types; and the queries the timeline
/// code sends, translated to SQL text (never executed). No connection is opened.
/// </summary>
public sealed class ShiftAssignmentSchemaMappingTests : IDisposable
{
    private const string PendingFilter = "[AppliedOn] IS NULL";

    private readonly HrmsDbContext context = new(
        new DbContextOptionsBuilder<HrmsDbContext>()
            .UseSqlServer("Server=.;Database=HR;Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
            .Options);

    public void Dispose() => context.Dispose();

    private IEntityType Timeline => context.Model.FindEntityType(typeof(EmployeeShiftAssignment))!;

    private IIndex Index(string name)
    {
        var index = Timeline.GetIndexes().SingleOrDefault(candidate => candidate.GetDatabaseName() == name);
        Assert.NotNull(index);
        return index;
    }

    [Fact]
    public void The_table_has_its_key_and_the_unique_indexes_of_the_ssdt_project()
    {
        Assert.Equal("att", Timeline.GetSchema());
        Assert.Equal("EmployeeShiftAssignment", Timeline.GetTableName());
        Assert.Equal("PK_EmployeeShiftAssignment", Timeline.FindPrimaryKey()!.GetName());

        var perDate = Index("UQ_EmployeeShiftAssignment_EmployeeId_EffectiveFrom");
        Assert.True(perDate.IsUnique);
        Assert.Equal(["EmployeeId", "EffectiveFrom"], perDate.Properties.Select(property => property.Name));
        Assert.Null(perDate.GetFilter());

        var onePending = Index("UQ_EmployeeShiftAssignment_OnePending");
        Assert.True(onePending.IsUnique);
        Assert.Equal(["EmployeeId"], onePending.Properties.Select(property => property.Name));
        Assert.Equal(PendingFilter, onePending.GetFilter());
    }

    [Fact]
    public void The_due_index_is_filtered_to_scheduled_rows_and_covers_the_activator()
    {
        var due = Index("IX_EmployeeShiftAssignment_Due");

        Assert.False(due.IsUnique);
        Assert.Equal(["EffectiveFrom"], due.Properties.Select(property => property.Name));
        Assert.Equal(PendingFilter, due.GetFilter());
        // INCLUDE columns are design-time metadata: the read-optimized model does not keep them.
        var designDue = context.GetService<IDesignTimeModel>().Model.FindEntityType(typeof(EmployeeShiftAssignment))!
            .GetIndexes().Single(index => index.GetDatabaseName() == "IX_EmployeeShiftAssignment_Due");
        Assert.Equal(["EmployeeId", "ShiftId", "RotationPatternId"], designDue.GetIncludeProperties()!);

        var byShift = Index("IX_EmployeeShiftAssignment_ShiftId");
        Assert.False(byShift.IsUnique);
        Assert.Equal(["ShiftId"], byShift.Properties.Select(property => property.Name));

        var byPattern = Index("IX_EmployeeShiftAssignment_RotationPatternId");
        Assert.False(byPattern.IsUnique);
        Assert.Equal(["RotationPatternId"], byPattern.Properties.Select(property => property.Name));
    }

    [Fact]
    public void The_rows_go_with_the_employee_but_never_with_the_shift_or_the_rotation_pattern()
    {
        var keys = Timeline.GetForeignKeys().ToList();

        var employee = Assert.Single(keys, key => key.GetConstraintName() == "FK_EmployeeShiftAssignment_Employee");
        Assert.Equal(typeof(Employee), employee.PrincipalEntityType.ClrType);
        Assert.Equal(["EmployeeId"], employee.Properties.Select(property => property.Name));
        Assert.Equal(DeleteBehavior.Cascade, employee.DeleteBehavior);
        Assert.Equal(nameof(Employee.ShiftAssignments), employee.PrincipalToDependent!.Name);

        var shift = Assert.Single(keys, key => key.GetConstraintName() == "FK_EmployeeShiftAssignment_Shift");
        Assert.Equal(typeof(Shift), shift.PrincipalEntityType.ClrType);
        Assert.Equal(["ShiftId"], shift.Properties.Select(property => property.Name));
        Assert.Equal(DeleteBehavior.NoAction, shift.DeleteBehavior);
        Assert.False(shift.IsRequired);

        var pattern = Assert.Single(keys, key => key.GetConstraintName() == "FK_EmployeeShiftAssignment_RotationPattern");
        Assert.Equal(typeof(RotationPattern), pattern.PrincipalEntityType.ClrType);
        Assert.Equal(["RotationPatternId"], pattern.Properties.Select(property => property.Name));
        Assert.Equal(DeleteBehavior.NoAction, pattern.DeleteBehavior);
        Assert.False(pattern.IsRequired);

        Assert.Equal(3, keys.Count);
    }

    [Fact]
    public void Columns_have_the_ssdt_types_and_the_row_version_guards_concurrent_changes()
    {
        Assert.Equal("date", Timeline.FindProperty(nameof(EmployeeShiftAssignment.EffectiveFrom))!.GetColumnType());
        Assert.Equal("date", Timeline.FindProperty(nameof(EmployeeShiftAssignment.AppliedOn))!.GetColumnType());
        Assert.True(Timeline.FindProperty(nameof(EmployeeShiftAssignment.AppliedOn))!.IsNullable);
        Assert.True(Timeline.FindProperty(nameof(EmployeeShiftAssignment.ShiftId))!.IsNullable);
        Assert.False(Timeline.FindProperty(nameof(EmployeeShiftAssignment.EmployeeId))!.IsNullable);
        Assert.True(Timeline.FindProperty(nameof(EmployeeShiftAssignment.RotationPatternId))!.IsNullable);
        Assert.Equal("date", Timeline.FindProperty(nameof(EmployeeShiftAssignment.RotationAnchorDate))!.GetColumnType());
        Assert.True(Timeline.FindProperty(nameof(EmployeeShiftAssignment.RotationAnchorDate))!.IsNullable);

        var rowVersion = Timeline.FindProperty("RowVersion")!;
        Assert.True(rowVersion.IsConcurrencyToken);
        Assert.Equal(ValueGenerated.OnAddOrUpdate, rowVersion.ValueGenerated);
        Assert.Equal(ValueGenerated.OnAdd, Timeline.FindProperty("Id")!.ValueGenerated);
    }

    [Fact]
    public void The_period_columns_and_the_computed_flag_are_not_mapped()
    {
        var names = Timeline.GetProperties().Select(property => property.Name).ToList();

        Assert.DoesNotContain("ValidFromUtc", names);
        Assert.DoesNotContain("ValidToUtc", names);
        Assert.DoesNotContain(nameof(EmployeeShiftAssignment.IsPending), names);
        Assert.DoesNotContain(nameof(EmployeeShiftAssignment.Kind), names);
    }

    [Fact]
    public void The_timeline_is_not_loaded_with_the_employee()
    {
        var navigation = context.Model.FindEntityType(typeof(Employee))!.FindNavigation(nameof(Employee.ShiftAssignments))!;

        Assert.False(navigation.IsEagerLoaded);
        Assert.Equal(PropertyAccessMode.Field, navigation.GetPropertyAccessMode());
    }

    // ---- The queries of the timeline code translate to SQL (a query EF cannot translate would throw here). ----

    [Fact]
    public void The_open_rows_query_reads_the_scheduled_rows_and_the_rows_up_to_today_of_the_chosen_employees()
    {
        int[] ids = [12, 13];
        var today = new DateOnly(2026, 11, 9);

        var sql = context.Set<EmployeeShiftAssignment>()
            .Where(row => ids.Contains(row.EmployeeId) && (row.AppliedOn == null || row.EffectiveFrom <= today))
            .ToQueryString();

        Assert.Contains("[att].[EmployeeShiftAssignment]", sql, StringComparison.Ordinal);
        Assert.Contains("[AppliedOn] IS NULL", sql, StringComparison.Ordinal);
        Assert.Contains("[EffectiveFrom] <= ", sql, StringComparison.Ordinal);
        Assert.Contains("[RotationPatternId]", sql, StringComparison.Ordinal);
        Assert.Contains("[RotationAnchorDate]", sql, StringComparison.Ordinal);
    }

    [Fact]
    public void The_list_decorator_query_reads_only_the_timeline_columns_of_the_page()
    {
        int[] ids = [12, 13];

        var sql = context.Set<EmployeeShiftAssignment>()
            .Where(row => ids.Contains(row.EmployeeId))
            .Select(row => new { row.EmployeeId, row.ShiftId, row.EffectiveFrom, row.AppliedOn, row.RotationPatternId, row.RotationAnchorDate })
            .ToQueryString();

        Assert.Contains("[att].[EmployeeShiftAssignment]", sql, StringComparison.Ordinal);
        Assert.DoesNotContain("[hr].[Employee]", sql, StringComparison.Ordinal);
        Assert.DoesNotContain("CreatedByUserId", sql, StringComparison.Ordinal);
    }
}
