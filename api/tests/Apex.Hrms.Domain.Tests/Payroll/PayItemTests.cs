using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Domain.Tests.Payroll;

/// <summary>
/// Monthly pay items: their own rules, and how the DEMONSTRATION pay calculation adds them (earnings before gross, deductions after
/// unpaid leave, neither prorated). Basic 1000, Housing 10% of basic, Transport fixed 50, Tax 5% and Social 2% of gross. Fictional figures.
/// </summary>
public sealed class PayItemTests
{
    private static SalaryComponent Component(string code, string name, ComponentType type, CalculationMethod calculation, decimal value) =>
        SalaryComponent.Create(new SalaryComponentDetails(code, name, type, calculation, value, null), RecordStatus.Active).Value;

    private static readonly SalaryComponent Housing = Component("HOUSING", "Housing", ComponentType.Earning, CalculationMethod.PercentOfBasic, 10m);
    private static readonly SalaryComponent Transport = Component("TRANSPORT", "Transport", ComponentType.Earning, CalculationMethod.Fixed, 50m);
    private static readonly SalaryComponent Tax = Component("TAX", "Tax", ComponentType.Deduction, CalculationMethod.PercentOfGross, 5m);
    private static readonly SalaryComponent Social = Component("SOCIAL", "Social", ComponentType.Deduction, CalculationMethod.PercentOfGross, 2m);

    // The value of an item's component is never used: only its type, code and name.
    private static readonly SalaryComponent Bonus = WithId(Component("BONUS", "Bonus", ComponentType.Earning, CalculationMethod.Fixed, 9999m), 11);
    private static readonly SalaryComponent DiffPlus = WithId(Component("DIFF-PLUS", "Difference +", ComponentType.Earning, CalculationMethod.PercentOfBasic, 50m), 12);
    private static readonly SalaryComponent Advance = WithId(Component("ADVANCE", "Advance recovery", ComponentType.Deduction, CalculationMethod.Fixed, 1m), 13);

    private static readonly IReadOnlyDictionary<int, SalaryComponent> ById = new Dictionary<int, SalaryComponent>
    {
        [Bonus.Id] = Bonus,
        [DiffPlus.Id] = DiffPlus,
        [Advance.Id] = Advance,
    };

    private static SalaryComponent WithId(SalaryComponent component, int id)
    {
        typeof(Entity).GetProperty(nameof(Entity.Id))!.SetValue(component, id);
        return component;
    }

    private static PayItemDetails Details(decimal amount = 200m, int month = 11, int componentId = 11, string? note = "Project bonus", int employeeId = 7, int year = 2026) =>
        new(employeeId, year, month, componentId, amount, note);

    private static PayItem Item(int componentId, decimal amount, int id)
    {
        var item = PayItem.Create(Details(amount, componentId: componentId)).Value;
        typeof(Entity).GetProperty(nameof(Entity.Id))!.SetValue(item, id);
        return item;
    }

    private static PayInput November(
        IReadOnlyList<PayLineResult>? earnings = null,
        IReadOnlyList<PayLineResult>? deductions = null,
        DateOnly? joined = null,
        decimal unpaidLeaveDays = 0m) => new(
        1000m,
        [Housing, Transport, Tax, Social],
        new DateOnly(2026, 11, 1),
        new DateOnly(2026, 11, 30),
        joined ?? new DateOnly(2020, 1, 1),
        null,
        WorkingDays: 20,
        unpaidLeaveDays,
        [],
        earnings,
        deductions);

    [Fact]
    public void An_item_is_created_with_a_trimmed_note_and_a_blank_note_becomes_null()
    {
        var item = PayItem.Create(Details(note: "  Project bonus  ")).Value;
        var blank = PayItem.Create(Details(note: "   ")).Value;

        Assert.Equal((7, 2026, 11, 11, 200m, "Project bonus"), (item.EmployeeId, item.Year, item.Month, item.SalaryComponentId, item.Amount, item.Note));
        Assert.Null(blank.Note);
        Assert.Equal(new DateOnly(2026, 11, 1), item.MonthStart);
    }

    [Theory]
    [InlineData("0", 11, 2026, "amount")]
    [InlineData("-5", 11, 2026, "amount")]
    [InlineData("1000000000.01", 11, 2026, "amount")]
    [InlineData("10.555", 11, 2026, "amount")]
    [InlineData("100", 0, 2026, "month")]
    [InlineData("100", 13, 2026, "month")]
    [InlineData("100", 11, 1899, "year")]
    [InlineData("100", 11, 2101, "year")]
    public void Bad_values_are_refused_on_their_field(string amount, int month, int year, string field)
    {
        var result = PayItem.Create(Details(decimal.Parse(amount, System.Globalization.CultureInfo.InvariantCulture), month, year: year));

        Assert.True(result.IsFailure);
        Assert.Equal(ErrorType.Validation, result.Error.Type);
        Assert.Contains(field, result.Error.FieldErrors!.Keys);
    }

    [Fact]
    public void The_largest_amount_and_a_note_of_the_full_length_are_accepted_and_a_longer_note_is_not()
    {
        Assert.True(PayItem.Create(Details(PayItem.MaxAmount, note: new string('n', PayItem.NoteMaxLength))).IsSuccess);

        var result = PayItem.Create(Details(note: new string('n', PayItem.NoteMaxLength + 1)));

        Assert.Contains("note", result.Error.FieldErrors!.Keys);
    }

    [Fact]
    public void An_update_changes_the_month_component_amount_and_note_but_never_the_employee()
    {
        var item = PayItem.Create(Details()).Value;

        Assert.True(item.Update(Details(350m, 12, 13, null)).IsSuccess);
        var moved = item.Update(Details(employeeId: 8));

        Assert.Equal((12, 13, 350m, (string?)null), (item.Month, item.SalaryComponentId, item.Amount, item.Note));
        Assert.Equal("The employee of a pay item cannot be changed.", moved.Error.Message);
        Assert.Equal(7, item.EmployeeId);
    }

    [Fact]
    public void An_invalid_update_changes_nothing()
    {
        var item = PayItem.Create(Details()).Value;

        Assert.True(item.Update(Details(amount: 0m, month: 5)).IsFailure);

        Assert.Equal((11, 200m), (item.Month, item.Amount));
    }

    [Fact]
    public void Item_lines_take_the_code_and_name_of_the_component_and_never_the_note()
    {
        var (earnings, deductions) = PayItemLines.Split([Item(Advance.Id, 120m, 3), Item(Bonus.Id, 200m, 1), Item(DiffPlus.Id, 30m, 2)], ById);

        Assert.Equal([("BONUS", "Bonus", 200m, "Monthly item"), ("DIFF-PLUS", "Difference +", 30m, "Monthly item")], earnings.Select(line => (line.Code, line.Name, line.Amount, line.Basis)));
        Assert.Equal([("ADVANCE", "Advance recovery", 120m, "Monthly item")], deductions.Select(line => (line.Code, line.Name, line.Amount, line.Basis)));
        Assert.DoesNotContain(earnings.Concat(deductions), line => line.Basis.Contains("Project", StringComparison.Ordinal));
    }

    [Fact]
    public void An_item_of_an_unknown_component_gives_no_line()
    {
        var (earnings, deductions) = PayItemLines.Split([Item(99, 200m, 1)], ById);

        Assert.Empty(earnings);
        Assert.Empty(deductions);
    }

    [Fact]
    public void Earning_items_come_after_overtime_and_raise_gross_and_the_percent_of_gross_deductions()
    {
        var pay = PayCalculator.Calculate(November(
            earnings: [new PayLineResult("BONUS", "Bonus", 200m, PayItemLines.Basis)],
            deductions: [new PayLineResult("ADVANCE", "Advance recovery", 100m, PayItemLines.Basis)]))!;

        Assert.Equal(["HOUSING", "TRANSPORT", "BONUS"], pay.Earnings.Select(line => line.Code));
        Assert.Equal(1350m, pay.Gross);
        Assert.Equal([("TAX", 67.5m), ("SOCIAL", 27m), ("ADVANCE", 100m)], pay.Deductions.Select(line => (line.Code, line.Amount)));
        Assert.Equal((194.5m, 1155.5m), (pay.TotalDeductions, pay.Net));
    }

    [Fact]
    public void Items_are_not_prorated_for_a_joiner()
    {
        // Joined 16 Nov: 15 of 30 days, so basic 500, Housing 50 and Transport 25; the items stay whole.
        var pay = PayCalculator.Calculate(November(
            earnings: [new PayLineResult("BONUS", "Bonus", 200m, PayItemLines.Basis)],
            deductions: [new PayLineResult("ADVANCE", "Advance recovery", 100m, PayItemLines.Basis)],
            joined: new DateOnly(2026, 11, 16)))!;

        Assert.Equal((500m, 775m), (pay.Basic, pay.Gross));
        Assert.Equal(200m, pay.Earnings.Single(line => line.Code == "BONUS").Amount);
        Assert.Equal(100m, pay.Deductions.Single(line => line.Code == "ADVANCE").Amount);
        Assert.Equal((154.25m, 620.75m), (pay.TotalDeductions, pay.Net));
    }

    [Fact]
    public void Deduction_items_follow_the_unpaid_leave_line()
    {
        var pay = PayCalculator.Calculate(November(
            deductions: [new PayLineResult("ADVANCE", "Advance recovery", 100m, PayItemLines.Basis)],
            unpaidLeaveDays: 2m))!;

        Assert.Equal(["TAX", "SOCIAL", "UL", "ADVANCE"], pay.Deductions.Select(line => line.Code));
    }

    [Fact]
    public void Without_items_the_pay_is_unchanged()
    {
        var pay = PayCalculator.Calculate(November())!;

        Assert.Equal((1150m, 80.5m, 1069.5m), (pay.Gross, pay.TotalDeductions, pay.Net));
    }

    [Fact]
    public void Item_deductions_shrink_the_room_left_for_fines_and_item_earnings_widen_it()
    {
        var plain = PayCalculator.Calculate(November())!;
        var withDeduction = PayCalculator.Calculate(November(deductions: [new PayLineResult("ADVANCE", "Advance recovery", 300m, PayItemLines.Basis)]))!;
        var withEarning = PayCalculator.Calculate(November(earnings: [new PayLineResult("BONUS", "Bonus", 200m, PayItemLines.Basis)]))!;

        // Without a limit: gross minus the other deductions (the room).
        Assert.Equal(LateFineRules.Room(plain), LateFineRules.Limit(plain, null));
        Assert.Equal(LateFineRules.Room(plain) - 300m, LateFineRules.Limit(withDeduction, null));
        // An earning widens it (less the percent-of-gross deductions it raises).
        Assert.True(LateFineRules.Limit(withEarning, null) > LateFineRules.Room(plain));
        // With a limit of 50% of basic (500), the cap applies once the room is wider.
        Assert.Equal(500m, LateFineRules.Limit(withEarning, 50m));
    }

    [Fact]
    public void Item_deductions_are_not_capped_and_can_take_net_below_zero()
    {
        var pay = PayCalculator.Calculate(November(deductions: [new PayLineResult("ADVANCE", "Advance recovery", 1500m, PayItemLines.Basis)]))!;

        Assert.Equal((1580.5m, -430.5m), (pay.TotalDeductions, pay.Net));
    }
}
