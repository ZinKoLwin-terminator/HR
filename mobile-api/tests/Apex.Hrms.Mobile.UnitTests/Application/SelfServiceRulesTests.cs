using System.Text;
using Apex.Hrms.Application.Notifications;
using Apex.Hrms.Domain.Attendance;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Leave;
using Apex.Hrms.Mobile.Application.SelfService;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Infrastructure.Documents;

namespace Apex.Hrms.Mobile.UnitTests.Application;

/// <summary>The rules that shape the HRMS records into the app's contract, without a database.</summary>
public sealed class SelfServiceRulesTests
{
    [Theory]
    [InlineData(AttendanceStatus.Present, "Present")]
    [InlineData(AttendanceStatus.Late, "Present")]
    [InlineData(AttendanceStatus.HalfDay, "HalfDay")]
    [InlineData(AttendanceStatus.OnLeave, "OnLeave")]
    [InlineData(AttendanceStatus.Holiday, "Holiday")]
    [InlineData(AttendanceStatus.Weekend, "WeeklyOff")]
    [InlineData(AttendanceStatus.Absent, "Absent")]
    public void Attendance_statuses_use_the_names_of_the_app(AttendanceStatus status, string expected) =>
        Assert.Equal(expected, MobileAttendanceReader.StatusText(status));

    [Theory]
    [InlineData(LeaveStatus.Submitted, "Pending")]
    [InlineData(LeaveStatus.Approved, "Approved")]
    [InlineData(LeaveStatus.Rejected, "Rejected")]
    [InlineData(LeaveStatus.Cancelled, "Cancelled")]
    public void A_submitted_leave_request_is_pending_in_the_app(LeaveStatus status, string expected) =>
        Assert.Equal(expected, MobileLeaveReader.StatusText(status));

    [Theory]
    [InlineData("Pending", LeaveStatus.Submitted)]
    [InlineData("approved", LeaveStatus.Approved)]
    [InlineData("Canceled", LeaveStatus.Cancelled)]
    public void The_status_filter_of_the_app_is_understood(string text, LeaveStatus expected)
    {
        Assert.True(MobileLeaveReader.TryParseStatus(text, out var status));
        Assert.Equal(expected, status);
    }

    [Fact]
    public void A_draft_is_not_a_status_the_app_can_filter_on() =>
        Assert.False(MobileLeaveReader.TryParseStatus("Draft", out _));

    [Fact]
    public void Leave_files_become_the_document_names_of_the_application()
    {
        var names = LeaveFiles.DocumentName([new LeaveAttachmentInfo("C:\\scans\\medical.pdf", 1200), new LeaveAttachmentInfo("photo.JPG", 500)]);

        Assert.True(names.IsSuccess);
        Assert.Equal("medical.pdf; photo.JPG", names.Value);
    }

    [Fact]
    public void No_leave_file_means_no_document_name()
    {
        var names = LeaveFiles.DocumentName([]);

        Assert.True(names.IsSuccess);
        Assert.Null(names.Value);
    }

    [Theory]
    [InlineData("virus.exe", 100)]
    [InlineData("big.pdf", (5 * 1024 * 1024) + 1)]
    [InlineData("empty.pdf", 0)]
    public void A_leave_file_of_the_wrong_type_or_size_is_refused(string name, long size) =>
        Assert.True(LeaveFiles.DocumentName([new LeaveAttachmentInfo(name, size)]).IsFailure);

    [Fact]
    public void More_than_five_leave_files_are_refused() =>
        Assert.True(LeaveFiles.DocumentName([.. Enumerable.Range(1, 6).Select(index => new LeaveAttachmentInfo($"scan{index}.png", 10))]).IsFailure);

    [Fact]
    public void The_address_is_one_line_without_repeating_the_city_or_country()
    {
        var address = new PostalAddress("No. 24, Bo Aung Kyaw St", null, "Yangon", null, "11181", "Myanmar");

        Assert.Equal("No. 24, Bo Aung Kyaw St, Yangon, 11181, Myanmar", MobileAddress.Format(address));
        Assert.Equal("No. 24, Yangon, Myanmar", MobileAddress.Format(address with { Line1 = "No. 24, Yangon, Myanmar", PostalCode = null }));
    }

    [Fact]
    public void An_unchanged_address_text_keeps_the_stored_parts()
    {
        var address = new PostalAddress("No. 24, Bo Aung Kyaw St", "Kyauktada", "Yangon", "Yangon Region", "11181", "Myanmar");

        Assert.Same(address, MobileAddress.Replace(address, MobileAddress.Format(address)!));
    }

    [Fact]
    public void A_changed_address_text_becomes_line_one_and_keeps_the_city_and_country()
    {
        var address = new PostalAddress("Old street", "Old area", "Yangon", "Yangon Region", "11181", "Myanmar");

        var replaced = MobileAddress.Replace(address, "  No. 7, New Street, Yangon  ");

        Assert.Equal(new PostalAddress("No. 7, New Street, Yangon", null, "Yangon", null, null, "Myanmar"), replaced);
        Assert.Equal("No. 7, New Street, Yangon, Myanmar", MobileAddress.Format(replaced));
    }

    [Theory]
    [InlineData("/grievances/my/12", "hrapp://grievance/12")]
    [InlineData("/my/announcements/7", "hrapp://announcement/7")]
    [InlineData("/leave/applications/5", "hrapp://leave/5")]
    [InlineData("/attendance/9", "hrapp://attendance/9")]
    [InlineData("/me/payslips/3", "hrapp://payslip/3")]
    [InlineData("/grievances/cases/12", null)]
    [InlineData("/leave/approvals", null)]
    [InlineData("https://evil.example/grievances/my/1", null)]
    [InlineData(null, null)]
    public void Only_routes_the_app_can_open_become_deep_links(string? link, string? expected) =>
        Assert.Equal(expected, MobileNotifications.DeepLinkOf(link));

    [Theory]
    [InlineData("event_available", "Leave approved", null, "LeaveApproval")]
    [InlineData("event_busy", "Leave rejected", "/leave/applications/4", "LeaveRejection")]
    [InlineData("event_busy", "Leave approvals pending", "/leave/approvals", "General")]
    [InlineData("gavel", "Grievance GRV-1", "/grievances/my/1", "General")]
    [InlineData("payments", "Payroll draft ready", "/payroll/processing", "General")]
    [InlineData("receipt_long", "Your payslip is ready", "/me/payslips/3", "Payslip")]
    [InlineData("campaign", "Office closed on Friday", null, "Announcement")]
    [InlineData("campaign", "Leave policy approved", "/my/announcements/7", "Announcement")]
    public void The_notification_type_comes_from_its_wording_route_and_icon(string icon, string title, string? link, string expected) =>
        Assert.Equal(expected, MobileNotifications.TypeOf(new NotificationDto(1, title, "Message", icon, link, DateTimeOffset.UnixEpoch, false)));

    [Theory]
    [InlineData(0, 1, 20, 0, false, false)]
    [InlineData(45, 1, 20, 3, true, false)]
    [InlineData(45, 3, 20, 3, false, true)]
    [InlineData(45, 4, 20, 3, false, true)]
    public void A_page_knows_whether_more_follow(int total, int pageNumber, int pageSize, int pages, bool next, bool previous)
    {
        var page = MobilePage.Of<int>([], pageNumber, pageSize, total);

        Assert.Equal(pages, page.TotalPages);
        Assert.Equal(next, page.HasNextPage);
        Assert.Equal(previous, page.HasPreviousPage);
    }

    [Fact]
    public void The_page_request_of_the_app_is_clamped()
    {
        Assert.Equal(new MobilePageRequest(1, MobilePage.DefaultPageSize), MobilePageRequest.From(null, null));
        Assert.Equal(new MobilePageRequest(1, MobilePage.MaxPageSize), MobilePageRequest.From(-3, 5000));
        Assert.Equal(40, MobilePageRequest.From(3, 20).Skip);
    }

    [Fact]
    public void A_payslip_pdf_is_a_well_formed_document_with_a_masked_account()
    {
        var pdf = new SimplePdfPayslipRenderer().RenderPdf(new PayslipDocumentModel(
            "Apex Demo (Co)",
            "No. 1, Demo Road, Yangon, Myanmar",
            "PS-000042",
            "TST-00421",
            "Aye Chan Moe",
            "Finance",
            "Senior Accountant",
            "Staff structure",
            "March 2026",
            new DateOnly(2026, 3, 28),
            "MMK",
            "Demo Bank",
            "•••• 4821",
            31,
            31,
            0,
            [new PayslipDocumentLine("Basic Salary", "Monthly", 1_500_000m)],
            [new PayslipDocumentLine("Social Security", "2% of gross", 6_000m)],
            2_050_000m,
            207_500m,
            1_842_500.5m,
            "Demonstration figures."));

        var text = Encoding.Latin1.GetString(pdf);
        Assert.StartsWith("%PDF-1.4", text, StringComparison.Ordinal);
        Assert.EndsWith("%%EOF\n", text, StringComparison.Ordinal);
        Assert.Contains("(Apex Demo \\(Co\\))", text, StringComparison.Ordinal);
        Assert.Contains("**** 4821", text, StringComparison.Ordinal);
        Assert.Contains("MMK 1,842,500.50", text, StringComparison.Ordinal);
        Assert.Contains("PS-000042", text, StringComparison.Ordinal);
        Assert.Contains("Staff structure", text, StringComparison.Ordinal);

        // The cross-reference table points at each object.
        var xrefAt = int.Parse(text[(text.LastIndexOf("startxref\n", StringComparison.Ordinal) + 10)..].Split('\n')[0], System.Globalization.CultureInfo.InvariantCulture);
        var entries = text[xrefAt..].Split('\n').Skip(3).Take(6).ToArray();
        for (var index = 0; index < entries.Length; index++)
        {
            var offset = int.Parse(entries[index][..10], System.Globalization.CultureInfo.InvariantCulture);
            Assert.StartsWith($"{index + 1} 0 obj", text[offset..], StringComparison.Ordinal);
        }
    }

    private static PayslipDto Slip(string method, string? bank, string? account, int daysEmployed = 31, int? paidDays = null, int paidDaysOf = 31) => new(
        7, 1, "July 2026", 3, "YN00067", "Test Employee", 1, "Operations", "Supervisor", "Test Co", bank, account,
        4_000_000m, [], [], 4_000_000m, 0m, 4_000_000m, 31, daysEmployed, 22, 0m, 90, new DateOnly(2026, 7, 31),
        "PS-000007", null, "Standard", method, paidDays ?? daysEmployed, paidDaysOf);

    [Fact]
    public void A_part_month_on_a_fixed_month_says_the_days_paid_not_the_calendar_days_employed()
    {
        // Joined on 27 July: employed 5 of 31 days; a 30-day fixed month pays 4 of 30.
        var run = new PayslipRow { Id = 7, Year = 2026, Month = 7, PeriodName = "July 2026", PayDate = new DateOnly(2026, 7, 31) };
        var detail = PayslipShapes.Detail(Slip("Bank", "KBZ", "•••• 4821", daysEmployed: 5, paidDays: 4, paidDaysOf: 30), run, "MMK");

        Assert.Equal("Prorated, 4 of 30 days", detail.Earnings[0].Basis);
        Assert.Equal((4, 30), (detail.PaidDays, detail.PeriodDays));

        // A whole 31-day month on 30 days is paid in full: not a part month.
        var full = PayslipShapes.Detail(Slip("Bank", "KBZ", "•••• 4821", paidDays: 30, paidDaysOf: 30), run, "MMK");
        Assert.Equal(("Monthly", 30, 30), (full.Earnings[0].Basis, full.PaidDays, full.PeriodDays));

        // A salary changed in the month says the days of each salary.
        const string note = "14/31 days × 600000 + 17/31 days × 700000";
        var changed = PayslipShapes.Detail(Slip("Bank", "KBZ", "•••• 4821") with { BasicNote = note }, run, "MMK");
        Assert.Equal(note, changed.Earnings[0].Basis);
    }

    [Fact]
    public void The_mobile_payslip_carries_the_basis_overtime_and_payment_details_of_the_web_payslip()
    {
        var run = new PayslipRow { Id = 7, Year = 2026, Month = 7, PeriodName = "July 2026", PayDate = new DateOnly(2026, 7, 31), NetSalary = 4_000_000m };
        var detail = PayslipShapes.Detail(Slip("Bank", "KBZ", "•••• 4821", daysEmployed: 20), run, "MMK");

        Assert.Equal("Prorated, 20 of 31 days", detail.Earnings[0].Basis);
        Assert.Equal(90, detail.OvertimeMinutes);
        Assert.Equal(31, detail.PeriodDays);
        Assert.Equal("Bank", detail.PaymentMethod);
        Assert.Equal("KBZ", detail.BankName);
        Assert.Equal("Supervisor", detail.PositionTitle);
        Assert.Equal("PS-000007", detail.PayslipNumber);
    }

    [Theory]
    [InlineData("Cash", "KBZ", "•••• 4821")]
    [InlineData("Bank", null, null)]
    public void A_cash_or_bankless_payslip_shows_no_bank_account(string method, string? bank, string? account)
    {
        var run = new PayslipRow { Id = 7, Year = 2026, Month = 7, PeriodName = "July 2026", PayDate = new DateOnly(2026, 7, 31) };
        var detail = PayslipShapes.Detail(Slip(method, bank, account), run, "MMK");

        Assert.Equal("Cash", detail.PaymentMethod);
        Assert.Null(detail.BankName);
        Assert.Null(detail.AccountMasked);
    }
}
