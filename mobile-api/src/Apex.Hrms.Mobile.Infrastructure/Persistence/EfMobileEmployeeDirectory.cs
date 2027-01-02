using Apex.Hrms.Mobile.Application.Abstractions;
using Microsoft.EntityFrameworkCore;

namespace Apex.Hrms.Mobile.Infrastructure.Persistence;

/// <summary>Reads the employee side of sign-in: the account linked to an employee code, and the work identity for the app header.</summary>
internal sealed class EfMobileEmployeeDirectory(MobileDbContext context) : IMobileEmployeeDirectory
{
    private const int MinPhoneDigits = 6;
    private const int SignificantPhoneDigits = 8;

    public Task<string?> FindIdentityUserIdByEmployeeCodeAsync(string employeeCode, CancellationToken cancellationToken) =>
        (from employee in context.Employees.AsNoTracking()
         where employee.EmployeeCode == employeeCode
         join account in context.Accounts.AsNoTracking() on (int?)employee.Id equals account.EmployeeId
         select account.ExternalSubject).FirstOrDefaultAsync(cancellationToken);

    public async Task<string?> FindIdentityUserIdByPhoneAsync(string phone, CancellationToken cancellationToken)
    {
        var digits = new string([.. phone.Where(char.IsAsciiDigit)]);
        if (phone.Length > 40 || phone.Any(c => !char.IsAsciiDigit(c) && c is not ('+' or '-' or ' ' or '(' or ')')) || digits.Length < MinPhoneDigits)
        {
            return null;
        }

        // The same comparison as the web sign-in: punctuation dropped, a long number compared by its last eight digits.
#pragma warning disable CA1307, CA1310 // EF Core translates these string methods to SQL as they are.
        var matches = digits.Length >= SignificantPhoneDigits
            ? context.Employees.AsNoTracking().Where(employee => employee.Phone.Replace(" ", "").Replace("-", "").Replace("(", "").Replace(")", "").Replace("+", "").EndsWith(digits.Substring(digits.Length - SignificantPhoneDigits)))
            : context.Employees.AsNoTracking().Where(employee => employee.Phone.Replace(" ", "").Replace("-", "").Replace("(", "").Replace(")", "").Replace("+", "") == digits);
#pragma warning restore CA1307, CA1310

        var ids = await matches.Select(employee => employee.Id).Take(2).ToListAsync(cancellationToken);
        if (ids.Count != 1)
        {
            return null;
        }

        var employeeId = ids[0];
        return await context.Accounts.AsNoTracking()
            .Where(account => account.EmployeeId == employeeId)
            .Select(account => account.ExternalSubject)
            .FirstOrDefaultAsync(cancellationToken);
    }

    public Task<MobileEmployeeProfile?> FindProfileAsync(int employeeId, CancellationToken cancellationToken) =>
        (from employee in context.Employees.AsNoTracking()
         where employee.Id == employeeId
         select new MobileEmployeeProfile(
             employee.EmployeeCode,
             employee.FirstName + " " + employee.LastName,
             context.Departments.Where(department => department.Id == employee.DepartmentId).Select(department => department.Name).FirstOrDefault(),
             context.Positions.Where(position => position.Id == employee.PositionId).Select(position => position.Title).FirstOrDefault(),
             employee.PhotoUrl)).SingleOrDefaultAsync(cancellationToken);
}
