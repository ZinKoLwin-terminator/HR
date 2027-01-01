using System.Globalization;
using System.Text;
using Apex.Hrms.Application.Payroll.Payslips;

namespace Apex.Hrms.Infrastructure.Documents;

/// <summary>
/// Writes a payslip as an A4 PDF (one page, more when there are many lines) with the standard Helvetica fonts, without a PDF library.
/// Text outside Latin-1 (for example Myanmar script) cannot be drawn by the standard fonts and is shown as "?". Nothing is stored: the bytes go to the
/// caller only. The page says the figures are a demonstration, as every payslip of this HRMS does. Used by the HRMS API
/// (payroll downloads) and the mobile API (the employee's own payslip).
/// </summary>
public sealed class SimplePdfPayslipRenderer : IPayslipDocumentRenderer
{
    private const int PageWidth = 595;
    private const int PageHeight = 842;
    private const int Left = 50;
    private const int Right = PageWidth - 50;
    private const int Middle = PageWidth / 2;
    private const int LineHeight = 16;
    private const int Top = PageHeight - 50;
    private const int FooterY = 50;

    /// <summary>Nothing but the footer is drawn below this.</summary>
    private const int Bottom = FooterY + 20;

    private static readonly Encoding Latin1 = Encoding.Latin1;

    // The payslip palette (the same colours as the printed payslip screen), as PDF "r g b" operands.
    private static readonly string Ink = Rgb(0x1A1408);
    private static readonly string Muted = Rgb(0x7A6A45);
    private static readonly string Gold = Rgb(0xC79A3B);
    private static readonly string GoldText = Rgb(0x7A5A14);
    private static readonly string Cream = Rgb(0xFAF5E8);
    private static readonly string HeaderFill = Rgb(0xEAD8A6);
    private static readonly string RowLine = Rgb(0xE6D8B0);
    private static readonly string Green = Rgb(0x17683A);
    private static readonly string GreenFill = Rgb(0xE8F3EC);
    private static readonly string Red = Rgb(0xB3261E);
    private static readonly string RedFill = Rgb(0xFBE9E7);

    private static string Rgb(int hex) => string.Create(
        CultureInfo.InvariantCulture,
        $"{((hex >> 16) & 0xFF) / 255.0:0.###} {((hex >> 8) & 0xFF) / 255.0:0.###} {(hex & 0xFF) / 255.0:0.###}");

    public byte[] RenderPdf(PayslipDocumentModel payslip)
    {
        ArgumentNullException.ThrowIfNull(payslip);
        var page = new PageWriter($"Payslip No. {payslip.PayslipNumber}, {payslip.PeriodLabel} (continued)", payslip.Footer);
        var y = Top;

        page.Text(Left, y, 8, bold: false, "SAMPLE PAYSLIP - demonstration figures, not real tax or statutory calculations.", Muted);
        y -= 28;

        page.Text(Left, y, 16, bold: true, payslip.CompanyName.Length > 0 ? payslip.CompanyName : "Payslip", Ink);
        page.TextRight(Right, y, 9, bold: true, "PAYSLIP", GoldText);
        y -= 16;
        if (!string.IsNullOrWhiteSpace(payslip.CompanyAddress))
        {
            page.Text(Left, y, 9, bold: false, payslip.CompanyAddress, Muted);
        }

        page.TextRight(Right, y - 2, 14, bold: true, payslip.PeriodLabel, Ink);
        y -= 18;
        page.TextRight(
            Right,
            y,
            9,
            bold: false,
            $"Pay date {payslip.PayDate.ToString("dd MMM yyyy", CultureInfo.InvariantCulture)}  No. {payslip.PayslipNumber}",
            Muted);
        y -= 10;
        page.Line(Left, y, Right, y, 2, Gold);
        y -= 14;

        // The employee card: three columns, two rows, on a cream panel.
        var details = new[]
        {
            ("Employee", payslip.EmployeeName),
            ("Employee code", payslip.EmployeeCode),
            ("Department", payslip.DepartmentName),
            ("Position", payslip.PositionTitle),
            payslip.IsCash ? ("Payment", "Cash") : ("Bank account", $"{payslip.BankName} {payslip.AccountMasked}".Trim()),
            ("Salary structure", string.IsNullOrWhiteSpace(payslip.SalaryStructureName) ? "-" : payslip.SalaryStructureName),
        };
        page.Fill(Left, y - 64, Right - Left, 64, Cream);
        var column = (Right - Left - 20) / 3;
        for (var index = 0; index < details.Length; index++)
        {
            Detail(page, Left + 10 + (column * (index % 3)), y - 14 - (30 * (index / 3)), details[index]);
        }

        y -= 64 + 14;

        // One table: earnings, gross pay, deductions, total deductions.
        y = page.EnsureRoom(y, 24);
        page.Fill(Left, y - 20, Right - Left, 20, HeaderFill);
        page.Text(Left + 8, y - 14, 8, bold: true, "DESCRIPTION", Ink);
        page.TextRight(Right - 8, y - 14, 8, bold: true, "AMOUNT", Ink);
        y -= 20;
        foreach (var line in payslip.Earnings)
        {
            y = Row(page, y, line.Label, line.Basis, Amount(line.Amount), bold: false, Ink, fill: null);
        }

        y = Row(page, y, "Gross pay", null, Amount(payslip.GrossEarnings), bold: true, Green, GreenFill);
        if (payslip.Deductions.Count > 0)
        {
            foreach (var line in payslip.Deductions)
            {
                y = Row(page, y, line.Label, line.Basis, "- " + Amount(line.Amount), bold: false, Red, fill: null);
            }

            y = Row(page, y, "Total deductions", null, "- " + Amount(payslip.TotalDeductions), bold: true, Red, RedFill);
        }

        // Net pay: a framed box under the table.
        y = page.EnsureRoom(y - 16, 46);
        page.Fill(Left, y - 46, Right - Left, 46, Cream);
        page.Frame(Left, y - 46, Right - Left, 46, 1.5, Gold);
        page.Text(Left + 14, y - 27, 12, bold: true, "Net pay", GoldText);
        page.TextRight(Right - 14, y - 30, 20, bold: true, $"{payslip.CurrencyCode} {Amount(payslip.NetPay)}", Ink);
        y -= 46 + 12;

        // Days paid, unpaid leave and currency, on a cream strip.
        y = page.EnsureRoom(y, 36);
        page.Fill(Left, y - 34, Right - Left, 34, Cream);
        var strip = new[]
        {
            ("Days paid", $"{payslip.PaidDays} / {payslip.PaidDaysOf}"),
            ("Unpaid leave", $"{payslip.UnpaidLeaveDays.ToString("0.#", CultureInfo.InvariantCulture)} day(s)"),
            ("Currency", payslip.CurrencyCode),
        };
        for (var index = 0; index < strip.Length; index++)
        {
            var x = Left + 10 + (column * index);
            page.Text(x, y - 13, 8, bold: false, strip[index].Item1, Muted);
            page.Text(x, y - 26, 10, bold: true, strip[index].Item2, Ink);
        }

        return page.ToPdf();
    }

    private static void Detail(PageWriter page, int x, int y, (string Label, string Value) detail)
    {
        page.Text(x, y, 8, bold: false, detail.Label.ToUpperInvariant(), GoldText);
        page.Text(x, y - 11, 10, bold: true, detail.Value, Ink);
    }

    /// <summary>
    /// One table row at <paramref name="y"/> (its top), with the basis after the label in small grey type, or under it when it does not fit. Returns
    /// the top of the next row.
    /// </summary>
    private static int Row(PageWriter page, int y, string label, string? basis, string amount, bool bold, string color, string? fill)
    {
        var hasBasis = !string.IsNullOrWhiteSpace(basis);
        var labelWidth = (int)Math.Ceiling(label.Length * 10 * (bold ? 0.58 : 0.53));
        var amountLeft = Right - 8 - (int)Math.Ceiling(amount.Length * 10 * (bold ? 0.58 : 0.53));
        var basisX = Left + 8 + labelWidth + 8;
        var inline = hasBasis && basisX + (int)Math.Ceiling(basis!.Length * 8 * 0.53) < amountLeft - 8;
        var height = hasBasis && !inline ? 32 : 20;

        y = page.EnsureRoom(y, height);
        if (fill is not null)
        {
            page.Fill(Left, y - height, Right - Left, height, fill);
        }

        page.Text(Left + 8, y - 14, 10, bold, label, color);
        page.TextRight(Right - 8, y - 14, 10, bold, amount, color);
        if (hasBasis)
        {
            if (inline)
            {
                page.Text(basisX, y - 14, 8, bold: false, basis!, Muted);
            }
            else
            {
                page.Text(Left + 8, y - 25, 8, bold: false, basis!, Muted);
            }
        }

        page.Line(Left, y - height, Right, y - height, 0.5, RowLine);
        return y - height;
    }

    /// <summary>Whole units when there is no fraction, else two decimals, as on the payslip screen.</summary>
    private static string Amount(decimal amount) =>
        amount.ToString(amount == decimal.Truncate(amount) ? "#,##0" : "#,##0.00", CultureInfo.InvariantCulture);

    /// <summary>Builds the content stream of each page and the file around them. Every page ends with the footer.</summary>
    private sealed class PageWriter
    {
        private readonly string continuedTitle;
        private readonly string footer;
        private readonly List<string> finished = [];
        private StringBuilder content = new();

        public PageWriter(string continuedTitle, string footer)
        {
            this.continuedTitle = continuedTitle;
            this.footer = footer;
        }

        /// <summary>Where to draw next: <paramref name="y"/>, or the top of a new page when the next <paramref name="height"/> points would reach the footer.</summary>
        public int EnsureRoom(int y, int height)
        {
            if (y - height >= Bottom)
            {
                return y;
            }

            Finish();
            Text(Left, Top, 9, bold: false, continuedTitle, Muted);
            return Top - 26;
        }

        public void Text(int x, int y, int size, bool bold, string text, string color) =>
            content.Append(CultureInfo.InvariantCulture, $"{color} rg BT /{(bold ? "F2" : "F1")} {size} Tf {x} {y} Td ({Escape(text)}) Tj ET\n");

        public void Fill(int x, int y, int width, int height, string color) =>
            content.Append(CultureInfo.InvariantCulture, $"{color} rg {x} {y} {width} {height} re f\n");

        public void Frame(int x, int y, int width, int height, double lineWidth, string color) =>
            content.Append(CultureInfo.InvariantCulture, $"{color} RG {lineWidth} w {x} {y} {width} {height} re S\n");

        /// <summary>Right-aligned text; the width is an estimate from the average Helvetica glyph width.</summary>
        public void TextRight(int right, int y, int size, bool bold, string text, string color)
        {
            var width = (int)Math.Ceiling(text.Length * size * (bold ? 0.58 : 0.53));
            Text(Math.Max(Left, right - width), y, size, bold, text, color);
        }

        public void Line(int x1, int y1, int x2, int y2, double width, string color) =>
            content.Append(CultureInfo.InvariantCulture, $"{color} RG {width} w {x1} {y1} m {x2} {y2} l S\n");

        private void Finish()
        {
            Text(Left, FooterY, 8, bold: false, footer, Muted);
            finished.Add(content.ToString());
            content = new StringBuilder();
        }

        public byte[] ToPdf()
        {
            Finish();

            // Objects 1 to 4 are shared; each page is two more, the page (5, 7, ...) and its content (6, 8, ...).
            var kids = string.Join(' ', Enumerable.Range(0, finished.Count).Select(index => FormattableString.Invariant($"{5 + (2 * index)} 0 R")));
            var objects = new List<byte[]>
            {
                Ascii("<< /Type /Catalog /Pages 2 0 R >>"),
                Ascii(FormattableString.Invariant($"<< /Type /Pages /Kids [{kids}] /Count {finished.Count} >>")),
                Ascii("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"),
                Ascii("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"),
            };
            foreach (var text in finished)
            {
                var stream = Latin1.GetBytes(text);
                objects.Add(Ascii(FormattableString.Invariant(
                    $"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {PageWidth} {PageHeight}] /Contents {objects.Count + 2} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>")));
                objects.Add([.. Ascii(FormattableString.Invariant($"<< /Length {stream.Length} >>\nstream\n")), .. stream, .. Ascii("\nendstream")]);
            }

            using var output = new MemoryStream();
            Write(output, "%PDF-1.4\n");
            var offsets = new List<long>();
            for (var index = 0; index < objects.Count; index++)
            {
                offsets.Add(output.Position);
                Write(output, FormattableString.Invariant($"{index + 1} 0 obj\n"));
                output.Write(objects[index]);
                Write(output, "\nendobj\n");
            }

            var xref = output.Position;
            Write(output, FormattableString.Invariant($"xref\n0 {objects.Count + 1}\n0000000000 65535 f \n"));
            foreach (var offset in offsets)
            {
                Write(output, FormattableString.Invariant($"{offset:D10} 00000 n \n"));
            }

            Write(output, FormattableString.Invariant($"trailer\n<< /Size {objects.Count + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n"));
            return output.ToArray();
        }

        /// <summary>A PDF string literal: backslash and parentheses escaped, anything the font cannot show replaced by "?".</summary>
        private static string Escape(string text)
        {
            var builder = new StringBuilder(text.Length);
            foreach (var character in text)
            {
                switch (character)
                {
                    case '\\' or '(' or ')':
                        builder.Append('\\').Append(character);
                        break;
                    case < ' ':
                        builder.Append(' ');
                        break;
                    case '•':
                        // The bullets of a masked bank account.
                        builder.Append('*');
                        break;
                    case '×':
                        builder.Append('x');
                        break;
                    case '–' or '—':
                        // The dash of "Overtime – Rest day" and of an unknown name.
                        builder.Append('-');
                        break;
                    case > 'ÿ':
                        builder.Append('?');
                        break;
                    default:
                        builder.Append(character);
                        break;
                }
            }

            return builder.ToString();
        }

        private static byte[] Ascii(string text) => Encoding.ASCII.GetBytes(text);

        private static void Write(Stream output, string text) => output.Write(Encoding.ASCII.GetBytes(text));
    }
}
