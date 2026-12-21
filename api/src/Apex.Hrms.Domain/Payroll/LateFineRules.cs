using System.Globalization;

namespace Apex.Hrms.Domain.Payroll;

/// <summary>A late day of an employee.</summary>
public sealed record LateDay(DateOnly Date, int LateMinutes);

/// <summary>What a fine can be worked out from: the full-month basic salary in force on the late day and the working days of the period.</summary>
public sealed record FineRate(decimal BasicSalary, int WorkingDays);

/// <summary>
/// The late-fine arithmetic (the twin of late-fine.ts in the frontend). DEMONSTRATION rules: no jurisdiction has signed them off.
/// </summary>
public static class LateFineRules
{
    /// <summary>
    /// Deductions above this share of gross get a warning on the run, so the approver checks the payslip. Not a limit: fines
    /// may take what is left of the pay (see <see cref="Room"/>), staff fines up to the rule's own limit.
    /// </summary>
    public const decimal WarningDeductionPercent = 50m;

    /// <summary>The working hours of a day for pro-rata fines (overtime policies keep their own).</summary>
    public const int HoursPerWorkingDay = 8;

    /// <summary>The fine of one late day, before free days and the limit. <paramref name="tiers"/> are in starting order.</summary>
    public static (decimal Amount, string Rule) ForDay(IReadOnlyList<FinePolicyTierDetails> tiers, int lateMinutes, FineRate rate)
    {
        var index = -1;
        for (var i = 0; i < tiers.Count; i++)
        {
            if (lateMinutes >= tiers[i].FromMinutes)
            {
                index = i;
            }
        }

        if (index < 0)
        {
            return (0m, "No tier");
        }

        var tier = tiers[index];
        var range = index + 1 < tiers.Count
            ? $"{tier.FromMinutes}–{tiers[index + 1].FromMinutes - 1} min"
            : $"{tier.FromMinutes}+ min";
        var daily = rate.WorkingDays > 0 ? rate.BasicSalary / rate.WorkingDays : 0m;
        var value = Text(tier.Value);
        switch (tier.Method)
        {
            case LateFineMethod.Fixed:
                return (PayrollRules.Round2(tier.Value), $"{range}: {value}");
            case LateFineMethod.PerMinute:
                return (PayrollRules.Round2(tier.Value * lateMinutes), $"{range}: {lateMinutes} min × {value}");
            case LateFineMethod.PercentOfDailyRate:
                return (PayrollRules.Round2(daily * tier.Value / 100m), $"{range}: {value}% of daily pay {Text(PayrollRules.Round2(daily))}");
            default:
                var minutesPerDay = HoursPerWorkingDay * 60;
                return (
                    PayrollRules.Round2(daily * lateMinutes / minutesPerDay),
                    $"{range}: {lateMinutes} min × {Text(PayrollRules.Round2(daily / minutesPerDay))}");
        }
    }

    /// <summary>
    /// What fines of every kind together may still take: what is left of the gross after the other deductions, so a fine
    /// never makes net pay negative. Attendance (late) fines have no other limit.
    /// </summary>
    public static decimal Room(PayResult pay) =>
        PayrollRules.Round2(Math.Max(0m, pay.Gross - pay.TotalDeductions));

    /// <summary>
    /// The most a payslip can take of staff (manual) fines: the monthly cap on its basic pay, and never more than
    /// <see cref="Room"/>. Attendance (late) fines do not count toward the cap.
    /// </summary>
    public static decimal Limit(PayResult pay, decimal? capPercent)
    {
        var cap = capPercent is { } percent ? pay.Basic * percent / 100m : decimal.MaxValue;
        return PayrollRules.Round2(Math.Max(0m, Math.Min(cap, Room(pay))));
    }

    private static string Text(decimal value) => value.ToString("#,0.##", CultureInfo.InvariantCulture);
}
