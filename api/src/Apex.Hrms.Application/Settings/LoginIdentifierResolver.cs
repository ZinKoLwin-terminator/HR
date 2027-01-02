using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Security;

namespace Apex.Hrms.Application.Settings;

/// <summary>
/// Finds the identity user behind a sign-in name that is not an email: an employee code, or a phone number. The password is still
/// checked afterwards by the caller, and a refusal looks the same whether nothing matched or the name was ambiguous.
/// </summary>
public interface ILoginIdentifierResolver
{
    /// <summary>
    /// The identity user id (<c>sec.AppUser.ExternalSubject</c>) of the account of the one employee this employee code or phone
    /// number belongs to, or null when nothing matches, several employees share the phone number, or the employee has no sign-in.
    /// </summary>
    Task<string?> FindIdentitySubjectAsync(string? signInName, CancellationToken cancellationToken);
}

internal sealed class LoginIdentifierResolver(IRepository<Employee> employees, IRepository<AppAccount> accounts) : ILoginIdentifierResolver
{
    private const int MaxLength = 64;

    public async Task<string?> FindIdentitySubjectAsync(string? signInName, CancellationToken cancellationToken)
    {
        var typed = signInName?.Trim();
        if (string.IsNullOrEmpty(typed) || typed.Length > MaxLength)
        {
            return null;
        }

        var matches = await employees.ListAsync(EmployeePhoneMatch.CodeIs(typed), cancellationToken);
        if (matches.Count == 0 && EmployeePhoneMatch.LooksLikePhone(typed))
        {
            matches = await employees.ListAsync(EmployeePhoneMatch.Is(typed), cancellationToken);
        }

        if (matches.Count != 1)
        {
            return null;
        }

        var employeeId = matches[0].Id;
        var found = await accounts.ListAsync(account => account.EmployeeId == employeeId, cancellationToken);
        return found.Count > 0 ? found[0].ExternalSubject : null;
    }
}
