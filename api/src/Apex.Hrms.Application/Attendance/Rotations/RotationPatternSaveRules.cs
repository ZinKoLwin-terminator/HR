using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Application.Attendance.Rotations;

/// <summary>
/// The rules of a pattern that need other records: the code is unique (compared after trimming); every shift of a step exists
/// and is active. An update that keeps the steps exactly as they are does not check the shifts again, so a pattern whose shift
/// was deactivated later can still be renamed.
/// </summary>
internal sealed class RotationPatternSaveRules(IRepository<RotationPattern> patterns, IRepository<Shift> shifts)
    : ISaveRules<RotationPattern, RotationPatternDetails>
{
    public const string DuplicateCodeMessage = "This code is already used.";

    public const string InactiveShiftMessage = "Choose an active shift.";

    public async Task<Result> CheckCreateAsync(RotationPatternDetails details, CancellationToken cancellationToken)
    {
        var violations = new Violations();
        await CheckCodeAsync(violations, details, excludedId: 0, cancellationToken);
        await CheckShiftsAsync(violations, details, cancellationToken);
        return violations.ToResult();
    }

    public async Task<Result> CheckUpdateAsync(RotationPattern existing, RotationPatternDetails details, CancellationToken cancellationToken)
    {
        var violations = new Violations();
        await CheckCodeAsync(violations, details, existing.Id, cancellationToken);
        if (!existing.HasSameSteps(details))
        {
            await CheckShiftsAsync(violations, details, cancellationToken);
        }

        return violations.ToResult();
    }

    private async Task CheckCodeAsync(Violations violations, RotationPatternDetails details, int excludedId, CancellationToken cancellationToken)
    {
        var code = details.Code;
        if (await patterns.AnyAsync(pattern => pattern.Code == code && pattern.Id != excludedId, cancellationToken))
        {
            violations.Add("code", DuplicateCodeMessage, $"Rotation pattern code \"{code}\" already exists.");
        }
    }

    private async Task CheckShiftsAsync(Violations violations, RotationPatternDetails details, CancellationToken cancellationToken)
    {
        var ids = details.Steps.Select(step => step.ShiftId).OfType<int>().Distinct().ToArray();
        if (ids.Length == 0)
        {
            return;
        }

        var active = (await shifts.ListAsync(shift => ids.Contains(shift.Id), cancellationToken))
            .Where(shift => shift.IsActive)
            .Select(shift => shift.Id)
            .ToHashSet();
        violations.AddIf(ids.Any(id => !active.Contains(id)), "steps", InactiveShiftMessage);
    }
}

/// <summary>Whether timeline rows name a pattern: its steps are then fixed, and it cannot be deleted.</summary>
internal sealed class RotationPatternUsage(IReadModel read)
{
    public async Task<bool> InUseAsync(int patternId, CancellationToken cancellationToken) =>
        (await InUseAsync([patternId], cancellationToken)).Contains(patternId);

    /// <summary>The ids among <paramref name="patternIds"/> that a timeline row names, in one query.</summary>
    public async Task<IReadOnlySet<int>> InUseAsync(IReadOnlyCollection<int> patternIds, CancellationToken cancellationToken)
    {
        var ids = patternIds.Distinct().ToArray();
        if (ids.Length == 0)
        {
            return new HashSet<int>();
        }

        var used = await read.ToListAsync(
            read.Query<EmployeeShiftAssignment>()
                .Where(row => row.RotationPatternId != null && ids.Contains(row.RotationPatternId.Value))
                .Select(row => row.RotationPatternId!.Value)
                .Distinct(),
            cancellationToken);
        return used.ToHashSet();
    }
}
