using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll.Overtime;

namespace Apex.Hrms.Domain.Payroll;

/// <summary>
/// What a payslip copies from the employee and the organization at processing time, so that later changes do not alter it.
/// <see cref="AccountMasked"/> is the masked bank account (see <see cref="Payslip.MaskAccount"/>): the full number is never copied.
/// Both bank fields are null for a Cash payslip (see <see cref="PayslipPayment"/>); a payslip with both is paid by Bank.
/// </summary>
public sealed record PayslipSnapshot(
    int EmployeeId,
    string EmployeeCode,
    string EmployeeName,
    int DepartmentId,
    string DepartmentName,
    string PositionTitle,
    string CompanyName,
    string? BankName,
    string? AccountMasked,
    string? CompanyAddress = null,
    string? SalaryStructureName = null);

/// <summary>
/// How a payslip is paid, worked out at processing time from the employee's payment method and bank account. A Cash employee is
/// paid in cash, with no bank fields and no warning, even when an account exists. A Bank employee is paid by Bank with the bank
/// name and the masked account when the number can be masked; otherwise in cash with no bank fields and a <see cref="Warning"/>
/// (no account at all, or a number that cannot be masked: someone should add or fix the account). Warnings name the employee by
/// code only and say nothing about the account.
/// </summary>
public sealed record PayslipPayment(PaymentMethod Method, string? BankName, string? AccountMasked, string? Warning = null)
{
    public static PayslipPayment Cash { get; } = new(PaymentMethod.Cash, null, null);

    /// <summary>
    /// The payment of employee <paramref name="employeeCode"/>, whose payment method is <paramref name="method"/>; a null or blank
    /// <paramref name="bankName"/> means no bank account.
    /// </summary>
    public static PayslipPayment Of(string employeeCode, PaymentMethod method, string? bankName, string? accountNumber)
    {
        if (method == PaymentMethod.Cash)
        {
            return Cash;
        }

        if (string.IsNullOrWhiteSpace(bankName))
        {
            return Cash with { Warning = $"{employeeCode}: the payment method is Bank but there is no bank account; the payslip is marked Cash." };
        }

        var masked = Payslip.MaskAccount(accountNumber);
        return masked.IsSuccess
            ? new PayslipPayment(PaymentMethod.Bank, bankName, masked.Value)
            : Cash with { Warning = $"{employeeCode}: the bank account number is not usable; the payslip is marked Cash." };
    }
}

/// <summary>One earning or deduction line of a payslip (pay.PayslipLine), a snapshot of how an amount was worked out.</summary>
public sealed class PayslipLine : Entity
{
    /// <summary>The length of pay.PayslipLine.Basis.</summary>
    public const int MaxBasisLength = 100;

    /// <summary>The place of the note about a split basic salary (see <see cref="Payslip.BasicNote"/>), before the lines of the payslip.</summary>
    internal const short BasicNoteOrder = 0;

    private PayslipLine()
    {
    }

    internal PayslipLine(PayLineType type, short sortOrder, PayLineResult line)
    {
        LineType = type;
        SortOrder = sortOrder;
        Code = line.Code;
        Name = line.Name;
        Amount = line.Amount;
        Basis = line.Basis;
    }

    public int PayslipId { get; private set; }

    public PayLineType LineType { get; private set; }

    public short SortOrder { get; private set; }

    /// <summary>The component code, or OT (overtime), UL (unpaid leave) or FINE-... (fines).</summary>
    public string Code { get; private set; } = string.Empty;

    public string Name { get; private set; } = string.Empty;

    public decimal Amount { get; private set; }

    /// <summary>How the amount was worked out, for example "10% of basic".</summary>
    public string Basis { get; private set; } = string.Empty;
}

/// <summary>
/// One employee's pay for one run (pay.Payslip), read-only once produced: it is created by processing a run and removed
/// only when the run returns to Draft. DEMONSTRATION figures. The payslip carries salary figures, which are personal
/// data, and the masked account number only.
/// </summary>
public sealed class Payslip : Entity
{
    public const string MaskPrefix = "•••• ";

    private readonly List<PayslipLine> lines = [];

    private readonly List<PayslipOvertime> overtime = [];
    private readonly List<FineCharge> fineCharges = [];

    private Payslip()
    {
    }

    public int PayrollRunId { get; private set; }

    public string PeriodName { get; private set; } = string.Empty;

    public int EmployeeId { get; private set; }

    public string EmployeeCode { get; private set; } = string.Empty;

    public string EmployeeName { get; private set; } = string.Empty;

    public int DepartmentId { get; private set; }

    public string DepartmentName { get; private set; } = string.Empty;

    public string PositionTitle { get; private set; } = string.Empty;

    public string CompanyName { get; private set; } = string.Empty;

    /// <summary>Address of the employing company at processing time; null on payslips made before it was copied.</summary>
    public string? CompanyAddress { get; private set; }

    /// <summary>Salary structure of the assignment used; null on payslips made before it was copied.</summary>
    public string? SalaryStructureName { get; private set; }

    /// <summary>Bank (paid by transfer: <see cref="BankName"/> and <see cref="AccountMasked"/> are set) or Cash (both are null).</summary>
    public PaymentMethod PaymentMethod { get; private set; }

    /// <summary>The employee's bank at processing time; null on a Cash payslip.</summary>
    public string? BankName { get; private set; }

    /// <summary>Four bullets, a space and the last four digits of the account number; null on a Cash payslip.</summary>
    public string? AccountMasked { get; private set; }

    /// <summary>Basic after proration for part-month employment.</summary>
    public decimal BasicSalary { get; private set; }

    public decimal GrossSalary { get; private set; }

    public decimal TotalDeductions { get; private set; }

    public decimal NetSalary { get; private set; }

    public int PeriodDays { get; private set; }

    public int DaysEmployed { get; private set; }

    /// <summary>
    /// The days the basic and the Fixed components were paid for (see <see cref="PayResult.PaidDays"/>): the calendar days employed,
    /// or the paid days of the proration rule's fixed month. Null on payslips made before it was copied (read as <see cref="DaysEmployed"/>).
    /// </summary>
    public int? PaidDays { get; private set; }

    /// <summary>What <see cref="PaidDays"/> is out of: the period's days or the rule's fixed days. Null with <see cref="PaidDays"/> (read as <see cref="PeriodDays"/>).</summary>
    public int? PaidDaysOf { get; private set; }

    public int WorkingDays { get; private set; }

    public decimal UnpaidLeaveDays { get; private set; }

    /// <summary>Paid overtime minutes.</summary>
    public int OvertimeMinutes { get; private set; }

    public DateOnly GeneratedOn { get; private set; }

    public DateTime CreatedAtUtc { get; private set; }

    public int? CreatedByUserId { get; private set; }

    /// <summary>What this payslip took of the employee's fines.</summary>
    public IReadOnlyCollection<FineCharge> FineCharges => fineCharges;

    public IReadOnlyCollection<PayslipLine> Lines => lines;

    /// <summary>How each overtime entry was worked out. Saved with the payslip and not loaded with it: the details have their own reads.</summary>
    public IReadOnlyCollection<PayslipOvertime> Overtime => overtime;

    /// <summary>The earning lines, without the note about the basic salary.</summary>
    public IReadOnlyList<PayslipLine> Earnings => [.. LinesOf(PayLineType.Earning).Where(line => line.SortOrder != PayslipLine.BasicNoteOrder)];

    /// <summary>
    /// How the basic salary was split when it changed in the period: "14/31 days × 600000 + 17/31 days × 700000". Kept as an earning
    /// line of amount 0 before the others (the basic itself is <see cref="BasicSalary"/>, not a line); null with one salary.
    /// </summary>
    public string? BasicNote => lines.Find(line => line.LineType == PayLineType.Earning && line.SortOrder == PayslipLine.BasicNoteOrder)?.Basis;

    public IReadOnlyList<PayslipLine> Deductions => LinesOf(PayLineType.Deduction);

    /// <summary>"•••• 4821": four bullets, a space and the last four digits. Fails for a number with fewer than four digits.</summary>
    public static Result<string> MaskAccount(string? accountNumber)
    {
        var digits = accountNumber?.Trim() ?? string.Empty;
        return digits.Length >= 4 && digits[^4..].All(char.IsAsciiDigit)
            ? Result.Success(MaskPrefix + digits[^4..])
            : Result.Failure<string>(AppError.Validation(
                "The bank account number has fewer than four digits.",
                "accountNumber",
                "Enter a valid account number."));
    }

    /// <summary>
    /// Builds the payslip of one employee for <paramref name="run"/> from the calculated pay. It is paid by Bank when the snapshot has a
    /// bank name and a masked account, otherwise in Cash with no bank fields.
    /// </summary>
    public static Payslip Create(
        PayrollRun run,
        PayslipSnapshot snapshot,
        PayResult pay,
        int workingDays,
        PayrollAdjustments adjustments,
        OvertimeResult overtimeResult,
        DateOnly today,
        DateTime nowUtc,
        int? createdByUserId,
        IReadOnlyList<FineCharge>? charges = null)
    {
        var bank = !string.IsNullOrWhiteSpace(snapshot.BankName) && !string.IsNullOrWhiteSpace(snapshot.AccountMasked);
        var payslip = new Payslip
        {
            PayrollRunId = run.Id,
            PeriodName = run.PeriodName,
            EmployeeId = snapshot.EmployeeId,
            EmployeeCode = snapshot.EmployeeCode,
            EmployeeName = snapshot.EmployeeName,
            DepartmentId = snapshot.DepartmentId,
            DepartmentName = snapshot.DepartmentName,
            PositionTitle = snapshot.PositionTitle,
            CompanyName = snapshot.CompanyName,
            CompanyAddress = snapshot.CompanyAddress,
            SalaryStructureName = snapshot.SalaryStructureName,
            PaymentMethod = bank ? PaymentMethod.Bank : PaymentMethod.Cash,
            BankName = bank ? snapshot.BankName : null,
            AccountMasked = bank ? snapshot.AccountMasked : null,
            BasicSalary = pay.Basic,
            GrossSalary = pay.Gross,
            TotalDeductions = pay.TotalDeductions,
            NetSalary = pay.Net,
            PeriodDays = pay.PeriodDays,
            DaysEmployed = pay.DaysEmployed,
            PaidDays = pay.PaidDays,
            PaidDaysOf = pay.PaidDaysOf,
            WorkingDays = workingDays,
            UnpaidLeaveDays = adjustments.UnpaidLeaveDays,
            OvertimeMinutes = overtimeResult.PayableMinutes,
            GeneratedOn = today,
            CreatedAtUtc = nowUtc,
            CreatedByUserId = createdByUserId,
        };
        if (pay.BasicNote is { } note)
        {
            payslip.lines.Add(new PayslipLine(
                PayLineType.Earning,
                PayslipLine.BasicNoteOrder,
                new PayLineResult(PayrollRules.BasicCode, "Basic salary", 0m, note)));
        }

        for (var index = 0; index < pay.Earnings.Count; index++)
        {
            payslip.lines.Add(new PayslipLine(PayLineType.Earning, (short)(index + 1), pay.Earnings[index]));
        }

        for (var index = 0; index < pay.Deductions.Count; index++)
        {
            payslip.lines.Add(new PayslipLine(PayLineType.Deduction, (short)(index + 1), pay.Deductions[index]));
        }

        for (var index = 0; index < overtimeResult.Details.Count; index++)
        {
            payslip.overtime.Add(new PayslipOvertime((short)(index + 1), overtimeResult.Details[index]));
        }

        payslip.fineCharges.AddRange(charges ?? []);
        return payslip;
    }

    /// <summary>"PS-000123": the payslip's reference, from its id (unique and never reused).</summary>
    public static string NumberOf(int id) => $"PS-{id:D6}";

    private List<PayslipLine> LinesOf(PayLineType type) =>
        [.. lines.Where(line => line.LineType == type).OrderBy(line => line.SortOrder)];
}
