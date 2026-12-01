using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Payroll.Overtime;

/// <summary>
/// How an approved overtime entry of a payslip was worked out (pay.PayslipOvertime), a snapshot: one row per kind of day and
/// tier, one for a night premium, or one <see cref="OvertimeRowKind.None"/> row when nothing is paid, so that the entry counts as
/// handled. <see cref="EntryRow"/> numbers the rows of an entry from 1: the unique key on it keeps an entry on one payslip.
/// </summary>
public sealed class PayslipOvertime : Entity
{
    public const int NoteMaxLength = 200;

    /// <summary>The largest amount of a row the table holds (decimal(18,4)).</summary>
    public const decimal MaxAmount = 99_999_999_999_999.9999m;

    private PayslipOvertime()
    {
    }

    internal PayslipOvertime(short sortOrder, OvertimeDetail detail)
    {
        SortOrder = sortOrder;
        OvertimeRecordId = detail.RecordId;
        OvertimePolicyId = detail.PolicyId;
        EntryRow = detail.EntryRow;
        Date = detail.Date;
        Kind = detail.Kind;
        DayType = detail.DayType;
        ApprovedMinutes = detail.ApprovedMinutes;
        Minutes = detail.Minutes;
        RateType = detail.RateType;
        RateValue = detail.RateValue;
        HourlyRate = detail.HourlyRate;
        Amount = detail.Amount;
        Note = detail.Note;
    }

    public int PayslipId { get; private set; }

    public int OvertimeRecordId { get; private set; }

    public int OvertimePolicyId { get; private set; }

    public short SortOrder { get; private set; }

    /// <summary>1 to n within the entry.</summary>
    public short EntryRow { get; private set; }

    public DateOnly Date { get; private set; }

    public OvertimeRowKind Kind { get; private set; }

    public OvertimeDayType DayType { get; private set; }

    /// <summary>Minutes of the request, repeated on every row of the entry.</summary>
    public int ApprovedMinutes { get; private set; }

    /// <summary>Paid minutes of this row. Night premium rows repeat minutes already counted by an Overtime row.</summary>
    public int Minutes { get; private set; }

    public OvertimeRateType? RateType { get; private set; }

    public decimal? RateValue { get; private set; }

    public decimal? HourlyRate { get; private set; }

    /// <summary>Before rounding to money: the payslip line rounds the sum of its rows.</summary>
    public decimal Amount { get; private set; }

    /// <summary>Why fewer minutes were paid than approved.</summary>
    public string? Note { get; private set; }
}
