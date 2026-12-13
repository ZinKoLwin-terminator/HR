using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Activity;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Organization;
using Apex.Hrms.Mobile.Application.Auth;

namespace Apex.Hrms.Mobile.Application.SelfService;

/// <summary>
/// The caller's own employee record, with the names of the organisation it sits in. Personal data, read for its owner only and
/// never logged.
/// </summary>
internal sealed class MobileProfileReader(IReadModel read, MobileSelf self)
{
    public async Task<MobileProfileDto?> ReadAsync(int employeeId, CancellationToken cancellationToken)
    {
        var employee = await read.FirstOrDefaultAsync(read.Query<Employee>().Where(candidate => candidate.Id == employeeId), cancellationToken);
        if (employee is null)
        {
            return null;
        }

        // Sources held in locals, so the database query inlines them as subqueries.
        var people = read.Query<Employee>();
        var departments = read.Query<Department>();
        var positions = read.Query<Position>();
        var branches = read.Query<Branch>();
        var names = await read.FirstOrDefaultAsync(
            from candidate in people
            where candidate.Id == employeeId
            select new ProfileNames
            {
                Department = departments.Where(department => department.Id == candidate.DepartmentId).Select(department => department.Name).FirstOrDefault(),
                Position = positions.Where(position => position.Id == candidate.PositionId).Select(position => position.Title).FirstOrDefault(),
                Branch = branches.Where(branch => branch.Id == candidate.BranchId).Select(branch => branch.Name).FirstOrDefault(),
                ManagerFirstName = people.Where(manager => manager.Id == candidate.ManagerEmployeeId).Select(manager => manager.FirstName).FirstOrDefault(),
                ManagerLastName = people.Where(manager => manager.Id == candidate.ManagerEmployeeId).Select(manager => manager.LastName).FirstOrDefault(),
            },
            cancellationToken) ?? new ProfileNames();

        var contact = employee.EmergencyContact;
        return new MobileProfileDto(
            self.UserId is { } userId ? MobileIds.Text(userId) : string.Empty,
            employee.EmployeeCode,
            $"{employee.FirstName} {employee.LastName}".Trim(),
            employee.WorkEmail,
            Blank(employee.Phone),
            MobilePhotoUrl.ForSelf(employeeId, employee.PhotoUrl),
            employee.DateOfBirth == default ? null : employee.DateOfBirth,
            GenderText.ToText(employee.Gender),
            Blank(employee.NationalId),
            MaritalStatusText.ToText(employee.MaritalStatus),
            null,
            MobileAddress.Format(employee.Address),
            names.Department,
            names.Position,
            EmploymentTypeText.ToText(employee.EmploymentType),
            names.ManagerFirstName is null ? null : $"{names.ManagerFirstName} {names.ManagerLastName}".Trim(),
            names.Branch,
            employee.JoiningDate,
            employee.ProbationEndDate,
            string.IsNullOrWhiteSpace(contact.Name) && string.IsNullOrWhiteSpace(contact.Phone)
                ? null
                : new MobileEmergencyContactDto(contact.Name, EmergencyRelationshipText.ToText(contact.Relationship), contact.Phone, null, null));
    }

    private static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value;
}

internal sealed class ProfileNames
{
    public string? Department { get; init; }

    public string? Position { get; init; }

    public string? Branch { get; init; }

    public string? ManagerFirstName { get; init; }

    public string? ManagerLastName { get; init; }
}

/// <summary>
/// The postal address on one line, and back. The app edits the address as one text; the HRMS keeps it in parts. A changed text
/// becomes line 1, the second line, state and postal code are cleared, and the city and country stay (they are required). When the
/// text already names the city or the country they are not repeated on the line shown.
/// </summary>
internal static class MobileAddress
{
    public static string? Format(PostalAddress address)
    {
        var line1 = address.Line1?.Trim() ?? string.Empty;
        var parts = new List<string>();
        Add(parts, line1, always: true);
        Add(parts, address.Line2, always: true);
        Add(parts, address.City, always: false, line1);
        var statePostal = string.Join(' ', new[] { address.State, address.PostalCode }.Where(part => !string.IsNullOrWhiteSpace(part)).Select(part => part!.Trim()));
        Add(parts, statePostal, always: false, line1);
        Add(parts, address.Country, always: false, line1);
        return parts.Count == 0 ? null : string.Join(", ", parts);
    }

    public static PostalAddress Replace(PostalAddress current, string text) =>
        Format(current) == text.Trim()
            ? current
            : current with { Line1 = text.Trim(), Line2 = null, State = null, PostalCode = null };

    private static void Add(List<string> parts, string? value, bool always, string line1 = "")
    {
        var trimmed = value?.Trim();
        if (string.IsNullOrEmpty(trimmed) || (!always && line1.Contains(trimmed, StringComparison.OrdinalIgnoreCase)))
        {
            return;
        }

        parts.Add(trimmed);
    }
}

internal sealed class GetMyProfileHandler(MobileSelf self, MobileProfileReader reader) : IUseCase<GetMyProfileQuery, MobileProfileDto>
{
    public async Task<Result<MobileProfileDto>> HandleAsync(GetMyProfileQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobileProfileDto>(own.Error);
        }

        return await reader.ReadAsync(own.Value, cancellationToken) is { } profile
            ? Result.Success(profile)
            : Result.Failure<MobileProfileDto>(MobileIds.NotFound("employee record"));
    }
}

/// <summary>
/// Changes the personal details the employee owns through the HRMS rule for personal data (<see cref="Employee.UpdatePersonal"/>),
/// keeping everything else as stored. Leaves an activity entry, without the new values.
/// </summary>
internal sealed class MobileProfileWriter(
    MobileSelf self,
    IRepository<Employee> employees,
    IUnitOfWork unitOfWork,
    IActivityRecorder activity,
    IClock clock,
    MobileProfileReader reader)
{
    public async Task<Result<MobileProfileDto>> ChangeAsync(
        Func<Employee, PersonalDetails> change,
        string what,
        CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobileProfileDto>(own.Error);
        }

        var employee = await employees.FindAsync(own.Value, cancellationToken);
        if (employee is null)
        {
            return Result.Failure<MobileProfileDto>(MobileIds.NotFound("employee record"));
        }

        if (employee.HasLeft)
        {
            return Result.Failure<MobileProfileDto>(AppError.Conflict("This employee has left; ask HR to change the record."));
        }

        var updated = employee.UpdatePersonal(change(employee), clock.Today);
        if (updated.IsFailure)
        {
            return Result.Failure<MobileProfileDto>(updated.Error);
        }

        activity.Record(ActivityCategories.Employee, $"{employee.EmployeeCode} updated their {what} in the mobile app");
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        if (saved.IsFailure)
        {
            return Result.Failure<MobileProfileDto>(saved.Error);
        }

        return await reader.ReadAsync(own.Value, cancellationToken) is { } profile
            ? Result.Success(profile)
            : Result.Failure<MobileProfileDto>(MobileIds.NotFound("employee record"));
    }

    public static PersonalDetails Current(Employee employee) => new(
        employee.DateOfBirth,
        employee.MaritalStatus,
        employee.Nationality,
        employee.NationalId,
        employee.PersonalEmail,
        employee.Phone,
        employee.AlternatePhone,
        employee.Address,
        employee.EmergencyContact);
}

/// <summary>The employee's own mobile number and address (§7). Employment data stays with HR.</summary>
internal sealed class UpdateMyContactHandler(MobileProfileWriter writer) : IUseCase<UpdateMyContactCommand, MobileProfileDto>
{
    public const int PhoneMaxLength = 30;
    public const int AddressMaxLength = 200;

    public Task<Result<MobileProfileDto>> HandleAsync(UpdateMyContactCommand request, CancellationToken cancellationToken)
    {
        var errors = new Dictionary<string, string[]>();
        if (string.IsNullOrWhiteSpace(request.MobileNumber))
        {
            errors["mobileNumber"] = ["Enter your mobile number."];
        }
        else if (request.MobileNumber.Trim().Length > PhoneMaxLength)
        {
            errors["mobileNumber"] = [$"The mobile number must be at most {PhoneMaxLength} characters."];
        }

        if (request.Address is { } address && (address.Trim().Length == 0 || address.Trim().Length > AddressMaxLength))
        {
            errors["address"] = [$"Enter your address (at most {AddressMaxLength} characters)."];
        }

        if (errors.Count > 0)
        {
            return Task.FromResult(Result.Failure<MobileProfileDto>(AppError.Validation("Your contact details were not saved.", errors)));
        }

        return writer.ChangeAsync(
            employee => MobileProfileWriter.Current(employee) with
            {
                Phone = request.MobileNumber!.Trim(),
                Address = request.Address is { } text ? MobileAddress.Replace(employee.Address, text) : employee.Address,
            },
            "contact details",
            cancellationToken);
    }
}

/// <summary>The emergency contact (§7): name, relationship and phone. An unknown relationship is kept as Other.</summary>
internal sealed class UpdateMyEmergencyContactHandler(MobileProfileWriter writer) : IUseCase<UpdateMyEmergencyContactCommand, MobileProfileDto>
{
    public const int NameMaxLength = 120;
    public const int PhoneMaxLength = 30;

    public Task<Result<MobileProfileDto>> HandleAsync(UpdateMyEmergencyContactCommand request, CancellationToken cancellationToken)
    {
        var errors = new Dictionary<string, string[]>();
        if (string.IsNullOrWhiteSpace(request.Name) || request.Name.Trim().Length > NameMaxLength)
        {
            errors["name"] = [$"Enter the contact's name (at most {NameMaxLength} characters)."];
        }

        if (string.IsNullOrWhiteSpace(request.MobileNumber) || request.MobileNumber.Trim().Length > PhoneMaxLength)
        {
            errors["mobileNumber"] = [$"Enter the contact's mobile number (at most {PhoneMaxLength} characters)."];
        }

        if (errors.Count > 0)
        {
            return Task.FromResult(Result.Failure<MobileProfileDto>(AppError.Validation("The emergency contact was not saved.", errors)));
        }

        var relationship = EmergencyRelationshipText.Map.TryParse(request.Relationship?.Trim(), out var parsed) ? parsed : EmergencyRelationship.Other;
        return writer.ChangeAsync(
            employee => MobileProfileWriter.Current(employee) with
            {
                EmergencyContact = new EmergencyContact(request.Name!.Trim(), relationship, request.MobileNumber!.Trim()),
            },
            "emergency contact",
            cancellationToken);
    }
}
