using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Domain.Employees;

/// <summary>
/// An employee (hr.Employee). The aggregate owns its salary bank account and its history log. Personal data is kept
/// in properties of its own (see <see cref="PersonalDetails"/>) so the Application layer can keep it out of every
/// response that does not need it.
/// </summary>
public sealed class Employee : AuditedEntity
{
    public const int CodeMaxLength = 12;
    public const int MinimumAge = 16;

    /// <summary>The longest photo address (hr.Employee.PhotoUrl is nvarchar(400)).</summary>
    public const int PhotoUrlMaxLength = 400;

    private readonly List<EmploymentHistoryEntry> history = [];
    private readonly List<EmployeeShiftAssignment> shiftAssignments = [];

    private Employee()
    {
    }

    public string EmployeeCode { get; private set; } = string.Empty;

    public string FirstName { get; private set; } = string.Empty;

    public string LastName { get; private set; } = string.Empty;

    public Gender Gender { get; private set; }

    public string WorkEmail { get; private set; } = string.Empty;

    public string? PhotoUrl { get; private set; }

    // ---- Personal data ----

    public DateOnly DateOfBirth { get; private set; }

    public MaritalStatus MaritalStatus { get; private set; }

    public string Nationality { get; private set; } = string.Empty;

    public string NationalId { get; private set; } = string.Empty;

    public string? PersonalEmail { get; private set; }

    public string Phone { get; private set; } = string.Empty;

    public string? AlternatePhone { get; private set; }

    public PostalAddress Address { get; private set; } = new(string.Empty, null, string.Empty, null, null, string.Empty);

    public EmergencyContact EmergencyContact { get; private set; } = new(string.Empty, EmergencyRelationship.Other, string.Empty);

    // ---- Placement ----

    public int CompanyId { get; private set; }

    public int BranchId { get; private set; }

    public int DepartmentId { get; private set; }

    public int? SectionId { get; private set; }

    public int PositionId { get; private set; }

    public int JobGradeId { get; private set; }

    public int? ManagerEmployeeId { get; private set; }

    public int? ShiftId { get; private set; }

    // ---- Employment ----

    public EmploymentType EmploymentType { get; private set; }

    public EmploymentStatus Status { get; private set; }

    public DateOnly JoiningDate { get; private set; }

    public DateOnly? ProbationEndDate { get; private set; }

    public DateOnly? ExitDate { get; private set; }

    /// <summary>
    /// How the salary is paid (hr.Employee.PaymentMethod). Bank is paid to <see cref="BankAccount"/>; payroll pays in cash, with a
    /// warning, when that account is missing or unusable. Cash is paid in cash even when an account exists. Not personal data.
    /// </summary>
    public PaymentMethod PaymentMethod { get; private set; } = PaymentMethod.Bank;

    /// <summary>
    /// True when this employee may check in from any place (hr.Employee.AllowAnyLocation): the geofence of the branch is then only
    /// logged, never enforced. Set per employee by HR; false is the normal rule of the branch.
    /// </summary>
    public bool AllowAnyLocation { get; private set; }

    public EmployeeBankAccount? BankAccount { get; private set; }

    public IReadOnlyCollection<EmploymentHistoryEntry> History => history;

    /// <summary>
    /// The shift timeline (att.EmployeeShiftAssignment). Not loaded with the employee: a use case that changes the shift loads
    /// the rows <see cref="ChangeSchedule"/> needs and passes them in.
    /// </summary>
    public IReadOnlyCollection<EmployeeShiftAssignment> ShiftAssignments => shiftAssignments;

    public bool HasLeft => Status.HasLeft();

    /// <summary>True when <paramref name="date"/> lies in the employment period: on or after joining and, once there is an exit date, on or before it.</summary>
    public bool WasEmployedOn(DateOnly date) => date >= JoiningDate && (ExitDate is not { } exit || date <= exit);

    /// <summary>Whole years between the date of birth and <paramref name="today"/>.</summary>
    public static int AgeOn(DateOnly dateOfBirth, DateOnly today)
    {
        var age = today.Year - dateOfBirth.Year;
        return dateOfBirth > today.AddYears(-age) ? age - 1 : age;
    }

    /// <summary>
    /// Creates an employee with a resolved <paramref name="code"/> and records the "Joined" history entry. A new
    /// employee starts in a current status; leaving is recorded with <see cref="Exit"/>. The salary is paid by
    /// <paramref name="paymentMethod"/> (Bank unless said otherwise); the bank account itself is set later with <see cref="SetBankAccount"/>.
    /// </summary>
    public static Result<Employee> Create(
        string code,
        EmployeeDetails details,
        PersonalDetails personal,
        EmploymentStatus status,
        ChangeContext context,
        string? positionTitle,
        PaymentMethod paymentMethod = PaymentMethod.Bank)
    {
        var employee = new Employee();
        var violations = new Violations()
            .AddIf(status.HasLeft(), "employmentStatus", "A new employee cannot start as Resigned or Terminated.");
        var coded = details with { EmployeeCode = code };
        var valid = Validate(coded);
        var personalValid = ValidatePersonal(personal, context.Today);
        var failure = Merge(violations.ToResult(), valid, personalValid);
        if (failure is not null)
        {
            return Result.Failure<Employee>(failure);
        }

        employee.ApplyDetails(coded.Normalized());
        employee.ApplyPersonal(personal.Normalized());
        employee.Status = status;
        employee.PaymentMethod = paymentMethod;
        employee.history.Add(EmploymentHistoryEntry.Record(
            HistoryEventType.Joined,
            $"Joined as {positionTitle ?? "employee"}",
            $"{EmploymentTypeText.ToText(employee.EmploymentType)} employee. Record created.",
            context));
        if (employee.ShiftId is { } shiftId)
        {
            // The first step of the shift timeline: from the joining date, or from today for a future joiner (the row is
            // applied today, and a row is never applied before it starts).
            var from = employee.JoiningDate < context.Today ? employee.JoiningDate : context.Today;
            employee.shiftAssignments.Add(EmployeeShiftAssignment.Create(0, ScheduleTarget.Shift(shiftId), from, context.Today));
        }

        return Result.Success(employee);
    }

    /// <summary>Checks the rules of the employment details that need no other record.</summary>
    public static Result Validate(EmployeeDetails details)
    {
        var normalized = details.Normalized();
        var violations = new Violations();
        if (normalized.EmployeeCode is { } code)
        {
            violations.AddIf(!RecordCodeRules.IsValid(code), "employeeCode", RecordCodeRules.InvalidMessage);
        }

        violations
            .Require("firstName", "First name", normalized.FirstName)
            .Require("lastName", "Last name", normalized.LastName)
            .Require("workEmail", "Work email", normalized.WorkEmail)
            .AddIf(
                normalized.ProbationEndDate is { } probationEnd && probationEnd < normalized.JoiningDate,
                "probationEndDate",
                "The probation cannot end before the joining date.");
        return violations.ToResult();
    }

    /// <summary>Checks the personal data: required values, and that the employee is at least <see cref="MinimumAge"/> on <paramref name="today"/>.</summary>
    public static Result ValidatePersonal(PersonalDetails personal, DateOnly today)
    {
        var normalized = personal.Normalized();
        return new Violations()
            .AddIf(normalized.DateOfBirth > today, "dateOfBirth", "The date of birth cannot be in the future.")
            .AddIf(
                normalized.DateOfBirth <= today && AgeOn(normalized.DateOfBirth, today) < MinimumAge,
                "dateOfBirth",
                $"Employees must be at least {MinimumAge} years old.")
            .Require("nationality", "Nationality", normalized.Nationality)
            .Require("nationalId", "National ID", normalized.NationalId)
            .Require("phone", "Phone", normalized.Phone)
            .Require("address.line1", "Address line 1", normalized.Address.Line1)
            .Require("address.city", "City", normalized.Address.City)
            .Require("address.country", "Country", normalized.Address.Country)
            .Require("emergencyContact.name", "Emergency contact name", normalized.EmergencyContact.Name)
            .Require("emergencyContact.phone", "Emergency contact phone", normalized.EmergencyContact.Phone)
            .ToResult();
    }

    /// <summary>
    /// Applies the employment details and records a history entry for a position, organization or contract change.
    /// Changes nothing when a rule is violated. Status and exit date are left untouched (see the status commands).
    /// </summary>
    public Result Update(EmployeeDetails details, ChangeContext context, PlacementNotes notes)
    {
        var valid = Validate(details);
        if (valid.IsFailure)
        {
            return valid;
        }

        var normalized = details.Normalized();
        if (ExitDate is { } exit && normalized.JoiningDate > exit)
        {
            return Result.Failure(AppError.Validation(
                "The joining date cannot be after the exit date.",
                "joiningDate",
                "The joining date cannot be after the exit date."));
        }

        var before = (PositionId, DepartmentId, BranchId, EmploymentType);
        ApplyDetails(normalized with { EmployeeCode = normalized.EmployeeCode ?? EmployeeCode });
        RecordPlacementChanges(before, context, notes);
        return Result.Success();
    }

    /// <summary>Applies the personal data, or changes nothing when a rule is violated.</summary>
    public Result UpdatePersonal(PersonalDetails personal, DateOnly today)
    {
        var valid = ValidatePersonal(personal, today);
        if (valid.IsFailure)
        {
            return valid;
        }

        ApplyPersonal(personal.Normalized());
        return Result.Success();
    }

    /// <summary>
    /// Sets the profile photo to the address of an uploaded picture, or removes it (null or blank). Only the photo changes; the
    /// address is at most <see cref="PhotoUrlMaxLength"/> characters (the hr.Employee.PhotoUrl column).
    /// </summary>
    public Result ChangePhoto(string? photoUrl)
    {
        var cleaned = TextNormalization.CleanOptional(photoUrl);
        if (cleaned is { Length: > PhotoUrlMaxLength })
        {
            return Result.Failure(AppError.Validation(
                $"Photo must be at most {PhotoUrlMaxLength} characters.",
                "photoUrl",
                $"Photo must be at most {PhotoUrlMaxLength} characters."));
        }

        PhotoUrl = cleaned;
        return Result.Success();
    }

    /// <summary>Moves between the current statuses (Active, Probation, On Leave, Suspended). Same status is a no-op.</summary>
    public Result ChangeStatus(EmploymentStatus status, ChangeContext context)
    {
        if (status.HasLeft())
        {
            return Result.Failure(AppError.Validation(
                "Use the exit command to record that an employee left.", "status", "Choose a current status."));
        }

        if (HasLeft)
        {
            return Result.Failure(AppError.Conflict("The employee has left. Reinstate the employee first."));
        }

        if (Status == status)
        {
            return Result.Success();
        }

        RecordStatusChange(HistoryEventType.StatusChange, status, context);
        Status = status;
        return Result.Success();
    }

    /// <summary>Records that the employee left: status Resigned or Terminated and an exit date on or after the joining date.</summary>
    public Result Exit(DateOnly exitDate, EmploymentStatus status, ChangeContext context)
    {
        if (!status.HasLeft())
        {
            return Result.Failure(AppError.Validation(
                "Status must be Resigned or Terminated.", "status", "Choose Resigned or Terminated."));
        }

        if (HasLeft)
        {
            return Result.Failure(AppError.Conflict("The employee has already left."));
        }

        if (exitDate < JoiningDate)
        {
            return Result.Failure(AppError.Validation(
                "The exit date cannot be before the joining date.",
                "exitDate",
                "The exit date cannot be before the joining date."));
        }

        RecordStatusChange(HistoryEventType.Exit, status, context);
        Status = status;
        ExitDate = exitDate;
        return Result.Success();
    }

    /// <summary>Takes a former employee back into a current status and clears the exit date.</summary>
    public Result Reinstate(EmploymentStatus status, ChangeContext context)
    {
        if (!HasLeft)
        {
            return Result.Failure(AppError.Conflict("The employee has not left."));
        }

        if (status.HasLeft())
        {
            return Result.Failure(AppError.Validation(
                "Choose a current status to reinstate to.", "status", "Choose a current status."));
        }

        history.Add(EmploymentHistoryEntry.Record(
            HistoryEventType.StatusChange,
            $"Reinstated as {EmploymentStatusText.ToText(status)}",
            $"Previously {EmploymentStatusText.ToText(Status)}.",
            context));
        Status = status;
        ExitDate = null;
        return Result.Success();
    }

    /// <summary>
    /// Moves the employee to the fixed shift <paramref name="shiftId"/> (null removes the shift) from <paramref name="effectiveFrom"/>
    /// on: <see cref="ChangeSchedule"/> with a fixed (or removed) target.
    /// </summary>
    public Result<ShiftChange> ChangeShift(
        int? shiftId,
        DateOnly effectiveFrom,
        IReadOnlyCollection<EmployeeShiftAssignment> openRows,
        DateOnly today) =>
        ChangeSchedule(ScheduleTarget.Shift(shiftId), effectiveFrom, openRows, today);

    /// <summary>
    /// Moves the employee to <paramref name="target"/> (a fixed shift, a rotation or no shift) from <paramref name="effectiveFrom"/>
    /// on. Today applies at once (<see cref="ShiftId"/> becomes <see cref="ScheduleTarget.EmployeeShiftId"/> and the timeline gets a
    /// row for today, or today's row is changed); a later date is stored as a scheduled row and applied when it is due. Moves for other
    /// dates stay: each lasts until the next one starts. Only a move that starts on the same date is replaced, or cancelled when the
    /// target is already in force the day before. Nothing changes (Skipped) when the target is already in force on that date and no
    /// move starts then, or when the same target is already scheduled for that date. "The same" compares the whole target (kind, shift,
    /// pattern and cycle start), never the shift alone: the current target is the rotation of the latest applied row when that row is
    /// a rotation, otherwise <see cref="ShiftId"/>. A second change on the same day that goes back to the target before today removes
    /// today's row, so the employee is on it since its original start. <paramref name="openRows"/> are the rows of this employee the
    /// caller loaded for change: the scheduled ones, today's one and the applied rows before today (rows of other employees are
    /// ignored). The caller deletes <see cref="ShiftChange.Remove"/> and adds <see cref="ShiftChange.Baseline"/> and
    /// <see cref="ShiftChange.Add"/>; the other rows are changed in place. An employee with a shift but without any applied row
    /// (sample data loaded with SQL) first gets a baseline row for that shift from the joining date, so the days before the move
    /// keep it instead of falling back to the new current shift. A row that is added never shares a unique key (one row per
    /// employee and date) with a row that is deleted or with the other added row, so the save may
    /// write them in any order.
    /// </summary>
    public Result<ShiftChange> ChangeSchedule(
        ScheduleTarget target,
        DateOnly effectiveFrom,
        IReadOnlyCollection<EmployeeShiftAssignment> openRows,
        DateOnly today)
    {
        if (HasLeft)
        {
            return Result.Failure<ShiftChange>(AppError.Validation(
                $"{EmployeeCode} has left.", "shiftId", "The shift of an employee who has left cannot be changed."));
        }

        if (effectiveFrom < today)
        {
            return Result.Failure<ShiftChange>(AppError.Validation(
                "The start date cannot be before today.", "effectiveFrom", "The start date cannot be before today."));
        }

        if (target.RotationAnchorDate is { } anchor && anchor > effectiveFrom)
        {
            return Result.Failure<ShiftChange>(AppError.Validation(
                "The cycle start cannot be after the start date.", "rotationAnchorDate", "The cycle start cannot be after the start date."));
        }

        var mine = openRows.Where(row => row.EmployeeId == Id).ToList();
        // The scheduled row that starts on the very date of this change: the only scheduled row a change can replace. Scheduled
        // rows on other dates stay, so several future moves can wait on the timeline (each lasts until the next one starts).
        var pending = mine.FirstOrDefault(row => row.IsPending && row.EffectiveFrom == effectiveFrom);
        var todays = mine.FirstOrDefault(row => !row.IsPending && row.EffectiveFrom == today);

        var inForce = effectiveFrom == today ? CurrentTarget(mine, today) : TargetBefore(mine, effectiveFrom);
        if (inForce.SameAs(target))
        {
            // Already on the target at that date: drop a scheduled move that starts that day, otherwise there is nothing to do.
            return pending is null
                ? Result.Success(new ShiftChange(ShiftAssignmentOutcome.Skipped, [], null))
                : Result.Success(new ShiftChange(ShiftAssignmentOutcome.Assigned, [pending], null));
        }

        // Read before the change: ApplyToday moves ShiftId to the target.
        var baseline = BaselineFor(mine, effectiveFrom, today);
        var change = effectiveFrom == today
            ? ApplyToday(target, mine, pending, todays, today)
            : Schedule(target, effectiveFrom, pending);
        return Result.Success(
            baseline is null || change.Outcome == ShiftAssignmentOutcome.Skipped ? change : change with { Baseline = baseline });
    }

    /// <summary>The target in force the day before <paramref name="date"/>: the latest row (applied or scheduled) starting before it.</summary>
    private ScheduleTarget TargetBefore(List<EmployeeShiftAssignment> mine, DateOnly date) =>
        mine.Where(row => row.EffectiveFrom < date).OrderBy(row => row.EffectiveFrom).ThenBy(row => row.Id).LastOrDefault() switch
        {
            { Kind: ShiftAssignmentKind.Rotation } row => ScheduleTarget.Rotation(row.RotationPatternId!.Value, row.RotationAnchorDate!.Value, ShiftId),
            { } row => ScheduleTarget.Shift(row.ShiftId),
            null => ScheduleTarget.Shift(ShiftId),
        };

    /// <summary>
    /// Changes how the salary is paid. No rule ties it to the bank account at this point: the account is saved separately (after a
    /// create, by a second request), so a Bank employee may have none yet; payroll pays such a payslip in cash with a warning.
    /// </summary>
    public void ChangePaymentMethod(PaymentMethod paymentMethod) => PaymentMethod = paymentMethod;

    /// <summary>Lets the employee check in from any place (true) or puts the geofence of the branch back (false).</summary>
    public void ChangeAllowAnyLocation(bool allowAnyLocation) => AllowAnyLocation = allowAnyLocation;

    /// <summary>Sets or replaces the salary bank account. The caller passes the row version check of the account.</summary>
    public Result<EmployeeBankAccount> SetBankAccount(BankDetails details)
    {
        if (BankAccount is { } existing)
        {
            var applied = existing.Apply(details);
            return applied.IsFailure ? Result.Failure<EmployeeBankAccount>(applied.Error) : Result.Success(existing);
        }

        var created = EmployeeBankAccount.Create(details);
        if (created.IsSuccess)
        {
            BankAccount = created.Value;
        }

        return created;
    }

    private static AppError? Merge(params Result[] results) =>
        results.Where(result => result.IsFailure).Select(result => result.Error).ToList() switch
        {
            [] => null,
            [var only] => only,
            var many => MergeErrors(many),
        };

    private static AppError MergeErrors(List<AppError> errors)
    {
        var violations = new Violations();
        foreach (var (field, messages) in errors.SelectMany(error => error.FieldErrors ?? new Dictionary<string, string[]>()))
        {
            foreach (var message in messages)
            {
                violations.Add(field, message);
            }
        }

        return violations.ToError();
    }

    /// <summary>
    /// Applies the employment details. <see cref="EmployeeDetails.PhotoUrl"/> is deliberately NOT applied: the photo address is
    /// server-managed and changes only through <see cref="ChangePhoto"/> (the photo upload and remove), so create starts without a
    /// photo and an update keeps the current one whatever the request says.
    /// </summary>
    private void ApplyDetails(EmployeeDetails details)
    {
        EmployeeCode = details.EmployeeCode!;
        FirstName = details.FirstName;
        LastName = details.LastName;
        Gender = details.Gender;
        WorkEmail = details.WorkEmail;
        CompanyId = details.CompanyId;
        BranchId = details.BranchId;
        DepartmentId = details.DepartmentId;
        SectionId = details.SectionId;
        PositionId = details.PositionId;
        JobGradeId = details.JobGradeId;
        ManagerEmployeeId = details.ManagerId;
        ShiftId = details.ShiftId;
        EmploymentType = details.EmploymentType;
        JoiningDate = details.JoiningDate;
        ProbationEndDate = details.ProbationEndDate;
    }

    private void ApplyPersonal(PersonalDetails personal)
    {
        DateOfBirth = personal.DateOfBirth;
        MaritalStatus = personal.MaritalStatus;
        Nationality = personal.Nationality;
        NationalId = personal.NationalId;
        PersonalEmail = personal.PersonalEmail;
        Phone = personal.Phone;
        AlternatePhone = personal.AlternatePhone;
        Address = personal.Address;
        EmergencyContact = personal.EmergencyContact;
    }

    /// <summary>The employee's target today: the rotation of the latest applied row when it is one, otherwise the current shift.</summary>
    private ScheduleTarget CurrentTarget(List<EmployeeShiftAssignment> mine, DateOnly today) =>
        mine.Where(row => !row.IsPending && row.EffectiveFrom <= today)
            .OrderBy(row => row.EffectiveFrom)
            .ThenBy(row => row.Id)
            .LastOrDefault() is { Kind: ShiftAssignmentKind.Rotation } row
            ? ScheduleTarget.Rotation(row.RotationPatternId!.Value, row.RotationAnchorDate!.Value, ShiftId)
            : ScheduleTarget.Shift(ShiftId);

    /// <summary>
    /// The first applied row of an employee who has a shift but no applied row yet (sample data loaded with SQL, or employees from
    /// before the timeline): that shift from the joining date, or from today for a future joiner, as <see cref="Create"/> writes
    /// it. Without it the days before <paramref name="effectiveFrom"/> have no row and fall back to <see cref="ShiftId"/>, which is
    /// the NEW shift once the move applies. Null when the employee has no shift (as <see cref="Create"/>, no row then), already has
    /// an applied row (a rotation always does), when no day before <paramref name="effectiveFrom"/> is left to keep, or when a
    /// loaded row already starts on that day (one row per employee and date; only a scheduled row due today can, for a joiner of
    /// today or later).
    /// </summary>
    private EmployeeShiftAssignment? BaselineFor(List<EmployeeShiftAssignment> mine, DateOnly effectiveFrom, DateOnly today)
    {
        if (ShiftId is null || mine.Any(row => !row.IsPending))
        {
            return null;
        }

        var from = JoiningDate < today ? JoiningDate : today;
        return from >= effectiveFrom || mine.Any(row => row.EffectiveFrom == from)
            ? null
            : EmployeeShiftAssignment.Create(Id, ScheduleTarget.Shift(ShiftId), from, today);
    }

    private ShiftChange ApplyToday(
        ScheduleTarget target,
        List<EmployeeShiftAssignment> mine,
        EmployeeShiftAssignment? pending,
        EmployeeShiftAssignment? todays,
        DateOnly today)
    {
        ShiftId = target.EmployeeShiftId;

        // A scheduled row that starts today and is not applied yet becomes today's row (one row per employee and date).
        if (pending is not null && pending.EffectiveFrom == today)
        {
            pending.Reassign(target);
            pending.MarkApplied(today);
            return new ShiftChange(ShiftAssignmentOutcome.Assigned, [], null);
        }

        List<EmployeeShiftAssignment> remove = pending is null ? [] : [pending];
        if (todays is not null)
        {
            // A second change on the same day replaces the first one; going back to the target before today undoes it.
            var previous = mine.Where(row => !row.IsPending && row.EffectiveFrom < today).MaxBy(row => row.EffectiveFrom);
            if (previous is not null && target.Matches(previous))
            {
                remove.Add(todays);
            }
            else
            {
                todays.Reassign(target);
            }

            return new ShiftChange(ShiftAssignmentOutcome.Assigned, remove, null);
        }

        return new ShiftChange(ShiftAssignmentOutcome.Assigned, remove, EmployeeShiftAssignment.Create(Id, target, today, today));
    }

    private ShiftChange Schedule(ScheduleTarget target, DateOnly effectiveFrom, EmployeeShiftAssignment? pending)
    {
        if (pending is null)
        {
            return new ShiftChange(ShiftAssignmentOutcome.Scheduled, [], EmployeeShiftAssignment.Create(Id, target, effectiveFrom, null));
        }

        if (target.Matches(pending) && pending.EffectiveFrom == effectiveFrom)
        {
            return new ShiftChange(ShiftAssignmentOutcome.Skipped, [], null);
        }

        // The scheduled row is changed in place rather than deleted and inserted, so the "one row per employee and date"
        // key never sees two rows at once, whatever order the save writes them in.
        pending.Reschedule(target, effectiveFrom);
        return new ShiftChange(ShiftAssignmentOutcome.Scheduled, [], null);
    }

    private void RecordStatusChange(HistoryEventType type, EmploymentStatus next, ChangeContext context) =>
        history.Add(EmploymentHistoryEntry.Record(
            type,
            $"Status changed to {EmploymentStatusText.ToText(next)}",
            $"Previously {EmploymentStatusText.ToText(Status)}.",
            context));

    private void RecordPlacementChanges(
        (int PositionId, int DepartmentId, int BranchId, EmploymentType EmploymentType) before,
        ChangeContext context,
        PlacementNotes notes)
    {
        if (before.PositionId != PositionId)
        {
            var previous = notes.PreviousPositionTitle ?? $"#{before.PositionId}";
            var current = notes.NewPositionTitle ?? $"#{PositionId}";
            history.Add(EmploymentHistoryEntry.Record(
                notes.IsPromotion ? HistoryEventType.Promotion : HistoryEventType.Transfer,
                $"{(notes.IsPromotion ? "Promoted" : "Moved")}: {previous} → {current}",
                "Position changed.",
                context));
        }
        else if (before.DepartmentId != DepartmentId || before.BranchId != BranchId)
        {
            history.Add(EmploymentHistoryEntry.Record(
                HistoryEventType.Transfer,
                "Organization assignment changed",
                "Branch or department updated.",
                context));
        }

        if (before.EmploymentType != EmploymentType)
        {
            history.Add(EmploymentHistoryEntry.Record(
                HistoryEventType.ContractChange,
                $"Employment type changed to {EmploymentTypeText.ToText(EmploymentType)}",
                $"Previously {EmploymentTypeText.ToText(before.EmploymentType)}.",
                context));
        }
    }
}
