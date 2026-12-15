using System.Linq.Expressions;
using Apex.Hrms.Application.Organization;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Attendance;

namespace Apex.Hrms.Application.Attendance.Rotations;

internal sealed class RotationPatternQuerySpecification : IQuerySpecification<RotationPattern, RotationPatternFilter>
{
    public IReadOnlyDictionary<string, Expression<Func<RotationPattern, object>>> SortKeys { get; } =
        new Dictionary<string, Expression<Func<RotationPattern, object>>>(StringComparer.OrdinalIgnoreCase)
        {
            ["id"] = p => p.Id,
            ["code"] = p => p.Code,
            ["name"] = p => p.Name,
            ["status"] = p => p.Status,
        };

    public Expression<Func<RotationPattern, bool>> Search(string term) =>
        Predicates.ContainsAny<RotationPattern>(term, p => p.Code, p => p.Name);

    public Expression<Func<RotationPattern, bool>> Filter(RotationPatternFilter filter) =>
        FilterPredicates.Status<RotationPattern>(filter.Status);
}
