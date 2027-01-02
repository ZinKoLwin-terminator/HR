using System.Linq.Expressions;
using System.Text;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Application.Organization;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Activity;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Security;

namespace Apex.Hrms.Application.Settings;

// ---- Contracts ----

/// <summary>
/// One password reset request as the administrator sees it. <c>RequestedIdentifier</c> is what the person typed and
/// <c>IdentifierType</c> is EmployeeCode or Phone. The account fields (<c>UserId</c>, <c>DisplayName</c>, <c>EmployeeCode</c>,
/// <c>Phone</c>) are null when nothing matched. <c>CanReset</c> is true when a new password can be set right now. No password
/// or token is ever part of it.
/// </summary>
public sealed record PasswordResetRequestDto(
    int Id,
    string RequestedIdentifier,
    string IdentifierType,
    int? UserId,
    string? DisplayName,
    string? EmployeeCode,
    string? Phone,
    string Channel,
    string Status,
    DateTime RequestedAtUtc,
    DateTime? ResolvedAtUtc,
    string? ResolvedByName,
    string? Note,
    byte[] RowVersion,
    bool CanReset) : IIdentified;

public sealed record PasswordResetRequestFilter(string? Status = null);

/// <summary>Body of the complete action. The password is hashed at once and never returned, logged or stored.</summary>
public sealed record CompletePasswordResetCommand(int Id, string? NewPassword, string? RowVersion) : IEntityCommand
{
    // The compiler-generated ToString prints every property, which would print the password.
    private bool PrintMembers(StringBuilder builder)
    {
        builder.Append(System.Globalization.CultureInfo.InvariantCulture, $"Id = {Id}");
        return true;
    }
}

public sealed record RejectPasswordResetCommand(int Id, string? Note, string? RowVersion) : IEntityCommand;

/// <summary>Records a password reset request from the sign-in page of the web app or the mobile app (anonymous).</summary>
public interface IPasswordResetRequestIntake
{
    /// <summary>
    /// Validates the text (blank or too long is a Validation failure, whatever the account) and records a Pending request. It
    /// succeeds the same way for an employee code or phone number that matches nobody, several employees, or an account that
    /// cannot sign in, and for a repeated request (one Pending per account, or per typed value when nothing matched).
    /// </summary>
    Task<Result> RequestAsync(string? identifier, PasswordResetChannel channel, CancellationToken cancellationToken);
}

/// <summary>POST body of the complete action. The password is never returned, logged or stored.</summary>
public sealed record CompletePasswordResetBody(string? NewPassword, string? RowVersion)
{
    private bool PrintMembers(StringBuilder builder)
    {
        builder.Append(System.Globalization.CultureInfo.InvariantCulture, $"RowVersion = {RowVersion}");
        return true;
    }
}

/// <summary>POST body of the reject action; the note is optional (at most 300 characters).</summary>
public sealed record RejectPasswordResetBody(string? Note, string? RowVersion);

// ---- Rules shared by the intake and the admin handlers ----

/// <summary>How a typed phone number is matched with the free-format phone of an employee.</summary>
internal static class EmployeePhoneMatch
{
    private const int MinDigits = 6;
    private const int SignificantDigits = 8;

    /// <summary>True for text made of digits and the usual phone punctuation, with at least six digits.</summary>
    public static bool LooksLikePhone(string text) =>
        text.All(c => char.IsAsciiDigit(c) || c is '+' or '-' or ' ' or '(' or ')') && Digits(text).Length >= MinDigits;

    public static string Digits(string text) => new([.. text.Where(char.IsAsciiDigit)]);

    /// <summary>
    /// Employees whose phone equals the number after dropping spaces, dashes, brackets and "+". A number of eight digits or more
    /// is compared by its last eight digits, so "09 555 0001" and "+95 9 555 0001" are the same number.
    /// </summary>
    public static Expression<Func<Employee, bool>> Is(string text)
    {
        var digits = Digits(text);
#pragma warning disable CA1307, CA1310 // EF Core translates these string methods to SQL as they are.
        if (digits.Length >= SignificantDigits)
        {
            var tail = digits[^SignificantDigits..];
            return employee => employee.Phone.Replace(" ", "").Replace("-", "").Replace("(", "").Replace(")", "").Replace("+", "").EndsWith(tail);
        }

        return employee => employee.Phone.Replace(" ", "").Replace("-", "").Replace("(", "").Replace(")", "").Replace("+", "") == digits;
#pragma warning restore CA1307, CA1310
    }

    public static Expression<Func<Employee, bool>> CodeIs(string text)
    {
        var normalized = text.Trim().ToLowerInvariant();
#pragma warning disable CA1304, CA1311, CA1862 // ToLower is the form EF Core translates to SQL LOWER.
        return employee => employee.EmployeeCode.ToLower() == normalized;
#pragma warning restore CA1304, CA1311, CA1862
    }
}

internal static class PasswordResetRules
{
    public const string OwnAccountMessage = "You cannot set a new password for your own account here. Use Change password.";
    public const string NotActiveMessage = "Activate the account before setting a new password.";
    public const string RoleInactiveMessage = "The account's role is inactive. Activate the role before setting a new password.";
    public const string LeaverMessage = "This user's employee has left the company, so no password can be set.";
    public const string NoLoginMessage = "This account has no sign-in to set a password for.";

    /// <summary>Why a password cannot be set for the account, or null when it can (an active account with an active role, a current employee and a sign-in).</summary>
    public static async Task<string?> RefusalAsync(
        AppAccount account,
        IRepository<AppRole> roles,
        IRepository<Employee> employees,
        CancellationToken cancellationToken)
    {
        if (account.Status != AccountStatus.Active)
        {
            return NotActiveMessage;
        }

        if (await roles.FindAsync(account.RoleId, cancellationToken) is not { IsActive: true })
        {
            return RoleInactiveMessage;
        }

        if (account.EmployeeId is { } employeeId
            && await employees.AnyAsync(employee => employee.Id == employeeId && employee.ExitDate != null, cancellationToken))
        {
            return LeaverMessage;
        }

        return account.ExternalSubject is null ? NoLoginMessage : null;
    }
}

// ---- Intake (anonymous) ----

internal sealed class PasswordResetRequestIntake(
    IRepository<PasswordResetRequest> requests,
    IRepository<Employee> employees,
    IRepository<AppAccount> accounts,
    IRepository<AppRole> roles,
    IClock clock,
    IUnitOfWork unitOfWork) : IPasswordResetRequestIntake
{
    public const string EnterIdentifierMessage = "Enter your employee code or phone number.";

    public async Task<Result> RequestAsync(string? identifier, PasswordResetChannel channel, CancellationToken cancellationToken)
    {
        var typed = identifier?.Trim();
        if (string.IsNullOrEmpty(typed))
        {
            return Result.Failure(AppError.Validation(EnterIdentifierMessage, "identifier", EnterIdentifierMessage));
        }

        if (typed.Length > PasswordResetRequest.IdentifierMaxLength)
        {
            var tooLong = $"Enter at most {PasswordResetRequest.IdentifierMaxLength} characters.";
            return Result.Failure(AppError.Validation(tooLong, "identifier", tooLong));
        }

        // The employee code first; when it matches nobody, a phone number (or, for text that is no phone number, an unknown code).
        var type = PasswordResetIdentifierType.EmployeeCode;
        var matches = await employees.ListAsync(EmployeePhoneMatch.CodeIs(typed), cancellationToken);
        if (matches.Count == 0 && EmployeePhoneMatch.LooksLikePhone(typed))
        {
            type = PasswordResetIdentifierType.Phone;
            matches = await employees.ListAsync(EmployeePhoneMatch.Is(typed), cancellationToken);
        }

        var stored = type == PasswordResetIdentifierType.EmployeeCode ? typed.ToUpperInvariant() : typed;
        var accountId = matches.Count == 1 ? await SignInAccountIdAsync(matches[0], cancellationToken) : null;

        var duplicate = accountId is { } id
            ? await requests.AnyAsync(request => request.Status == PasswordResetStatus.Pending && request.AppUserId == id, cancellationToken)
            : await requests.AnyAsync(
                request => request.Status == PasswordResetStatus.Pending
                    && request.AppUserId == null
                    && request.IdentifierType == type
                    && request.RequestedIdentifier == stored,
                cancellationToken);
        if (duplicate)
        {
            return Result.Success();
        }

        requests.Add(PasswordResetRequest.Create(accountId, stored, type, channel, clock.UtcNow.UtcDateTime));
        return await unitOfWork.SaveChangesAsync(cancellationToken);
    }

    /// <summary>The id of the account of a current employee, when that account can sign in.</summary>
    private async Task<int?> SignInAccountIdAsync(Employee employee, CancellationToken cancellationToken)
    {
        if (employee.ExitDate is not null)
        {
            return null;
        }

        var employeeId = employee.Id;
        var found = await accounts.ListAsync(candidate => candidate.EmployeeId == employeeId, cancellationToken);
        var account = found.Count > 0 ? found[0] : null;
        return account is not null && await PasswordResetRules.RefusalAsync(account, roles, employees, cancellationToken) is null
            ? account.Id
            : null;
    }
}

// ---- Admin: list ----

internal sealed class PasswordResetRequestViews(
    IRepository<AppAccount> accounts,
    IRepository<AppRole> roles,
    IRepository<Employee> employees,
    ICurrentUser caller)
{
    public async Task<List<PasswordResetRequestDto>> ToDtosAsync(IReadOnlyCollection<PasswordResetRequest> items, CancellationToken cancellationToken)
    {
        var accountIds = items.SelectMany(item => new[] { item.AppUserId, item.ResolvedByUserId }).OfType<int>().Distinct().ToList();
        var people = accountIds.Count == 0
            ? []
            : (await accounts.ListAsync(account => accountIds.Contains(account.Id), cancellationToken)).ToDictionary(account => account.Id);
        var employeeIds = people.Values.Select(account => account.EmployeeId).OfType<int>().Distinct().ToList();
        var staff = employeeIds.Count == 0
            ? []
            : (await employees.ListAsync(employee => employeeIds.Contains(employee.Id), cancellationToken)).ToDictionary(employee => employee.Id);
        var roleIds = people.Values.Select(account => account.RoleId).Distinct().ToList();
        var activeRoles = roleIds.Count == 0
            ? []
            : (await roles.ListAsync(role => roleIds.Contains(role.Id) && role.Status == RecordStatus.Active, cancellationToken)).Select(role => role.Id).ToHashSet();

        return [.. items.Select(item =>
        {
            var account = item.AppUserId is { } id && people.TryGetValue(id, out var found) ? found : null;
            var employee = account?.EmployeeId is { } employeeId && staff.TryGetValue(employeeId, out var person) ? person : null;
            var resolvedBy = item.ResolvedByUserId is { } by && people.TryGetValue(by, out var resolver) ? resolver.DisplayName : null;
            var canReset = item.Status == PasswordResetStatus.Pending
                && account is { Status: AccountStatus.Active, ExternalSubject: not null }
                && account.Id != caller.UserId
                && activeRoles.Contains(account.RoleId)
                && employee?.ExitDate is null;
            return new PasswordResetRequestDto(
                item.Id,
                item.RequestedIdentifier,
                item.IdentifierType.ToString(),
                account?.Id,
                account?.DisplayName,
                employee?.EmployeeCode,
                employee?.Phone,
                item.Channel.ToString(),
                item.Status.ToString(),
                item.RequestedAtUtc,
                item.ResolvedAtUtc,
                resolvedBy,
                item.Note,
                item.RowVersion,
                canReset);
        })];
    }
}

internal sealed class PasswordResetRequestQueryHandler(
    IRepository<PasswordResetRequest> requests,
    IRepository<AppAccount> accounts,
    IRepository<Employee> employees,
    PasswordResetRequestViews views) : IQueryHandler<PasswordResetRequestDto, PasswordResetRequestFilter>
{
    private static readonly Dictionary<string, Expression<Func<PasswordResetRequest, object>>> SortKeys = new(StringComparer.OrdinalIgnoreCase)
    {
        ["id"] = request => request.Id,
        ["requestedAtUtc"] = request => request.RequestedAtUtc,
        ["resolvedAtUtc"] = request => request.ResolvedAtUtc!,
        ["status"] = request => request.Status,
        ["channel"] = request => request.Channel,
        ["requestedIdentifier"] = request => request.RequestedIdentifier,
    };

    public async Task<Result<PagedResult<PasswordResetRequestDto>>> HandleAsync(PageRequest<PasswordResetRequestFilter> request, CancellationToken cancellationToken)
    {
        if (request.Search is { Length: > Paging.MaxSearchLength })
        {
            var message = $"Search must be at most {Paging.MaxSearchLength} characters.";
            return Result.Failure<PagedResult<PasswordResetRequestDto>>(AppError.Validation(message, "search", message));
        }

        SortCriterion<PasswordResetRequest> sort = new(SortKeys["requestedAtUtc"], Descending: true);
        if (request.Sort is { Active: { Length: > 0 } active, Direction: { Length: > 0 } direction })
        {
            if (!SortKeys.TryGetValue(active, out var key))
            {
                return Result.Failure<PagedResult<PasswordResetRequestDto>>(
                    AppError.Validation($"Cannot sort by \"{active}\".", "sort", "Choose a sortable field."));
            }

            sort = new SortCriterion<PasswordResetRequest>(key, string.Equals(direction, "desc", StringComparison.OrdinalIgnoreCase));
        }

        var predicate = Predicates.Always<PasswordResetRequest>();
        if (FilterPredicates.IsSet(request.Filters.Status))
        {
            if (!Enum.TryParse<PasswordResetStatus>(request.Filters.Status, ignoreCase: false, out var status) || !Enum.IsDefined(status))
            {
                predicate = Predicates.Never<PasswordResetRequest>();
            }
            else
            {
                predicate = predicate.And(item => item.Status == status);
            }
        }

        if (!string.IsNullOrWhiteSpace(request.Search))
        {
            var term = request.Search.Trim();
            var byEmployee = await employees.ListAsync(
                Predicates.ContainsAny<Employee>(term, employee => employee.EmployeeCode, employee => employee.Phone), cancellationToken);
            var employeeIds = byEmployee.Select(employee => employee.Id).ToList();
            var byAccount = await accounts.ListAsync(
                Predicates.ContainsAny<AppAccount>(term, account => account.DisplayName).Or(account => account.EmployeeId != null && employeeIds.Contains(account.EmployeeId.Value)),
                cancellationToken);
            var accountIds = byAccount.Select(account => account.Id).ToList();
            predicate = predicate.And(
                Predicates.ContainsAny<PasswordResetRequest>(term, item => item.RequestedIdentifier)
                    .Or(item => item.AppUserId != null && accountIds.Contains(item.AppUserId.Value)));
        }

        var page = await requests.QueryAsync(
            new EntityQuery<PasswordResetRequest>(predicate, sort, Math.Max(0, request.PageIndex), Paging.ClampPageSize(request.PageSize)),
            cancellationToken);
        var dtos = await views.ToDtosAsync([.. page.Items], cancellationToken);
        return Result.Success(new PagedResult<PasswordResetRequestDto>(dtos, page.Total, page.PageIndex, page.PageSize));
    }
}

// ---- Admin: complete and reject ----

/// <summary>Loads a request for an answer: row version checked, must still be Pending.</summary>
internal sealed class PasswordResetRequestLoader(IRepository<PasswordResetRequest> requests)
{
    public async Task<Result<PasswordResetRequest>> LoadPendingAsync(int id, string? rowVersion, CancellationToken cancellationToken)
    {
        var expected = RowVersionToken.Decode(rowVersion);
        if (expected.IsFailure)
        {
            return Result.Failure<PasswordResetRequest>(expected.Error);
        }

        var request = await requests.FindAsync(id, cancellationToken);
        if (request is null)
        {
            return Result.Failure<PasswordResetRequest>(NotFoundError.For("Password reset request", id));
        }

        if (!request.RowVersion.AsSpan().SequenceEqual(expected.Value))
        {
            return Result.Failure<PasswordResetRequest>(RowVersionToken.Stale);
        }

        if (request.Status != PasswordResetStatus.Pending)
        {
            return Result.Failure<PasswordResetRequest>(AppError.Conflict(PasswordResetRequest.NotPendingMessage));
        }

        requests.ExpectRowVersion(request, expected.Value);
        return Result.Success(request);
    }
}

/// <summary>
/// Sets the new password an administrator typed for the account of a Pending request. The password goes straight to Identity (hashed
/// there), lifts the lockout and ends every open session; it is never stored, returned, logged or written to the activity feed
/// (which names the user by display name only). The identity change and the request update are one transaction.
/// </summary>
internal sealed class CompletePasswordResetHandler(
    PasswordResetRequestLoader loader,
    IRepository<AppAccount> accounts,
    IRepository<AppRole> roles,
    IRepository<Employee> employees,
    ICurrentUser caller,
    IAccountLogins logins,
    IActivityRecorder activity,
    IClock clock,
    IUnitOfWork unitOfWork,
    PasswordResetRequestViews views) : ICommandHandler<CompletePasswordResetCommand, PasswordResetRequestDto>
{
    public async Task<Result<PasswordResetRequestDto>> HandleAsync(CompletePasswordResetCommand command, CancellationToken cancellationToken)
    {
        var fieldErrors = new Dictionary<string, string[]>();
        if (SecurityPolicy.PasswordViolation(command.NewPassword) is { } problem)
        {
            fieldErrors["newPassword"] = [problem];
        }

        if (RowVersionToken.Decode(command.RowVersion) is { IsFailure: true } badVersion)
        {
            return Result.Failure<PasswordResetRequestDto>(badVersion.Error);
        }

        if (fieldErrors.Count > 0)
        {
            return Result.Failure<PasswordResetRequestDto>(AppError.Validation("The password could not be set.", fieldErrors));
        }

        if (caller.UserId is not { } callerId)
        {
            return Result.Failure<PasswordResetRequestDto>(AppError.Unauthorized("Sign in to continue."));
        }

        var loaded = await loader.LoadPendingAsync(command.Id, command.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<PasswordResetRequestDto>(loaded.Error);
        }

        var request = loaded.Value;
        if (request.AppUserId is not { } accountId || await accounts.FindAsync(accountId, cancellationToken) is not { } account)
        {
            return Result.Failure<PasswordResetRequestDto>(AppError.Conflict(PasswordResetRequest.NoAccountMessage));
        }

        if (account.Id == callerId)
        {
            return Result.Failure<PasswordResetRequestDto>(AppError.Conflict(PasswordResetRules.OwnAccountMessage));
        }

        if (await PasswordResetRules.RefusalAsync(account, roles, employees, cancellationToken) is { } refusal)
        {
            return Result.Failure<PasswordResetRequestDto>(AppError.Conflict(refusal));
        }

        var begun = await unitOfWork.BeginTransactionAsync(exclusiveLock: null, cancellationToken);
        if (begun.IsFailure)
        {
            return Result.Failure<PasswordResetRequestDto>(begun.Error);
        }

        await using var transaction = begun.Value;
        var set = await logins.SetPasswordAsync(account.ExternalSubject!, command.NewPassword!, cancellationToken);
        if (set.IsFailure)
        {
            return Result.Failure<PasswordResetRequestDto>(set.Error);
        }

        var completed = request.Complete(callerId, clock.UtcNow.UtcDateTime);
        if (completed.IsFailure)
        {
            return Result.Failure<PasswordResetRequestDto>(completed.Error);
        }

        activity.Record(ActivityCategories.System, $"Password reset for user \"{account.DisplayName}\" completed");
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        if (saved.IsFailure)
        {
            return Result.Failure<PasswordResetRequestDto>(saved.Error);
        }

        await transaction.CommitAsync(cancellationToken);
        return Result.Success((await views.ToDtosAsync([request], cancellationToken))[0]);
    }
}

internal sealed class RejectPasswordResetHandler(
    PasswordResetRequestLoader loader,
    IRepository<AppAccount> accounts,
    ICurrentUser caller,
    IActivityRecorder activity,
    IClock clock,
    IUnitOfWork unitOfWork,
    PasswordResetRequestViews views) : ICommandHandler<RejectPasswordResetCommand, PasswordResetRequestDto>
{
    public async Task<Result<PasswordResetRequestDto>> HandleAsync(RejectPasswordResetCommand command, CancellationToken cancellationToken)
    {
        if (command.Note is { } note && note.Trim().Length > PasswordResetRequest.NoteMaxLength)
        {
            var message = $"The note must be at most {PasswordResetRequest.NoteMaxLength} characters.";
            return Result.Failure<PasswordResetRequestDto>(AppError.Validation(message, "note", message));
        }

        if (caller.UserId is not { } callerId)
        {
            return Result.Failure<PasswordResetRequestDto>(AppError.Unauthorized("Sign in to continue."));
        }

        var loaded = await loader.LoadPendingAsync(command.Id, command.RowVersion, cancellationToken);
        if (loaded.IsFailure)
        {
            return Result.Failure<PasswordResetRequestDto>(loaded.Error);
        }

        var request = loaded.Value;
        var rejected = request.Reject(callerId, clock.UtcNow.UtcDateTime, command.Note);
        if (rejected.IsFailure)
        {
            return Result.Failure<PasswordResetRequestDto>(rejected.Error);
        }

        var account = request.AppUserId is { } id ? await accounts.FindAsync(id, cancellationToken) : null;
        activity.Record(
            ActivityCategories.System,
            account is null ? $"Password reset request {request.Id} rejected" : $"Password reset request for user \"{account.DisplayName}\" rejected");
        var saved = await unitOfWork.SaveChangesAsync(cancellationToken);
        return saved.IsFailure
            ? Result.Failure<PasswordResetRequestDto>(saved.Error)
            : Result.Success((await views.ToDtosAsync([request], cancellationToken))[0]);
    }
}
