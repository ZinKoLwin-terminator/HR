using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Activity;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Payroll.Fines;

public interface IFineGenerator
{
    /// <summary>Works the attendance fines of a month out; with <paramref name="save"/> it also makes them.</summary>
    Task<Result<FineGenerationDto>> GenerateAsync(int year, int month, bool save, CancellationToken cancellationToken);
}

/// <summary>
/// Makes pending fines from the late days of a month, up to today. Running it again never doubles a fine: pending ones are brought
/// up to date (or removed when the day is no longer late), decided ones are only reported when they differ. The free days of the
/// rule go to the earliest late days that are not waived or rejected.
/// </summary>
internal sealed class FineGenerator(
    IRepository<Fine> fines,
    IRepository<FineType> types,
    IRepository<FinePolicy> policies,
    IRepository<Employee> employees,
    IRepository<SalaryAssignment> assignments,
    IRepository<Holiday> holidays,
    LateFineCollector collector,
    IBusinessWeek week,
    IClock clock,
    ICurrentUser user,
    IActivityRecorder activity,
    IUnitOfWork unitOfWork) : IFineGenerator
{
    public async Task<Result<FineGenerationDto>> GenerateAsync(int year, int month, bool save, CancellationToken cancellationToken)
    {
        if (user is not { IsAuthenticated: true, UserId: not null })
        {
            return Result.Failure<FineGenerationDto>(AppError.Unauthorized("Sign in to make fines."));
        }

        if (year is < PayrollRun.MinYear or > PayrollRun.MaxYear || month is < 1 or > 12 || PayrollRun.StartOf(year, month) > clock.Today)
        {
            return Result.Failure<FineGenerationDto>(AppError.Validation("Choose the current or an earlier month.", "month", "Choose the current or an earlier month."));
        }

        var attendanceTypes = await types.ListAsync(item => item.Kind == FineKind.Attendance, cancellationToken);
        if (attendanceTypes is not [{ IsActive: true } type, ..])
        {
            return Result.Failure<FineGenerationDto>(AppError.Conflict("The attendance fine type is not active."));
        }

        var start = PayrollRun.StartOf(year, month);
        var monthEnd = start.AddMonths(1).AddDays(-1);
        var end = monthEnd < clock.Today ? monthEnd : clock.Today;
        var context = await LoadAsync(start, monthEnd, end, cancellationToken);
        var rows = new List<FineGenerationRowDto>();
        var notes = new List<string>();
        var changed = 0;
        foreach (var employee in context.Staff.OrderBy(employee => employee.EmployeeCode, StringComparer.Ordinal))
        {
            var policy = FinePolicy.For(context.Rules, employee.CompanyId);
            var existing = context.Existing[employee.Id].ToDictionary(fine => fine.Date);
            if (policy is null || policy.Mode == LateFineMode.Off || policy.EffectiveFrom > end)
            {
                continue;
            }

            var from = new[] { start, policy.EffectiveFrom, employee.JoiningDate }.Max();
            var to = employee.ExitDate is { } exit && exit < end ? exit : end;
            var (late, dayNotes) = context.Days.Of(employee, from, to);
            notes.AddRange(dayNotes.Select(note => $"{employee.EmployeeCode} {note}"));
            if (late.Count > 0 && !context.Salaries.ContainsKey(employee.Id))
            {
                notes.Add($"{employee.EmployeeCode} has no salary assignment, so daily pay counts as 0.");
            }

            changed += Reconcile(new Subject(employee, policy, type, context, existing), late, save, rows);
        }

        if (save && changed > 0)
        {
            activity.Record(
                ActivityCategories.Payroll,
                $"Attendance fines of {PayrollRun.NameOf(start)} generated ({changed.ToString(CultureInfo.InvariantCulture)} changed)");
            var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
            if (saved.IsFailure)
            {
                return Result.Failure<FineGenerationDto>(saved.Error);
            }
        }

        return Result.Success(new FineGenerationDto(save, rows, notes));
    }

    private int Reconcile(Subject subject, IReadOnlyList<LateDay> late, bool save, List<FineGenerationRowDto> rows)
    {
        var (employee, policy, type, context, existing) = subject;
        var keep = save && policy.Mode == LateFineMode.On;
        var salaries = context.Salaries.GetValueOrDefault(employee.Id) ?? [];
        var workingDays = context.WorkingDaysOf(employee.CompanyId);
        var tiers = policy.OrderedTiers;
        var free = policy.FreeOccurrences;
        var changed = 0;
        foreach (var day in late)
        {
            var fine = existing.GetValueOrDefault(day.Date);
            existing.Remove(day.Date);
            // Daily pay is that of the salary in force on the late day.
            var rate = new FineRate(SalaryTimeline.On(salaries, day.Date)?.BasicSalary ?? 0m, workingDays);
            var (amount, rule) = LateFineRules.ForDay(tiers, day.LateMinutes, rate);
            var dismissed = fine?.Status is FineStatus.Waived or FineStatus.Rejected;
            var isFree = !dismissed && free-- > 0;
            if (isFree || amount <= 0)
            {
                // A free day (or a tier without a fine) has no fine: a pending one goes, a decided one is reported.
                amount = 0m;
            }

            var action = Action(fine, day, amount, rule, isFree);
            if (policy.Mode == LateFineMode.Preview)
            {
                action = isFree ? "Free" : "Preview";
            }

            if (keep)
            {
                changed += Apply(action, fine, employee, type, day, amount, rule);
            }

            rows.Add(RowOf(employee, context, day.Date, day.LateMinutes, amount, isFree ? "Free day" : rule, action));
        }

        // What is left has no late day any more.
        foreach (var fine in existing.Values.Where(fine => fine.Status is FineStatus.Pending or FineStatus.Approved).OrderBy(fine => fine.Date))
        {
            var action = policy.Mode == LateFineMode.Preview ? "Preview" : fine.Status == FineStatus.Pending ? "Removed" : "Differs";
            if (keep && action == "Removed")
            {
                fines.Remove(fine);
                changed++;
            }

            rows.Add(RowOf(employee, context, fine.Date, 0, fine.Amount, fine.RuleText ?? string.Empty, action));
        }

        return changed;
    }

    private static string Action(Fine? fine, LateDay day, decimal amount, string rule, bool isFree)
    {
        if (fine is null)
        {
            return amount > 0 ? "New" : isFree ? "Free" : "Unchanged";
        }

        var same = amount > 0 && fine.LateMinutes == day.LateMinutes && fine.Amount == amount && fine.RuleText == rule;
        if (fine.Status is FineStatus.Waived or FineStatus.Rejected || same)
        {
            return "Unchanged";
        }

        return fine.Status == FineStatus.Approved ? "Differs" : amount > 0 ? "Updated" : "Removed";
    }

    private int Apply(string action, Fine? fine, Employee employee, FineType type, LateDay day, decimal amount, string rule)
    {
        switch (action)
        {
            case "New":
                fines.Add(Fine.FromAttendance(employee.Id, type.Id, day, amount, rule));
                return 1;
            case "Updated":
                return fine!.Refresh(day.LateMinutes, amount, rule).IsSuccess ? 1 : 0;
            case "Removed":
                fines.Remove(fine!);
                return 1;
            default:
                return 0;
        }
    }

    private static FineGenerationRowDto RowOf(Employee employee, Context context, DateOnly date, int minutes, decimal amount, string rule, string action) => new(
        employee.Id,
        employee.EmployeeCode,
        $"{employee.FirstName} {employee.LastName}",
        date,
        minutes,
        amount,
        rule,
        action,
        context.Days.IsDisputed(employee.Id, date));

    private async Task<Context> LoadAsync(DateOnly start, DateOnly monthEnd, DateOnly end, CancellationToken cancellationToken)
    {
        var staff = await employees.ListAsync(
            employee => employee.JoiningDate <= end && (employee.ExitDate == null || employee.ExitDate >= start),
            cancellationToken);
        var rules = await policies.ListAsync(Predicates.Always<FinePolicy>(), cancellationToken);
        var existing = await fines.ListForChangeAsync(
            fine => fine.LateMinutes != null && fine.Date >= start && fine.Date <= end,
            cancellationToken);
        var salaries = (await assignments.ListAsync(assignment => assignment.EffectiveFrom <= monthEnd, cancellationToken))
            .GroupBy(assignment => assignment.EmployeeId)
            .ToDictionary(group => group.Key, group => group.OrderByDescending(assignment => assignment.EffectiveFrom).ToList());
        var monthHolidays = await holidays.ListAsync(holiday => holiday.Date >= start && holiday.Date <= monthEnd, cancellationToken);
        var days = await collector.LoadAsync(start, end, cancellationToken);
        return new Context(
            staff,
            rules,
            existing.ToLookup(fine => fine.EmployeeId),
            salaries,
            days,
            companyId => WorkingDays.Count(
                start,
                monthEnd,
                week.WeekendDays,
                monthHolidays.Where(holiday => holiday.AppliesToCompany(companyId)).Select(holiday => holiday.Date).ToHashSet()));
    }

    private sealed record Subject(Employee Employee, FinePolicy Policy, FineType Type, Context Context, Dictionary<DateOnly, Fine> Existing);

    private sealed record Context(
        IReadOnlyList<Employee> Staff,
        IReadOnlyList<FinePolicy> Rules,
        ILookup<int, Fine> Existing,
        Dictionary<int, List<SalaryAssignment>> Salaries,
        LateFineDays Days,
        Func<int, int> WorkingDaysOf);
}
