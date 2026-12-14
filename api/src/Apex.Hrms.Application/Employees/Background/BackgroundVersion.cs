using System.Buffers.Binary;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;

namespace Apex.Hrms.Application.Employees.Background;

/// <summary>
/// The one concurrency token of an employee's background, as the API shows it: base64 of 12 bytes, the highest row version
/// among the employee's rows in the three tables (8 bytes, as SQL Server stores it) followed by the number of rows (4 bytes,
/// big-endian). Any insert or update raises the highest row version and any delete lowers the count, so every change moves it.
/// Null while the employee has no rows.
/// </summary>
public static class BackgroundVersion
{
    public const string Field = "version";

    private const int RowVersionLength = 8;
    private const int Length = RowVersionLength + sizeof(int);

    /// <summary>The token of these rows, or null when there are none.</summary>
    public static string? Of(EmployeeBackgroundRows rows)
    {
        ArgumentNullException.ThrowIfNull(rows);
        if (rows.Count == 0)
        {
            return null;
        }

        var highest = new byte[RowVersionLength];
        foreach (var row in rows.All)
        {
            var version = row.RowVersion.AsSpan();
            if (version.Length == RowVersionLength && version.SequenceCompareTo(highest) > 0)
            {
                version.CopyTo(highest);
            }
        }

        var token = new byte[Length];
        highest.CopyTo(token, 0);
        BinaryPrimitives.WriteInt32BigEndian(token.AsSpan(RowVersionLength), rows.Count);
        return Convert.ToBase64String(token);
    }

    /// <summary>True when the text is a token this API could have issued (12 bytes of base64); null is not.</summary>
    public static bool IsWellFormed(string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return false;
        }

        var buffer = new byte[Length + 1];
        return Convert.TryFromBase64String(text.Trim(), buffer, out var written) && written == Length;
    }

    /// <summary>
    /// Succeeds when the token the client sent is the current one; otherwise the stale-record Conflict. <c>null</c> is current
    /// only while the employee has no rows (the first save needs no token, like a first bank account).
    /// </summary>
    public static Result Check(string? sent, EmployeeBackgroundRows current)
    {
        var expected = Of(current);
        var matches = string.IsNullOrWhiteSpace(sent)
            ? expected is null
            : expected is not null && string.Equals(sent.Trim(), expected, StringComparison.Ordinal);
        return matches ? Result.Success() : Result.Failure(UseCases.RowVersionToken.Stale);
    }
}
