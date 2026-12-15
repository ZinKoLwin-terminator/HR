using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Application.Attendance.Rotations;

/// <summary>
/// Names, maps and builds rotation patterns. <see cref="ToDto"/> cannot know whether the pattern is in use (that takes a query), so
/// it says false; every handler that returns an existing pattern fills <c>inUse</c> in with <see cref="RotationPatternUsage"/>.
/// </summary>
internal sealed class RotationPatternMapping :
    IEntityDescriptor<RotationPattern>,
    IDtoMapper<RotationPattern, RotationPatternDto>,
    IEntityFactory<RotationPattern, RotationPatternDetails>
{
    public string Label => "Rotation pattern";

    public string ActivityCategory => Domain.Activity.ActivityCategories.Attendance;

    public string Describe(RotationPattern entity) => entity.Name;

    public RotationPatternDto ToDto(RotationPattern entity) => ToDto(entity, inUse: false);

    public static RotationPatternDto ToDto(RotationPattern entity, bool inUse) => new(
        entity.Id,
        entity.Code,
        entity.Name,
        entity.Color,
        entity.Status.ToString(),
        [.. entity.OrderedSteps.Select(step => new RotationPatternStepDto(step.Sequence, step.ShiftId, step.Days))],
        entity.CycleDays,
        inUse,
        entity.RowVersion);

    public Result Validate(RotationPatternDetails details, RotationPattern? existing) => RotationPattern.Validate(details);

    public Result<RotationPattern> Create(RotationPatternDetails details, RecordStatus status) => RotationPattern.Create(details, status);

    /// <summary>Not used for updates: <see cref="RotationPatternUpdateHandler"/> passes whether the pattern is in use.</summary>
    public Result Update(RotationPattern entity, RotationPatternDetails details) => entity.Update(details, inUse: true);
}
