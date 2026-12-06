using Microsoft.Data.SqlClient;

namespace Apex.Hrms.IntegrationTests.Support;

/// <summary>
/// The payroll part of the cleanup. Components and structures carry the tag in their code and salary assignments and payslips belong to
/// tagged employees, like the other rows. A payroll run has no code: the tests create theirs in the reserved test year
/// <see cref="PayrollTestYear"/>, long before any real period, and that year is what the cleanup and the leftover check look for.
/// The pay triggers lock an approved run, its payslips, lines and warnings, and make a paid run final, so a test that approved or paid
/// a run could never be cleaned up through the API. When such a run exists, the cleanup disables the pay triggers for the time
/// of its own tagged deletes (in this throwaway test database only, and always enabling them again, even when a delete fails).
/// </summary>
internal static partial class TestRows
{
    /// <summary>The year of every payroll run the tests create (months 1 to 12). No real period is anywhere near it.</summary>
    public const int PayrollTestYear = 1999;

    private static readonly string[] PayTriggers =
    [
        "pay.TR_PayslipOvertime_PaidRunIsFinal ON pay.PayslipOvertime",
        "pay.TR_PayrollRun_PaidIsFinal ON pay.PayrollRun",
        "pay.TR_Payslip_PaidRunIsFinal ON pay.Payslip",
        "pay.TR_PayslipLine_PaidRunIsFinal ON pay.PayslipLine",
        "pay.TR_PayrollRunWarning_PaidRunIsFinal ON pay.PayrollRunWarning",
        "pay.TR_FineCharge_PaidRunIsFinal ON pay.FineCharge",
        "pay.TR_PayItem_PaidRunIsFinal ON pay.PayItem",
    ];

    // Pay items belong to a tagged employee or a tagged component.
    private const string TaggedPayItems =
        $"EmployeeId IN ({TaggedEmployees}) OR SalaryComponentId IN (SELECT Id FROM pay.SalaryComponent WHERE Code LIKE @pattern)";

    // An attendance bonus rule belongs to a test through its company or its component (its tiers and excluded grades go with it).
    private const string TaggedBonusPolicies =
        "CompanyId IN (SELECT Id FROM org.Company WHERE Code LIKE @pattern) OR SalaryComponentId IN (SELECT Id FROM pay.SalaryComponent WHERE Code LIKE @pattern)";

    // An absence deduction rule belongs to a test through its company.
    private const string TaggedAbsencePolicies = "CompanyId IN (SELECT Id FROM org.Company WHERE Code LIKE @pattern)";

    // A proration rule belongs to a test through its company.
    private const string TaggedProrationPolicies = "CompanyId IN (SELECT Id FROM org.Company WHERE Code LIKE @pattern)";

    private const string TaggedRuns =
        "SELECT Id FROM pay.PayrollRun WHERE [Year] = @year OR Id IN (SELECT PayrollRunId FROM pay.Payslip WHERE EmployeeId IN (SELECT Id FROM hr.Employee WHERE LOWER(WorkEmail) LIKE LOWER(@pattern)))";

    private const string TaggedPayslips =
        $"SELECT Id FROM pay.Payslip WHERE EmployeeId IN ({TaggedEmployees}) OR PayrollRunId IN ({TaggedRuns})";

    // A policy belongs to a test through its company or job grade (an employment type alone would reach other tests).
    private const string TaggedPolicies =
        "SELECT Id FROM pay.OvertimePolicy WHERE Name LIKE @pattern OR CompanyId IN (SELECT Id FROM org.Company WHERE Code LIKE @pattern) OR JobGradeId IN (SELECT Id FROM org.JobGrade WHERE Code LIKE @pattern)";

    // The rows point at the payslip, the overtime entry (deleted later, with the attendance of the employees) and the policy, and
    // neither of the last two cascades: every row that points at a tagged one goes before all of them.
    private const string TaggedPayslipOvertime =
        $"PayslipId IN ({TaggedPayslips}) OR OvertimeRecordId IN (SELECT Id FROM att.OvertimeRecord WHERE EmployeeId IN ({TaggedEmployees})) OR OvertimePolicyId IN ({TaggedPolicies})";

    /// <summary>
    /// Child to parent, before the employees, structures and components they point at. The history tables of the temporal ones (runs,
    /// assignments, overtime policies, their rates and components) keep their rows: SQL Server owns them.
    /// </summary>
    private static async Task DeletePayrollAsync(SqlConnection connection, string pattern)
    {
        var locked = await ScalarAsync(
            connection,
            pattern,
            $"SELECT COUNT(*) FROM pay.PayrollRun WHERE Status IN ('Approved', 'Paid') AND Id IN ({TaggedRuns})");
        try
        {
            if (locked > 0)
            {
                await SetPayTriggersAsync(connection, enable: false);
            }

            await ExecuteWithYearAsync(connection, pattern, $"DELETE FROM pay.PayslipOvertime WHERE {TaggedPayslipOvertime}");
            await ExecuteWithYearAsync(connection, pattern, $"DELETE FROM pay.FineCharge WHERE PayslipId IN ({TaggedPayslips})");
            await ExecuteWithYearAsync(connection, pattern, $"DELETE FROM pay.PayslipLine WHERE PayslipId IN ({TaggedPayslips})");
            await ExecuteWithYearAsync(connection, pattern, $"DELETE FROM pay.Payslip WHERE Id IN ({TaggedPayslips})");
            await ExecuteWithYearAsync(connection, pattern, $"DELETE FROM pay.PayrollRunWarning WHERE PayrollRunId IN ({TaggedRuns})");
            await ExecuteWithYearAsync(connection, pattern, $"DELETE FROM pay.PayrollRun WHERE Id IN ({TaggedRuns})");

            // The items of an approved or paid month are locked too.
            await ExecuteAsync(connection, pattern, $"DELETE FROM pay.PayItem WHERE {TaggedPayItems}");
        }
        finally
        {
            if (locked > 0)
            {
                await SetPayTriggersAsync(connection, enable: true);
            }
        }

        await ExecuteAsync(connection, pattern, $"DELETE FROM pay.Fine WHERE EmployeeId IN ({TaggedEmployees})");
        await ExecuteAsync(connection, pattern, "DELETE FROM pay.FineType WHERE Code LIKE @pattern");
        await ExecuteAsync(connection, pattern, "DELETE FROM pay.FinePolicy WHERE CompanyId IN (SELECT Id FROM org.Company WHERE Code LIKE @pattern)");
        await ExecuteAsync(connection, pattern, $"DELETE FROM pay.AttendanceBonusPolicy WHERE {TaggedBonusPolicies}");
        await ExecuteAsync(connection, pattern, $"DELETE FROM pay.AbsenceDeductionPolicy WHERE {TaggedAbsencePolicies}");
        await ExecuteAsync(connection, pattern, $"DELETE FROM pay.ProrationPolicy WHERE {TaggedProrationPolicies}");
        await ExecuteAsync(connection, pattern, "DELETE FROM pay.AttendanceBonusPolicyExcludedGrade WHERE JobGradeId IN (SELECT Id FROM org.JobGrade WHERE Code LIKE @pattern)");
        await ExecuteAsync(
            connection,
            pattern,
            $"DELETE FROM pay.OvertimePolicyComponent WHERE OvertimePolicyId IN ({TaggedPolicies}) OR SalaryComponentId IN (SELECT Id FROM pay.SalaryComponent WHERE Code LIKE @pattern)");
        await ExecuteAsync(connection, pattern, $"DELETE FROM pay.OvertimePolicyRate WHERE OvertimePolicyId IN ({TaggedPolicies})");
        await ExecuteAsync(connection, pattern, $"DELETE FROM pay.OvertimePolicy WHERE Id IN ({TaggedPolicies})");
        await ExecuteAsync(
            connection,
            pattern,
            $"DELETE FROM pay.SalaryAssignment WHERE EmployeeId IN ({TaggedEmployees}) OR SalaryStructureId IN (SELECT Id FROM pay.SalaryStructure WHERE Code LIKE @pattern)");
        await ExecuteAsync(
            connection,
            pattern,
            "DELETE FROM pay.SalaryStructureComponent WHERE SalaryStructureId IN (SELECT Id FROM pay.SalaryStructure WHERE Code LIKE @pattern) OR SalaryComponentId IN (SELECT Id FROM pay.SalaryComponent WHERE Code LIKE @pattern)");
        await ExecuteAsync(connection, pattern, "DELETE FROM pay.SalaryStructure WHERE Code LIKE @pattern");
        await ExecuteAsync(connection, pattern, "DELETE FROM pay.SalaryComponent WHERE Code LIKE @pattern");
    }

    private static async Task CountPayrollInto(Dictionary<string, int> counts, SqlConnection connection, string pattern)
    {
        await CountWithYearInto(counts, connection, "pay.PayrollRun", "[Year] = @year", pattern);
        await CountWithYearInto(counts, connection, "pay.Payslip", $"EmployeeId IN ({TaggedEmployees}) OR PayrollRunId IN ({TaggedRuns})", pattern);
        await CountWithYearInto(counts, connection, "pay.PayslipOvertime", TaggedPayslipOvertime, pattern);
        await CountInto(counts, connection, "pay.OvertimePolicy", $"Id IN ({TaggedPolicies})", pattern);
        await CountInto(counts, connection, "pay.OvertimePolicyComponent", $"OvertimePolicyId IN ({TaggedPolicies}) OR SalaryComponentId IN (SELECT Id FROM pay.SalaryComponent WHERE Code LIKE @pattern)", pattern);
        await CountInto(counts, connection, "pay.SalaryAssignment", $"EmployeeId IN ({TaggedEmployees})", pattern);
        await CountInto(counts, connection, "pay.PayItem", TaggedPayItems, pattern);
        await CountInto(counts, connection, "pay.AttendanceBonusPolicy", TaggedBonusPolicies, pattern);
        await CountInto(counts, connection, "pay.AbsenceDeductionPolicy", TaggedAbsencePolicies, pattern);
        await CountInto(counts, connection, "pay.ProrationPolicy", TaggedProrationPolicies, pattern);
        await CountInto(counts, connection, "pay.SalaryStructure", "Code LIKE @pattern", pattern);
        await CountInto(counts, connection, "pay.SalaryComponent", "Code LIKE @pattern", pattern);
    }

    /// <summary>How many of the pay triggers are disabled; the fixture requires 0 before and after a run.</summary>
    public static async Task<int> DisabledPayTriggersAsync()
    {
        await using var connection = new SqlConnection(SqlServerEnvironment.ConnectionString);
        await connection.OpenAsync();
        await using var command = new SqlCommand(
            "SELECT COUNT(*) FROM sys.triggers WHERE is_disabled = 1 AND OBJECT_SCHEMA_NAME(parent_id) IN ('pay', 'grv')",
            connection);
        return (int)(await command.ExecuteScalarAsync())!;
    }

    private static async Task SetPayTriggersAsync(SqlConnection connection, bool enable)
    {
        foreach (var trigger in PayTriggers)
        {
            await using var command = new SqlCommand($"{(enable ? "ENABLE" : "DISABLE")} TRIGGER {trigger}", connection);
            await command.ExecuteNonQueryAsync();
        }
    }

    private static async Task<int> ScalarAsync(SqlConnection connection, string pattern, string sql)
    {
        await using var command = new SqlCommand(sql, connection);
        command.Parameters.AddWithValue("@pattern", pattern);
        command.Parameters.AddWithValue("@year", PayrollTestYear);
        return (int)(await command.ExecuteScalarAsync())!;
    }

    private static async Task ExecuteWithYearAsync(SqlConnection connection, string pattern, string sql)
    {
        await using var command = new SqlCommand(sql, connection);
        command.Parameters.AddWithValue("@pattern", pattern);
        command.Parameters.AddWithValue("@year", PayrollTestYear);
        await command.ExecuteNonQueryAsync();
    }

    private static async Task CountWithYearInto(Dictionary<string, int> counts, SqlConnection connection, string table, string condition, string pattern)
    {
        await using var command = new SqlCommand($"SELECT COUNT(*) FROM {table} WHERE {condition}", connection);
        command.Parameters.AddWithValue("@pattern", pattern);
        command.Parameters.AddWithValue("@year", PayrollTestYear);
        var count = (int)(await command.ExecuteScalarAsync())!;
        if (count != 0)
        {
            counts[table] = count;
        }
    }
}
