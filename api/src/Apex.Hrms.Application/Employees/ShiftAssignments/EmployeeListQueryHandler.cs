using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Application.Employees.ShiftAssignments;

/// <summary>
/// The employee list with the shift timeline filled in: <c>shiftSince</c> is the start of the latest applied timeline row and
/// <c>rotationPatternId</c>/<c>rotationAnchorDate</c> its rotation (when it is one); <c>nextShiftFrom</c> is the start of the first
/// scheduled row and <c>nextShiftId</c> (fixed) or <c>nextRotationPatternId</c>/<c>nextRotationAnchorDate</c> (rotation) what it moves to;
/// <c>scheduledShifts</c> are all scheduled rows, earliest first.
/// The page itself comes from the generic query handler (scope, filters, search, sort, paging); the timeline is read for the ids
/// of that page only, in one query.
/// </summary>
internal sealed class EmployeeListQueryHandler(
    QueryHandler<Employee, EmployeeListItemDto, EmployeeFilter> inner,
    IReadModel readModel) : IQueryHandler<EmployeeListItemDto, EmployeeFilter>
{
    public async Task<Result<PagedResult<EmployeeListItemDto>>> HandleAsync(
        PageRequest<EmployeeFilter> request,
        CancellationToken cancellationToken)
    {
        var page = await inner.HandleAsync(request, cancellationToken);
        if (page.IsFailure || page.Value.Items.Count == 0)
        {
            return page;
        }

        var ids = page.Value.Items.Select(item => item.Id).ToArray();
        var rows = await readModel.ToListAsync(
            readModel.Query<EmployeeShiftAssignment>()
                .Where(row => ids.Contains(row.EmployeeId))
                .Select(row => new TimelineRow(row.EmployeeId, row.ShiftId, row.EffectiveFrom, row.AppliedOn, row.RotationPatternId, row.RotationAnchorDate)),
            cancellationToken);
        var byEmployee = rows.ToLookup(row => row.EmployeeId);

        return Result.Success(page.Value.Map(item =>
        {
            var mine = byEmployee[item.Id].ToList();
            var since = mine.Where(row => row.AppliedOn is not null).MaxBy(row => row.EffectiveFrom);
            var scheduled = mine.Where(row => row.AppliedOn is null).OrderBy(row => row.EffectiveFrom).ToList();
            var next = scheduled.FirstOrDefault();
            return item with
            {
                ShiftSince = since?.EffectiveFrom,
                NextShiftId = next?.ShiftId,
                NextShiftFrom = next?.EffectiveFrom,
                RotationPatternId = since?.RotationPatternId,
                RotationAnchorDate = since?.RotationAnchorDate,
                NextRotationPatternId = next?.RotationPatternId,
                NextRotationAnchorDate = next?.RotationAnchorDate,
                ScheduledShifts = [.. scheduled.Select(row => new ScheduledShiftDto(row.EffectiveFrom, row.ShiftId, row.RotationPatternId, row.RotationAnchorDate))],
            };
        }));
    }

    private sealed record TimelineRow(
        int EmployeeId,
        int? ShiftId,
        DateOnly EffectiveFrom,
        DateOnly? AppliedOn,
        int? RotationPatternId,
        DateOnly? RotationAnchorDate);
}
