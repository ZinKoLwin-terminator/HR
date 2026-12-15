using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Domain.Tests.Attendance;

/// <summary>
/// The shifts and patterns of the golden cases of the rotation contract (the Angular resolver is pinned by the same cases):
/// A = 08:00-17:00 Mon-Fri, B = 20:00-05:00 night shift Mon-Fri, 7A7B = [A x 7, B x 7], 4A2OFF = [A x 4, Off x 2].
/// Ids are set the way the database would set them.
/// </summary>
internal static class RotationBuilders
{
    public const int A = 1;
    public const int B = 2;
    public const int SevenASevenB = 10;
    public const int FourATwoOff = 11;

    public static readonly IReadOnlySet<DayOfWeek> Weekend = new HashSet<DayOfWeek> { DayOfWeek.Saturday, DayOfWeek.Sunday };

    public static T WithId<T>(this T entity, int id)
        where T : Entity
    {
        typeof(Entity).GetProperty(nameof(Entity.Id))!.SetValue(entity, id);
        return entity;
    }

    public static Shift ShiftA() => NewShift("A", new TimeOnly(8, 0), new TimeOnly(17, 0), night: false).WithId(A);

    public static Shift ShiftB() => NewShift("B", new TimeOnly(20, 0), new TimeOnly(5, 0), night: true).WithId(B);

    public static RotationPattern Pattern(int id, string code, params RotationStepDetails[] steps) =>
        RotationPattern.Create(new RotationPatternDetails(code, $"Pattern {code}", "#3f6fd8", steps), RecordStatus.Active).Value.WithId(id);

    public static RotationPattern Pattern7A7B() =>
        Pattern(SevenASevenB, "7A7B", new RotationStepDetails(A, 7), new RotationStepDetails(B, 7));

    public static RotationPattern Pattern4A2Off() =>
        Pattern(FourATwoOff, "4A2OFF", new RotationStepDetails(A, 4), new RotationStepDetails(null, 2));

    public static ShiftCatalog Catalog() => new([ShiftA(), ShiftB()], [Pattern7A7B(), Pattern4A2Off()], Weekend);

    /// <summary>A timeline row with the given values (rows are otherwise made only by the employee aggregate).</summary>
    public static EmployeeShiftAssignment Row(int id, DateOnly from, int? shiftId = null, int? patternId = null, DateOnly? anchor = null, bool applied = true)
    {
        var row = (EmployeeShiftAssignment)Activator.CreateInstance(typeof(EmployeeShiftAssignment), nonPublic: true)!;
        Set(row, nameof(EmployeeShiftAssignment.EmployeeId), 12);
        Set(row, nameof(EmployeeShiftAssignment.EffectiveFrom), from);
        Set(row, nameof(EmployeeShiftAssignment.ShiftId), shiftId);
        Set(row, nameof(EmployeeShiftAssignment.RotationPatternId), patternId);
        Set(row, nameof(EmployeeShiftAssignment.RotationAnchorDate), patternId is null ? null : anchor ?? from);
        Set(row, nameof(EmployeeShiftAssignment.AppliedOn), applied ? from : null);
        return row.WithId(id);
    }

    private static void Set(EmployeeShiftAssignment row, string property, object? value) =>
        typeof(EmployeeShiftAssignment).GetProperty(property)!.SetValue(row, value);

    private static Shift NewShift(string code, TimeOnly start, TimeOnly end, bool night) =>
        Shift.Create(new ShiftDetails(code, $"Shift {code}", start, end, 60, 15, [1, 2, 3, 4, 5], night, "#3f6fd8"), RecordStatus.Active).Value;
}
