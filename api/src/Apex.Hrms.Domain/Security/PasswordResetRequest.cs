using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Security;

/// <summary>Where a password reset request was made.</summary>
public enum PasswordResetChannel
{
    Web,
    Mobile,
}

/// <summary>What the requester typed: an employee code or a phone number.</summary>
public enum PasswordResetIdentifierType
{
    EmployeeCode,
    Phone,
}

/// <summary>A request is Pending until an administrator completes (sets a new password) or rejects it.</summary>
public enum PasswordResetStatus
{
    Pending,
    Completed,
    Rejected,
}

/// <summary>
/// A "forgot password" request that an administrator answers by setting a new password (sec.PasswordResetRequest). It holds no
/// password and no token. <see cref="AppUserId"/> is set only when the typed employee code or phone number matched exactly one
/// employee with an account that can sign in, so an unknown or ambiguous value is recorded too (the requester is told nothing
/// either way) but can only be rejected.
/// </summary>
public sealed class PasswordResetRequest : Entity
{
    public const int IdentifierMaxLength = 25;
    public const int NoteMaxLength = 300;

    public const string NotPendingMessage = "This password reset request has already been answered.";
    public const string NoAccountMessage = "No account matched this request, so no password can be set.";

    private PasswordResetRequest()
    {
    }

    public int? AppUserId { get; private set; }

    public string RequestedIdentifier { get; private set; } = string.Empty;

    public PasswordResetIdentifierType IdentifierType { get; private set; }

    public PasswordResetChannel Channel { get; private set; }

    public PasswordResetStatus Status { get; private set; }

    public DateTime RequestedAtUtc { get; private set; }

    public DateTime? ResolvedAtUtc { get; private set; }

    public int? ResolvedByUserId { get; private set; }

    public string? Note { get; private set; }

    /// <summary>SQL Server rowversion; changes on every update.</summary>
    public byte[] RowVersion { get; private set; } = [];

    public static PasswordResetRequest Create(
        int? appUserId,
        string requestedIdentifier,
        PasswordResetIdentifierType identifierType,
        PasswordResetChannel channel,
        DateTime nowUtc)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(requestedIdentifier);
        var identifier = requestedIdentifier.Trim();
        ArgumentOutOfRangeException.ThrowIfGreaterThan(identifier.Length, IdentifierMaxLength);
        return new PasswordResetRequest
        {
            AppUserId = appUserId,
            RequestedIdentifier = identifier,
            IdentifierType = identifierType,
            Channel = channel,
            Status = PasswordResetStatus.Pending,
            RequestedAtUtc = DateTime.SpecifyKind(nowUtc, DateTimeKind.Utc),
        };
    }

    /// <summary>The administrator set a new password for the matched account.</summary>
    public Result Complete(int resolvedByUserId, DateTime nowUtc)
    {
        if (Status != PasswordResetStatus.Pending)
        {
            return Result.Failure(AppError.Conflict(NotPendingMessage));
        }

        if (AppUserId is null)
        {
            return Result.Failure(AppError.Conflict(NoAccountMessage));
        }

        Resolve(PasswordResetStatus.Completed, resolvedByUserId, nowUtc, note: null);
        return Result.Success();
    }

    public Result Reject(int resolvedByUserId, DateTime nowUtc, string? note)
    {
        if (Status != PasswordResetStatus.Pending)
        {
            return Result.Failure(AppError.Conflict(NotPendingMessage));
        }

        Resolve(PasswordResetStatus.Rejected, resolvedByUserId, nowUtc, string.IsNullOrWhiteSpace(note) ? null : note.Trim());
        return Result.Success();
    }

    private void Resolve(PasswordResetStatus status, int resolvedByUserId, DateTime nowUtc, string? note)
    {
        Status = status;
        ResolvedByUserId = resolvedByUserId;
        ResolvedAtUtc = DateTime.SpecifyKind(nowUtc, DateTimeKind.Utc);
        Note = note;
    }
}
