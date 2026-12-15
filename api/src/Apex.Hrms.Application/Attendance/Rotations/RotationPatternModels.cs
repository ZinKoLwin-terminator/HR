using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Application.Attendance.Rotations;

/// <summary>One step of a pattern: its position (from 1), its shift (null: days off) and its length in days.</summary>
public sealed record RotationPatternStepDto(int Sequence, int? ShiftId, int Days);

/// <summary>
/// Mirrors the RotationPattern interface of the frontend. <see cref="CycleDays"/> is the sum of the step days. <see cref="InUse"/>
/// is true while a shift timeline row (past, current or scheduled) names the pattern: its steps are then fixed and it cannot be
/// deleted.
/// </summary>
public sealed record RotationPatternDto(
    int Id,
    string Code,
    string Name,
    string Color,
    string Status,
    IReadOnlyList<RotationPatternStepDto> Steps,
    int CycleDays,
    bool InUse,
    byte[] RowVersion) : IIdentified;

/// <summary>A step in a create or update body: the sequence is its position in the list.</summary>
public sealed record RotationPatternStepRequest(int? ShiftId, int Days);

internal interface IRotationPatternFields
{
    string? Code { get; }

    string? Name { get; }

    string? Color { get; }

    IReadOnlyList<RotationPatternStepRequest?>? Steps { get; }
}

/// <summary>POST body. Status is the status the new pattern starts with.</summary>
public sealed record RotationPatternCreateRequest(
    string? Code,
    string? Name,
    string? Color,
    string? Status,
    IReadOnlyList<RotationPatternStepRequest?>? Steps) : IRotationPatternFields, ICreateRequest<RotationPatternDetails>
{
    public RotationPatternDetails ToDetails() => RotationPatternDetailsFactory.From(this);

    public RecordStatus ParseStatus() => Enum.Parse<RecordStatus>(Status!);
}

/// <summary>PUT body. It has no status (use activate and deactivate) and requires the row version.</summary>
public sealed record RotationPatternUpdateRequest(
    string? Code,
    string? Name,
    string? Color,
    IReadOnlyList<RotationPatternStepRequest?>? Steps,
    string? RowVersion) : IRotationPatternFields, IDetailsRequest<RotationPatternDetails>, IVersionedRequest
{
    public RotationPatternDetails ToDetails() => RotationPatternDetailsFactory.From(this);
}

internal static class RotationPatternDetailsFactory
{
    public static RotationPatternDetails From(IRotationPatternFields fields) => new RotationPatternDetails(
        fields.Code ?? string.Empty,
        fields.Name ?? string.Empty,
        fields.Color ?? string.Empty,
        [.. (fields.Steps ?? []).Select(step => new RotationStepDetails(step?.ShiftId, step?.Days ?? 0))]).Normalized();
}

public sealed record RotationPatternFilter(string? Status = null);
