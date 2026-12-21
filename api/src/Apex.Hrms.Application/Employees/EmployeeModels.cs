using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Employees;

// ---- Responses. Which DTO holds which field is a security decision (review H1/H2): ----
// EmployeeListItemDto and EmployeeDto carry no NationalId, date of birth, personal email or phones, address or
// emergency contact; EmployeePersonalDto (endpoint /personal) carries exactly those; BankAccountDto (endpoint
// /bank-account) carries the account number in full, every other response only a masked value.

/// <summary>
/// One row of the employee list. Mirrors the list item of employee.models.ts; names of the organization records are resolved
/// by the client from their own endpoints. <see cref="ShiftSince"/> is the start of the current shift (the latest applied row
/// of the shift timeline); <see cref="NextShiftId"/> and <see cref="NextShiftFrom"/> describe the first scheduled move (null when none).
/// <see cref="ShiftId"/> stays hr.Employee.ShiftId: for an employee on a rotation it is the pattern's first working shift.
/// <see cref="RotationPatternId"/> and <see cref="RotationAnchorDate"/> are set when the current row (the latest applied one) is
/// a rotation; <see cref="NextRotationPatternId"/> and <see cref="NextRotationAnchorDate"/> when the scheduled row is one.
/// <see cref="NextShiftFrom"/> is the start of any scheduled row: <see cref="NextShiftId"/> (fixed) or
/// <see cref="NextRotationPatternId"/> (rotation) says what it is, both null for a scheduled removal.
/// <see cref="ScheduledShifts"/> are all scheduled moves, earliest first (the first one is the Next… fields); empty when none.
/// <see cref="ManagerId"/> is the reporting line (org placement, not personal data; <see cref="EmployeeDto"/> has it too), so the
/// reporting structure can be drawn from the list. <see cref="PaymentMethod"/> is how the salary is paid, "Bank" or "Cash" (not
/// personal data). <see cref="SectionId"/> and <see cref="JobGradeId"/> are org placement as well (<see cref="EmployeeDto"/> has
/// them too, for the same callers), so the reporting structure can group by section and order by seniority from the list.
/// </summary>
public sealed record EmployeeListItemDto(
    int Id,
    string EmployeeCode,
    string FullName,
    string FirstName,
    string LastName,
    string WorkEmail,
    string? PhotoUrl,
    string Gender,
    int CompanyId,
    int BranchId,
    int DepartmentId,
    int? SectionId,
    int PositionId,
    int JobGradeId,
    int? ManagerId,
    string EmploymentType,
    string EmploymentStatus,
    DateOnly JoiningDate,
    DateOnly? ExitDate,
    int? ShiftId,
    DateOnly? ShiftSince,
    int? NextShiftId,
    DateOnly? NextShiftFrom,
    byte[] RowVersion,
    int? RotationPatternId = null,
    DateOnly? RotationAnchorDate = null,
    int? NextRotationPatternId = null,
    DateOnly? NextRotationAnchorDate = null,
    string PaymentMethod = "Bank",
    IReadOnlyList<ScheduledShiftDto>? ScheduledShifts = null) : IIdentified
{
    public IReadOnlyList<ScheduledShiftDto> ScheduledShifts { get; init; } = ScheduledShifts ?? [];
}

/// <summary>
/// A shift move that has not started yet: a fixed shift (<see cref="ShiftId"/>), a rotation (<see cref="RotationPatternId"/> and
/// <see cref="RotationAnchorDate"/>), or the removal of the shift (all null). It lasts until the next move starts.
/// </summary>
public sealed record ScheduledShiftDto(DateOnly EffectiveFrom, int? ShiftId, int? RotationPatternId, DateOnly? RotationAnchorDate);

/// <summary>
/// One employee without personal data. <see cref="BankAccountMasked"/> shows only the last four digits, e.g. <c>****5678</c>, and
/// only to a caller with employees:ViewBank (null for everyone else, as for an employee without an account).
/// <see cref="PaymentMethod"/> is how the salary is paid, "Bank" or "Cash" (not personal data; a Bank employee may have no account
/// yet, and a Cash employee may keep one).
/// </summary>
public sealed record EmployeeDto(
    int Id,
    string EmployeeCode,
    string FirstName,
    string LastName,
    string FullName,
    string WorkEmail,
    string? PhotoUrl,
    string Gender,
    int CompanyId,
    int BranchId,
    int DepartmentId,
    int? SectionId,
    int PositionId,
    int JobGradeId,
    int? ManagerId,
    int? ShiftId,
    string EmploymentType,
    string EmploymentStatus,
    DateOnly JoiningDate,
    DateOnly? ProbationEndDate,
    DateOnly? ExitDate,
    string? BankAccountMasked,
    byte[] RowVersion,
    string PaymentMethod,
    bool AllowAnyLocation = false) : IIdentified;

public sealed record AddressDto(string Line1, string Line2, string City, string State, string PostalCode, string Country);

public sealed record EmergencyContactDto(string Name, string Relationship, string Phone);

/// <summary>The personal data of an employee. Only <c>GET /api/employees/{id}/personal</c> returns it (permission employees:ViewSensitive).</summary>
public sealed record EmployeePersonalDto(
    int Id,
    DateOnly DateOfBirth,
    string MaritalStatus,
    string Nationality,
    string NationalId,
    string PersonalEmail,
    string Phone,
    string AlternatePhone,
    AddressDto Address,
    EmergencyContactDto EmergencyContact,
    byte[] RowVersion) : IIdentified;

/// <summary>The salary bank account in full. Only <c>/api/employees/{id}/bank-account</c> returns it. RowVersion is the one of the account row.</summary>
public sealed record BankAccountDto(
    int EmployeeId,
    string BankName,
    string BranchName,
    string AccountName,
    string AccountNumber,
    byte[] RowVersion);

public sealed record EmploymentHistoryEntryDto(
    int Id,
    int EmployeeId,
    DateOnly Date,
    string Type,
    string Title,
    string Details,
    string RecordedBy) : IIdentified;

/// <summary>The suggested code for a new employee, e.g. <c>EMP061</c>.</summary>
public sealed record NextEmployeeCodeDto(string Code);

// ---- Requests ----

public sealed record AddressRequest(string? Line1, string? Line2, string? City, string? State, string? PostalCode, string? Country);

public sealed record EmergencyContactRequest(string? Name, string? Relationship, string? Phone);

/// <summary>The fields of the employment part, shared by the create and update requests.</summary>
internal interface IEmployeeFields
{
    string? EmployeeCode { get; }

    string FirstName { get; }

    string LastName { get; }

    string Gender { get; }

    string WorkEmail { get; }

    string? PhotoUrl { get; }

    int CompanyId { get; }

    int BranchId { get; }

    int DepartmentId { get; }

    int? SectionId { get; }

    int PositionId { get; }

    int JobGradeId { get; }

    int? ManagerId { get; }

    int? ShiftId { get; }

    string EmploymentType { get; }

    DateOnly JoiningDate { get; }

    DateOnly? ProbationEndDate { get; }

    /// <summary>"Bank" or "Cash"; null (or blank) means "not given": Bank on create, the current method on update.</summary>
    string? PaymentMethod { get; }

    /// <summary>True: the employee may check in from any place. Null (left out): false on create, the current setting on update.</summary>
    bool? AllowAnyLocation { get; }
}

/// <summary>The personal fields, shared by the create and the personal update requests.</summary>
internal interface IPersonalFields
{
    DateOnly DateOfBirth { get; }

    string MaritalStatus { get; }

    string Nationality { get; }

    string NationalId { get; }

    string? PersonalEmail { get; }

    string Phone { get; }

    string? AlternatePhone { get; }

    AddressRequest? Address { get; }

    EmergencyContactRequest? EmergencyContact { get; }
}

/// <summary>POST body. <c>employeeCode</c> is optional: when missing the server generates one. <c>employmentStatus</c> is the status the employee starts with (Active, Probation, On Leave or Suspended). <c>photoUrl</c> is accepted but ignored: a new employee has no photo until <c>POST /api/employees/{id}/photo</c>.</summary>
public sealed record EmployeeCreateRequest(
    string? EmployeeCode,
    string FirstName,
    string LastName,
    string Gender,
    string WorkEmail,
    string? PhotoUrl,
    int CompanyId,
    int BranchId,
    int DepartmentId,
    int? SectionId,
    int PositionId,
    int JobGradeId,
    int? ManagerId,
    int? ShiftId,
    string EmploymentType,
    DateOnly JoiningDate,
    DateOnly? ProbationEndDate,
    string EmploymentStatus,
    DateOnly DateOfBirth,
    string MaritalStatus,
    string Nationality,
    string NationalId,
    string? PersonalEmail,
    string Phone,
    string? AlternatePhone,
    AddressRequest? Address,
    EmergencyContactRequest? EmergencyContact,
    string? PaymentMethod = null,
    bool? AllowAnyLocation = null) : IEmployeeFields, IPersonalFields
{
    public EmployeeDetails ToDetails() => EmployeeRequestFactory.Details(this);

    public PersonalDetails ToPersonal() => EmployeeRequestFactory.Personal(this);

    public EmploymentStatus ParseStatus() => EmploymentStatusText.Parse(EmploymentStatus.Trim());

    /// <summary>The payment method given, or Bank when none is.</summary>
    public Domain.Payroll.PaymentMethod ParsePaymentMethod() =>
        EmployeeRequestFactory.PaymentMethod(this) ?? Domain.Payroll.PaymentMethod.Bank;
}

/// <summary>PUT body: the employment part only. No status, no exit date (status commands) and no personal data (<c>PUT /personal</c>). <c>photoUrl</c> is accepted but ignored: the current photo is kept (it changes only through <c>/api/employees/{id}/photo</c>).</summary>
public sealed record EmployeeUpdateRequest(
    string? EmployeeCode,
    string FirstName,
    string LastName,
    string Gender,
    string WorkEmail,
    string? PhotoUrl,
    int CompanyId,
    int BranchId,
    int DepartmentId,
    int? SectionId,
    int PositionId,
    int JobGradeId,
    int? ManagerId,
    int? ShiftId,
    string EmploymentType,
    DateOnly JoiningDate,
    DateOnly? ProbationEndDate,
    string? RowVersion,
    string? PaymentMethod = null,
    bool? AllowAnyLocation = null) : IEmployeeFields, IDetailsRequest<EmployeeDetails>, IVersionedRequest
{
    public EmployeeDetails ToDetails() => EmployeeRequestFactory.Details(this);

    /// <summary>The payment method given, or null to keep the current one (older clients do not send it).</summary>
    public Domain.Payroll.PaymentMethod? ParsePaymentMethod() => EmployeeRequestFactory.PaymentMethod(this);
}

/// <summary>PUT /personal body.</summary>
public sealed record EmployeePersonalUpdateRequest(
    DateOnly DateOfBirth,
    string MaritalStatus,
    string Nationality,
    string NationalId,
    string? PersonalEmail,
    string Phone,
    string? AlternatePhone,
    AddressRequest? Address,
    EmergencyContactRequest? EmergencyContact,
    string? RowVersion) : IPersonalFields, IDetailsRequest<PersonalDetails>, IVersionedRequest
{
    public PersonalDetails ToDetails() => EmployeeRequestFactory.Personal(this);
}

/// <summary>PUT /bank-account body. <c>rowVersion</c> is the one of the existing account; it is ignored when the employee has no account yet.</summary>
public sealed record BankAccountUpdateRequest(
    string BankName,
    string? BranchName,
    string AccountName,
    string AccountNumber,
    string? RowVersion)
{
    public BankDetails ToDetails() => new BankDetails(BankName, BranchName, AccountName, AccountNumber).Normalized();
}

/// <param name="WithoutShift">True: only employees without a current shift. False or null: no filter.</param>
public sealed record EmployeeFilter(
    int? DepartmentId = null,
    int? BranchId = null,
    int? ShiftId = null,
    string? EmploymentStatus = null,
    string? EmploymentType = null,
    DateOnly? JoiningFrom = null,
    DateOnly? JoiningTo = null,
    int? CompanyId = null,
    bool? WithoutShift = null);

// ---- Commands (status changes never go through PUT) ----

public sealed record ExitEmployeeCommand(int Id, string? RowVersion, DateOnly? ExitDate, string? Status) : IEntityCommand;

public sealed record ChangeEmployeeStatusCommand(int Id, string? RowVersion, string? Status) : IEntityCommand;

public sealed record ReinstateEmployeeCommand(int Id, string? RowVersion, string? Status) : IEntityCommand;

internal static class EmployeeRequestFactory
{
    public static EmployeeDetails Details(IEmployeeFields fields) => new EmployeeDetails(
        fields.EmployeeCode,
        fields.FirstName,
        fields.LastName,
        GenderText.Parse(fields.Gender.Trim()),
        fields.WorkEmail,
        fields.PhotoUrl,
        fields.CompanyId,
        fields.BranchId,
        fields.DepartmentId,
        fields.SectionId,
        fields.PositionId,
        fields.JobGradeId,
        fields.ManagerId,
        fields.ShiftId,
        EmploymentTypeText.Parse(fields.EmploymentType.Trim()),
        fields.JoiningDate,
        fields.ProbationEndDate).Normalized();

    /// <summary>The payment method given (validated already), or null when the request leaves it out or blank.</summary>
    public static Domain.Payroll.PaymentMethod? PaymentMethod(IEmployeeFields fields) =>
        string.IsNullOrWhiteSpace(fields.PaymentMethod) ? null : PaymentMethodText.Parse(fields.PaymentMethod.Trim());

    public static PersonalDetails Personal(IPersonalFields fields)
    {
        var address = fields.Address!;
        var contact = fields.EmergencyContact!;
        return new PersonalDetails(
            fields.DateOfBirth,
            MaritalStatusText.Parse(fields.MaritalStatus.Trim()),
            fields.Nationality,
            fields.NationalId,
            fields.PersonalEmail,
            fields.Phone,
            fields.AlternatePhone,
            new PostalAddress(address.Line1!, address.Line2, address.City!, address.State, address.PostalCode, address.Country!),
            new EmergencyContact(contact.Name!, EmergencyRelationshipText.Parse(contact.Relationship!.Trim()), contact.Phone!)).Normalized();
    }
}
