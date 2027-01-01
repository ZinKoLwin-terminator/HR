using System.Globalization;
using Apex.Hrms.Application.Abstractions;

namespace Apex.Hrms.Application.Leave.Applications;

/// <summary>
/// One leave command at a time per employee. Approving a request reads the approved leave next to it (see
/// <see cref="SandwichRules.UnpaidLeaveDayService"/>), so two requests approved together must see each other.
/// </summary>
internal static class LeaveLock
{
    public static ApplicationLock For(int employeeId) => new(
        string.Create(CultureInfo.InvariantCulture, $"leave-{employeeId}"),
        "Another leave request of this employee is being changed right now. Try again.");
}
