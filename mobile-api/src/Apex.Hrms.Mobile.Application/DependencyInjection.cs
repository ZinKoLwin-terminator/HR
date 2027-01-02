using Apex.Hrms.Application.Leave.SandwichRules;
using Apex.Hrms.Application;
using Apex.Hrms.Application.Attendance.Adjustments;
using Apex.Hrms.Application.Attendance.Overtime;
using Apex.Hrms.Application.Employees.Photos;
using Apex.Hrms.Application.Payroll.Fines;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Mobile.Application.Auth;
using Apex.Hrms.Mobile.Application.SelfService;
using Apex.Hrms.Mobile.Application.Team;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.Mobile.Application;

public static class DependencyInjection
{
    /// <summary>
    /// Registers the mobile use cases and the shared HRMS use cases they build on (<c>AddApplication</c> of api/src: attendance
    /// punches, leave, balances, payslips, notifications, grievances). The ports they need (<c>IMobileSessionStore</c>,
    /// <c>IMobileEmployeeDirectory</c>, <c>IIdentityGateway</c>, <c>ITokenIssuer</c>, <c>IPayslipDocumentRenderer</c>,
    /// <c>SessionLifetimes</c>, and the shared persistence ports) come from the Infrastructure layer.
    /// </summary>
    public static IServiceCollection AddMobileApplication(this IServiceCollection services) =>
        services
            .AddApplication()
            .AddMobileAuth()
            .AddMobileSelfService()
            .AddMobileTeam();

    private static IServiceCollection AddMobileAuth(this IServiceCollection services) =>
        services
            .AddScoped<MobileAccounts>()
            .AddScoped<TokenResponses>()
            .AddScoped<IUseCase<LoginCommand, MobileTokensDto>, LoginHandler>()
            .AddScoped<IUseCase<RefreshSessionCommand, MobileTokensDto>, RefreshSessionHandler>()
            .AddScoped<IUseCase<LogoutCommand, Done>, LogoutHandler>()
            .AddScoped<IUseCase<GetMeQuery, MobileMeDto>, GetMeHandler>()
            .AddScoped<IUseCase<ChangePasswordCommand, Done>, ChangePasswordHandler>()
            .AddScoped<IUseCase<ForgotPasswordCommand, Done>, ForgotPasswordHandler>()
            .AddScoped<IUseCase<RequestPasswordResetCommand, MobilePasswordResetRequestedDto>, RequestPasswordResetHandler>()
            .AddScoped<IUseCase<RegisterPushDeviceCommand, Done>, RegisterPushDeviceHandler>()
            .AddScoped<IMobileAccessValidator, MobileAccessValidator>();

    /// <summary>The employee's own records: dashboard, attendance, leave, payslips, profile and notifications.</summary>
    private static IServiceCollection AddMobileSelfService(this IServiceCollection services) =>
        services
            .AddScoped<MobileSelf>()
            .AddScoped<IMobilePermissionGate, MobilePermissionGate>()
            .AddScoped<MobileAttendanceReader>()
            .AddScoped<MobileScorecards>()
            .AddScoped<IUseCase<GetMyAdjustmentsQuery, MobilePage<AdjustmentDto>>, GetMyAdjustmentsHandler>()
            .AddScoped<IUseCase<CreateMyAdjustmentCommand, AdjustmentDto>, CreateMyAdjustmentHandler>()
            .AddScoped<IUseCase<GetMyOvertimeQuery, MobilePage<OvertimeDto>>, GetMyOvertimeHandler>()
            .AddScoped<IUseCase<GetMyOvertimeLimitsQuery, OvertimeLimitsDto>, GetMyOvertimeLimitsHandler>()
            .AddScoped<IUseCase<CreateMyOvertimeCommand, OvertimeDto>, CreateMyOvertimeHandler>()
            .AddScoped<IUseCase<GetMyHolidaysQuery, IReadOnlyList<MobileHolidayDto>>, GetMyHolidaysHandler>()
            .AddScoped<IUseCase<GetMyScheduleQuery, MobileScheduleDto>, GetMyScheduleHandler>()
            .AddScoped<IUseCase<GetMyDocumentsQuery, IReadOnlyList<MobileDocumentDto>>, GetMyDocumentsHandler>()
            .AddScoped<IUseCase<GetMyScorecardsQuery, MobilePage<ScorecardDto>>, GetMyScorecardsHandler>()
            .AddScoped<IUseCase<GetMyScorecardQuery, MobileScorecardDto>, GetMyScorecardHandler>()
            .AddScoped<IUseCase<SaveMyResultsCommand, MobileScorecardDto>, SaveMyResultsHandler>()
            .AddScoped<IUseCase<SubmitMyScorecardCommand, MobileScorecardDto>, SubmitMyScorecardHandler>()
            .AddScoped<MobileLeaveReader>()
            .AddScoped<MobilePayslipReader>()
            .AddScoped<MobileProfileReader>()
            .AddScoped<MobileProfileWriter>()
            .AddScoped<IUseCase<GetDashboardSummaryQuery, MobileDashboardDto>, GetDashboardSummaryHandler>()
            .AddScoped<IUseCase<GetTodayAttendanceQuery, TodayAttendance>, GetTodayAttendanceHandler>()
            .AddScoped<IUseCase<PunchAttendanceCommand, MobileAttendanceRecordDto>, PunchAttendanceHandler>()
            .AddScoped<IUseCase<GetPunchLocationPolicyQuery, MobileLocationPolicyDto>, GetPunchLocationPolicyHandler>()
            .AddScoped<IUseCase<GetAttendanceHistoryQuery, MobilePage<MobileAttendanceRecordDto>>, GetAttendanceHistoryHandler>()
            .AddScoped<IUseCase<GetAttendanceRecordQuery, MobileAttendanceRecordDto>, GetAttendanceRecordHandler>()
            .AddScoped<IUseCase<GetAttendanceSummaryQuery, MobileAttendanceSummaryDto>, GetAttendanceSummaryHandler>()
            .AddScoped<IUseCase<GetLeaveTypesQuery, IReadOnlyList<MobileLeaveTypeDto>>, GetLeaveTypesHandler>()
            .AddScoped<IUseCase<GetLeaveBalancesQuery, IReadOnlyList<MobileLeaveBalanceDto>>, GetLeaveBalancesHandler>()
            .AddScoped<IUseCase<ApplyLeaveCommand, MobileLeaveRequestDto>, ApplyLeaveHandler>()
            .AddScoped<IUseCase<GetLeaveDeadlineQuery, MobileLeaveDeadlineDto>, GetLeaveDeadlineHandler>()
            .AddScoped<IUseCase<GetUnpaidDaysPreviewQuery, IReadOnlyList<UnpaidLeavePreviewDto>>, GetUnpaidDaysPreviewHandler>()
            .AddScoped<IUseCase<GetLeaveRequestsQuery, MobilePage<MobileLeaveRequestDto>>, GetLeaveRequestsHandler>()
            .AddScoped<IUseCase<GetLeaveRequestQuery, MobileLeaveRequestDto>, GetLeaveRequestHandler>()
            .AddScoped<IUseCase<CancelLeaveRequestCommand, MobileLeaveRequestDto>, CancelLeaveRequestHandler>()
            .AddScoped<IUseCase<GetPayslipsQuery, MobilePage<MobilePayslipSummaryDto>>, GetPayslipsHandler>()
            .AddScoped<IUseCase<GetPayslipQuery, MobilePayslipDetailDto>, GetPayslipHandler>()
            .AddScoped<IUseCase<GetPayslipPdfQuery, PayslipDocument>, GetPayslipPdfHandler>()
            .AddScoped<IUseCase<GetMyFinesQuery, MobilePage<MyFineDto>>, GetMyFinesHandler>()
            .AddScoped<IUseCase<GetMyFineTotalsQuery, MobileFineTotalsDto>, GetMyFineTotalsHandler>()
            .AddScoped<IUseCase<GetMyProfileQuery, MobileProfileDto>, GetMyProfileHandler>()
            .AddScoped<IUseCase<UpdateMyContactCommand, MobileProfileDto>, UpdateMyContactHandler>()
            .AddScoped<IUseCase<UpdateMyEmergencyContactCommand, MobileProfileDto>, UpdateMyEmergencyContactHandler>()
            .AddScoped<IUseCase<GetMyPhotoQuery, EmployeePhotoFile>, GetMyPhotoHandler>()
            .AddScoped<IUseCase<GetNotificationsQuery, MobilePage<MobileNotificationDto>>, GetNotificationsHandler>()
            .AddScoped<IUseCase<GetUnreadNotificationCountQuery, UnreadCountDto>, GetUnreadNotificationCountHandler>()
            .AddScoped<IUseCase<MarkNotificationReadCommand, Done>, MarkNotificationReadHandler>()
            .AddScoped<IUseCase<MarkAllNotificationsReadCommand, Done>, MarkAllNotificationsReadHandler>();

    /// <summary>The manager side: the requests, attendance, leave and scorecards of the caller's direct reports.</summary>
    private static IServiceCollection AddMobileTeam(this IServiceCollection services) =>
        services
            .AddScoped<MobileTeam>()
            .AddScoped<TeamRequestReader>()
            .AddScoped<IUseCase<GetTeamSummaryQuery, TeamSummaryDto>, GetTeamSummaryHandler>()
            .AddScoped<IUseCase<GetTeamRequestsQuery, IReadOnlyList<TeamRequestDto>>, GetTeamRequestsHandler>()
            .AddScoped<IUseCase<DecideTeamRequestCommand, Done>, DecideTeamRequestHandler>()
            .AddScoped<IUseCase<GetTeamUnpaidDaysQuery, IReadOnlyList<UnpaidLeavePreviewDto>>, GetTeamUnpaidDaysHandler>()
            .AddScoped<IUseCase<GetTeamAttendanceQuery, IReadOnlyList<TeamAttendanceDto>>, GetTeamAttendanceHandler>()
            .AddScoped<IUseCase<GetTeamLeaveQuery, IReadOnlyList<TeamLeaveDto>>, GetTeamLeaveHandler>()
            .AddScoped<IUseCase<GetTeamReviewsQuery, MobilePage<ScorecardDto>>, GetTeamReviewsHandler>()
            .AddScoped<IUseCase<GetTeamReviewQuery, ScorecardDetailDto>, GetTeamReviewHandler>()
            .AddScoped<IUseCase<ReviewScorecardCommand, ScorecardDetailDto>, ReviewScorecardHandler>()
            .AddScoped<IUseCase<GetTeamEvidenceQuery, EvidenceDownload>, GetTeamEvidenceHandler>();
}
