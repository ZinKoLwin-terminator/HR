using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Performance;

namespace Apex.Hrms.Domain.Organization;

/// <summary>
/// The rules of a company logo: the same as an employee photo (<see cref="EmployeePhoto"/>). A PNG or JPEG picture recognised by its
/// CONTENT, at most 1 MB and 4096 x 4096 pixels. The client's file name plays no part: the logo is stored under a server key.
/// </summary>
public static class CompanyLogo
{
    public const long MaxBytes = EmployeePhoto.MaxBytes;

    public const string TooLargeMessage = EmployeePhoto.TooLargeMessage;

    /// <summary>What the logo is (PNG or JPEG), or a Validation error on <c>file</c>.</summary>
    public static Result<EvidenceKind> Inspect(byte[] content) => EmployeePhoto.Inspect(content);

    /// <summary>The content type a stored logo is served with, or null when it breaks a rule.</summary>
    public static string? ContentTypeOf(byte[] content) => EmployeePhoto.ContentTypeOf(content);
}
