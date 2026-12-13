using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Infrastructure.Documents;

namespace Apex.Hrms.Infrastructure.Tests;

/// <summary>The payslip PDF: what is drawn where, and that the file around it is sound. Fictional figures; the content is not compressed, so it can be read.</summary>
public sealed partial class PayslipPdfTests
{
    private const int FooterY = 50;
    private const string Footer = "Sample payslip footer";

    private static PayslipDocumentLine[] Lines(int count, string label = "Overtime – Rest day") =>
        [.. Enumerable.Range(1, count).Select(index => new PayslipDocumentLine($"{label} {index}", "2.5 h × 5113.64 × 1.5", 100m + index))];

    private static string Render(int earnings, int deductions = 2, bool cash = false) => Encoding.Latin1.GetString(new SimplePdfPayslipRenderer().RenderPdf(new PayslipDocumentModel(
        "Test Company",
        "12 Test Street",
        "PS-000123",
        "EMP001",
        "Test Person",
        "—",
        "Tester",
        "Staff",
        "November 2026",
        new DateOnly(2026, 11, 30),
        "MMK",
        cash ? null : "Sample Bank",
        cash ? null : "•••• 7890",
        30,
        30,
        0m,
        Lines(earnings),
        Lines(deductions, "Tax"),
        1000m,
        100m,
        900m,
        Footer,
        cash ? "Cash" : "Bank")));

    private static List<(int Y, string Text)> Texts(string pdf) =>
        [.. TextPattern().Matches(pdf).Select(match => (int.Parse(match.Groups["y"].Value, CultureInfo.InvariantCulture), match.Groups["text"].Value))];

    private static int PageCount(string pdf) => Regex.Count(pdf, "/Type /Page /Parent");

    [Fact]
    public void Dashes_bullets_and_the_times_sign_are_drawn_as_characters_the_font_has()
    {
        var texts = Texts(Render(1)).Select(item => item.Text).ToList();

        Assert.Contains("Overtime - Rest day 1", texts);
        Assert.Contains("2.5 h x 5113.64 x 1.5", texts);
        Assert.Contains("-", texts); // the unknown department
        Assert.Contains("Sample Bank **** 7890", texts);
        Assert.DoesNotContain(texts, text => text.Contains('?', StringComparison.Ordinal));
    }

    [Fact]
    public void A_cash_payslip_shows_payment_cash_instead_of_a_bank_account()
    {
        var texts = Texts(Render(1, cash: true)).Select(item => item.Text).ToList();

        Assert.Contains("PAYMENT", texts);
        Assert.Contains("Cash", texts);
        Assert.DoesNotContain("BANK ACCOUNT", texts);
        Assert.DoesNotContain(texts, text => text.Contains("****", StringComparison.Ordinal));
    }

    [Fact]
    public void A_usual_payslip_is_one_page()
    {
        var pdf = Render(6, 4);

        Assert.Equal(1, PageCount(pdf));
        Assert.DoesNotContain("(continued)", pdf, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(25, 2)]
    [InlineData(13, 12)]
    [InlineData(2, 25)]
    [InlineData(60, 40)]
    public void With_many_lines_nothing_is_drawn_below_the_footer_and_every_line_is_there_once(int earnings, int deductions)
    {
        var pdf = Render(earnings, deductions);
        var texts = Texts(pdf);

        Assert.True(PageCount(pdf) > 1);
        Assert.All(texts, item => Assert.True(item.Y >= FooterY, $"{item.Text} at {item.Y}"));
        Assert.All(texts.Where(item => item.Text != Footer), item => Assert.True(item.Y >= FooterY + 20, $"{item.Text} at {item.Y}"));
        Assert.All(LinePattern().Matches(pdf), match => Assert.True(int.Parse(match.Groups["y"].Value, CultureInfo.InvariantCulture) > FooterY));
        Assert.Equal(PageCount(pdf), texts.Count(item => item.Text == Footer));
        Assert.Equal(PageCount(pdf) - 1, texts.Count(item => item.Text.EndsWith("\\(continued\\)", StringComparison.Ordinal)));
        Assert.All(Enumerable.Range(1, earnings), index => Assert.Single(texts, item => item.Text == $"Overtime - Rest day {index}"));
        Assert.All(Enumerable.Range(1, deductions), index => Assert.Single(texts, item => item.Text == $"Tax {index}"));
        Assert.Single(texts, item => item.Text == "Gross pay");
        Assert.Single(texts, item => item.Text == "Total deductions");
        Assert.Single(texts, item => item.Text == "Net pay");
    }

    [Theory]
    [InlineData(0)]
    [InlineData(25)]
    public void The_file_names_its_pages_and_the_offset_of_every_object(int earnings)
    {
        var pdf = Render(earnings);

        Assert.Contains($"/Count {PageCount(pdf)} >>", pdf, StringComparison.Ordinal);
        var xref = int.Parse(Regex.Match(pdf, @"startxref\n(\d+)\n").Groups[1].Value, CultureInfo.InvariantCulture);
        Assert.StartsWith("xref\n", pdf[xref..], StringComparison.Ordinal);
        var offsets = OffsetPattern().Matches(pdf[xref..]).Select(match => int.Parse(match.Groups[1].Value, CultureInfo.InvariantCulture)).ToList();
        Assert.Equal(4 + (2 * PageCount(pdf)), offsets.Count);
        Assert.All(offsets.Index(), item => Assert.StartsWith($"{item.Index + 1} 0 obj\n", pdf[item.Item..], StringComparison.Ordinal));
        foreach (Match page in PagePattern().Matches(pdf))
        {
            var content = int.Parse(page.Groups["content"].Value, CultureInfo.InvariantCulture);
            var stream = Regex.Match(pdf[offsets[content - 1]..], @"^\d+ 0 obj\n<< /Length (\d+) >>\nstream\n(.*?)\nendstream", RegexOptions.Singleline);
            Assert.Equal(stream.Groups[1].Value, stream.Groups[2].Length.ToString(CultureInfo.InvariantCulture));
        }
    }

    [GeneratedRegex(@"BT /F\d \d+ Tf -?\d+ (?<y>-?\d+) Td \((?<text>(?:\\.|[^\\)])*)\) Tj")]
    private static partial Regex TextPattern();

    [GeneratedRegex(@"-?\d+ (?<y>-?\d+) m -?\d+ -?\d+ l S")]
    private static partial Regex LinePattern();

    [GeneratedRegex(@"(\d{10}) 00000 n ")]
    private static partial Regex OffsetPattern();

    [GeneratedRegex(@"/Contents (?<content>\d+) 0 R")]
    private static partial Regex PagePattern();
}
