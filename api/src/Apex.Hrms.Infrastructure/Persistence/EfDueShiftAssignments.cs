using System.Data;
using System.Data.Common;
using System.Globalization;
using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Activity;
using Apex.Hrms.Domain.Activity;
using Apex.Hrms.Domain.Employees;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace Apex.Hrms.Infrastructure.Persistence;

/// <summary>
/// Applies the due shift moves in one parameterised T-SQL batch inside one transaction (XACT_ABORT, so any error rolls all of
/// it back). A due move of an employee who has left (Resigned or Terminated, as <see cref="EmploymentStatusText.HasLeft"/>
/// defines it) is deleted, never applied. The other due rows are marked applied (OUTPUT collects them) and their shifts are
/// copied to hr.Employee, attributed to the user who last scheduled the move (the row's ModifiedByUserId: rescheduling changes
/// the row in place). A rotation row copies the shift of the pattern's first working step (decision D3: a representative shift,
/// never refreshed daily); a removal copies NULL. An employee whose shift already matches is left alone, so an open employee form
/// is not made stale for nothing. When anything was applied, one app.ActivityLog entry naming the employees by code is written
/// in the same transaction, as the system (no user id, actor "System"), because one run can apply moves scheduled by several users.
/// None of this is a change tracker save, so the audit interceptor is not involved.
/// </summary>
internal sealed class EfDueShiftAssignments(HrmsDbContext context) : IDueShiftAssignments
{
    private const string BatchTemplate = """
        SET XACT_ABORT ON;
        SET NOCOUNT ON;
        DECLARE @all TABLE ([EmployeeId] int NOT NULL, [EffectiveFrom] date NOT NULL, [ShiftId] int NULL, [RotationPatternId] int NULL, [UserId] int NULL);
        DECLARE @due TABLE ([EmployeeId] int NOT NULL PRIMARY KEY, [ShiftId] int NULL, [RotationPatternId] int NULL, [UserId] int NULL);

        DELETE s
        FROM [att].[EmployeeShiftAssignment] AS s
        INNER JOIN [hr].[Employee] AS e ON e.[Id] = s.[EmployeeId]
        WHERE s.[AppliedOn] IS NULL AND s.[EffectiveFrom] <= @today AND e.[EmploymentStatus] IN (@leftStatuses);

        UPDATE [att].[EmployeeShiftAssignment]
        SET [AppliedOn] = @today, [ModifiedAtUtc] = @now
        OUTPUT inserted.[EmployeeId], inserted.[EffectiveFrom], inserted.[ShiftId], inserted.[RotationPatternId], inserted.[ModifiedByUserId]
            INTO @all ([EmployeeId], [EffectiveFrom], [ShiftId], [RotationPatternId], [UserId])
        WHERE [AppliedOn] IS NULL AND [EffectiveFrom] <= @today;

        -- An employee can have several scheduled moves due at once (a later run after downtime): the latest start date wins.
        INSERT INTO @due ([EmployeeId], [ShiftId], [RotationPatternId], [UserId])
        SELECT [EmployeeId], [ShiftId], [RotationPatternId], [UserId]
        FROM (SELECT a.*, ROW_NUMBER() OVER (PARTITION BY a.[EmployeeId] ORDER BY a.[EffectiveFrom] DESC) AS rn FROM @all AS a) AS x
        WHERE x.rn = 1;

        UPDATE e
        SET e.[ShiftId] = t.[ShiftId], e.[ModifiedAtUtc] = @now, e.[ModifiedByUserId] = d.[UserId]
        FROM [hr].[Employee] AS e
        INNER JOIN @due AS d ON d.[EmployeeId] = e.[Id]
        CROSS APPLY (SELECT COALESCE(d.[ShiftId], (SELECT TOP (1) st.[ShiftId]
                                                   FROM [att].[RotationPatternStep] AS st
                                                   WHERE st.[RotationPatternId] = d.[RotationPatternId] AND st.[ShiftId] IS NOT NULL
                                                   ORDER BY st.[Sequence])) AS [ShiftId]) AS t
        WHERE e.[ShiftId] <> t.[ShiftId]
           OR (e.[ShiftId] IS NULL AND t.[ShiftId] IS NOT NULL)
           OR (e.[ShiftId] IS NOT NULL AND t.[ShiftId] IS NULL);

        SELECT e.[EmployeeCode]
        FROM @due AS d
        INNER JOIN [hr].[Employee] AS e ON e.[Id] = d.[EmployeeId]
        ORDER BY e.[EmployeeCode];
        """;

    private const string InsertActivity = """
        INSERT INTO [app].[ActivityLog] ([Category], [Message], [ActorUserId], [ActorName], [OccurredAtUtc])
        VALUES (@category, @message, NULL, @actorName, @now);
        """;

    private const string SystemActor = "System";

    /// <summary>The employment statuses of an employee who has left, in their stored text.</summary>
    private static readonly string[] LeftStatuses =
        [.. Enum.GetValues<EmploymentStatus>().Where(status => status.HasLeft()).Select(EmploymentStatusText.ToText)];

    private static readonly string[] LeftParameterNames =
        [.. LeftStatuses.Select((_, index) => "@left" + index.ToString(CultureInfo.InvariantCulture))];

    private static readonly string Batch = BatchTemplate.Replace("@leftStatuses", string.Join(", ", LeftParameterNames), StringComparison.Ordinal);

    public async Task<int> ApplyAsync(DateOnly today, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using var transaction = await context.Database.BeginTransactionAsync(cancellationToken);
        var codes = await ApplyDueAsync(transaction.GetDbTransaction(), today, now, cancellationToken);
        if (codes.Count > 0)
        {
            var entry = ActivityLogEntry.Record(
                ActivityCategories.Attendance,
                ActivityMessages.ShiftMovesApplied(codes),
                null,
                SystemActor,
                now.UtcDateTime);
            await context.Database.ExecuteSqlRawAsync(
                InsertActivity,
                [
                    new SqlParameter("@category", SqlDbType.VarChar, 30) { Value = entry.Value.Category },
                    new SqlParameter("@message", SqlDbType.NVarChar, ActivityLogEntry.MessageMaxLength) { Value = entry.Value.Message },
                    new SqlParameter("@actorName", SqlDbType.NVarChar, ActivityLogEntry.ActorNameMaxLength) { Value = entry.Value.ActorName },
                    new SqlParameter("@now", SqlDbType.DateTime2) { Scale = 3, Value = entry.Value.OccurredAtUtc },
                ],
                cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);
        return codes.Count;
    }

    /// <summary>Runs the batch on the connection of the open transaction and returns the codes of the employees whose move was applied.</summary>
    private async Task<List<string>> ApplyDueAsync(DbTransaction transaction, DateOnly today, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using var command = context.Database.GetDbConnection().CreateCommand();
        command.Transaction = transaction;
        command.CommandText = Batch;
        command.Parameters.Add(new SqlParameter("@today", SqlDbType.Date) { Value = today.ToDateTime(TimeOnly.MinValue) });
        command.Parameters.Add(new SqlParameter("@now", SqlDbType.DateTime2) { Scale = 3, Value = now.UtcDateTime });
        for (var index = 0; index < LeftStatuses.Length; index++)
        {
            command.Parameters.Add(new SqlParameter(LeftParameterNames[index], SqlDbType.VarChar, 30) { Value = LeftStatuses[index] });
        }

        var codes = new List<string>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            codes.Add(reader.GetString(0));
        }

        return codes;
    }
}
