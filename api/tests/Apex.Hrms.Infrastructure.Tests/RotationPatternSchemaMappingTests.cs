using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;

namespace Apex.Hrms.Infrastructure.Tests;

/// <summary>
/// att.RotationPattern and att.RotationPatternStep against the SSDT tables: keys, unique constraints, column types, the step
/// trigger, the cascade from a pattern to its steps (and never from a shift), and the queries the rotation code sends, translated
/// to SQL text (never executed). No connection is opened.
/// </summary>
public sealed class RotationPatternSchemaMappingTests : IDisposable
{
    private readonly HrmsDbContext context = new(
        new DbContextOptionsBuilder<HrmsDbContext>()
            .UseSqlServer("Server=.;Database=HR;Integrated Security=True;Encrypt=True;TrustServerCertificate=True")
            .Options);

    public void Dispose() => context.Dispose();

    private IEntityType Pattern => context.Model.FindEntityType(typeof(RotationPattern))!;

    private IEntityType Step => context.Model.FindEntityType(typeof(RotationPatternStep))!;

    private static string ColumnType(IEntityType entity, string property) => entity.FindProperty(property)!.GetColumnType();

    [Fact]
    public void The_pattern_table_has_its_key_its_unique_code_and_its_column_types()
    {
        Assert.Equal(("att", "RotationPattern"), (Pattern.GetSchema(), Pattern.GetTableName()));
        Assert.Equal("PK_RotationPattern", Pattern.FindPrimaryKey()!.GetName());
        var code = Assert.Single(Pattern.GetIndexes(), index => index.GetDatabaseName() == "UQ_RotationPattern_Code");
        Assert.True(code.IsUnique);
        Assert.Equal(["Code"], code.Properties.Select(property => property.Name));

        Assert.Equal("nvarchar(20)", ColumnType(Pattern, nameof(RotationPattern.Code)));
        Assert.Equal("nvarchar(60)", ColumnType(Pattern, nameof(RotationPattern.Name)));
        Assert.Equal("varchar(7)", ColumnType(Pattern, nameof(RotationPattern.Color)));
        Assert.True(Pattern.FindProperty("RowVersion")!.IsConcurrencyToken);
    }

    [Fact]
    public void The_computed_members_of_a_pattern_and_a_step_are_not_mapped()
    {
        Assert.Null(Pattern.FindProperty(nameof(RotationPattern.OrderedSteps)));
        Assert.Null(Pattern.FindProperty(nameof(RotationPattern.CycleDays)));
        Assert.Null(Pattern.FindProperty(nameof(RotationPattern.FirstWorkingShiftId)));
        Assert.Null(Step.FindProperty(nameof(RotationPatternStep.IsOff)));
    }

    [Fact]
    public void The_step_table_has_smallint_positions_and_days_one_row_per_position_and_the_in_use_trigger()
    {
        Assert.Equal(("att", "RotationPatternStep"), (Step.GetSchema(), Step.GetTableName()));
        Assert.Equal("PK_RotationPatternStep", Step.FindPrimaryKey()!.GetName());
        Assert.Equal("smallint", ColumnType(Step, nameof(RotationPatternStep.Sequence)));
        Assert.Equal("smallint", ColumnType(Step, nameof(RotationPatternStep.Days)));
        Assert.True(Step.FindProperty(nameof(RotationPatternStep.ShiftId))!.IsNullable);

        var sequence = Assert.Single(Step.GetIndexes(), index => index.GetDatabaseName() == "UQ_RotationPatternStep_Sequence");
        Assert.True(sequence.IsUnique);
        Assert.Equal(["RotationPatternId", "Sequence"], sequence.Properties.Select(property => property.Name));
        var byShift = Assert.Single(Step.GetIndexes(), index => index.GetDatabaseName() == "IX_RotationPatternStep_ShiftId");
        Assert.False(byShift.IsUnique);

        Assert.Equal(["TR_RotationPatternStep_InUseIsFixed"], Step.GetDeclaredTriggers().Select(trigger => trigger.GetDatabaseName()));
    }

    [Fact]
    public void Steps_go_with_their_pattern_and_never_with_a_shift_and_are_always_loaded()
    {
        var keys = Step.GetForeignKeys().ToList();

        var pattern = Assert.Single(keys, key => key.GetConstraintName() == "FK_RotationPatternStep_RotationPattern");
        Assert.Equal(DeleteBehavior.Cascade, pattern.DeleteBehavior);
        Assert.Equal(typeof(RotationPattern), pattern.PrincipalEntityType.ClrType);
        var shift = Assert.Single(keys, key => key.GetConstraintName() == "FK_RotationPatternStep_Shift");
        Assert.Equal(DeleteBehavior.NoAction, shift.DeleteBehavior);
        Assert.Equal(typeof(Shift), shift.PrincipalEntityType.ClrType);

        Assert.True(Pattern.FindNavigation(nameof(RotationPattern.Steps))!.IsEagerLoaded);
    }

    [Fact]
    public void A_pattern_is_read_with_its_steps()
    {
        var sql = context.Set<RotationPattern>().Where(pattern => pattern.Id == 5).ToQueryString();

        Assert.Contains("[att].[RotationPattern]", sql, StringComparison.Ordinal);
        Assert.Contains("[att].[RotationPatternStep]", sql, StringComparison.Ordinal);
    }

    [Fact]
    public void The_shift_delete_guard_and_the_in_use_check_translate_to_sql()
    {
        var shiftId = 3;
        int[] ids = [5, 6];

        var guard = context.Set<RotationPattern>().IgnoreAutoIncludes()
            .Where(pattern => pattern.Steps.Any(step => step.ShiftId == shiftId)).ToQueryString();
        var inUse = context.Set<EmployeeShiftAssignment>()
            .Where(row => row.RotationPatternId != null && ids.Contains(row.RotationPatternId.Value))
            .Select(row => row.RotationPatternId!.Value)
            .Distinct()
            .ToQueryString();

        Assert.Contains("EXISTS", guard, StringComparison.Ordinal);
        Assert.Contains("[att].[RotationPatternStep]", guard, StringComparison.Ordinal);
        Assert.Contains("[att].[EmployeeShiftAssignment]", inUse, StringComparison.Ordinal);
        Assert.Contains("DISTINCT", inUse, StringComparison.Ordinal);
    }
}
