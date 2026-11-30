using Apex.Hrms.Application;
using Apex.Hrms.Mobile.Application.Auth;
using Apex.Hrms.Mobile.Application.SelfService;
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
            .AddMobileSelfService();

    private static IServiceCollection AddMobileAuth(this IServiceCollection services) =>
        services
            .AddScoped<MobileAccounts>()
            .AddScoped<TokenResponses>()
            .AddScoped<IUseCase<LoginCommand, MobileTokensDto>, LoginHandler>()
            .AddScoped<IUseCase<RefreshSessionCommand, MobileTokensDto>, RefreshSessionHandler>()
            .AddScoped<IUseCase<LogoutCommand, Done>, LogoutHandler>()
            .AddScoped<IUseCase<GetMeQuery, MobileMeDto>, GetMeHandler>()
            .AddScoped<IUseCase<ChangePasswordCommand, Done>, ChangePasswordHandler>()
            .AddScoped<IMobileAccessValidator, MobileAccessValidator>();

    /// <summary>The employee's own records: dashboard, attendance, leave, payslips, profile and notifications.</summary>
    private static IServiceCollection AddMobileSelfService(this IServiceCollection services) =>
        services
            .AddScoped<MobileSelf>()
            .AddScoped<IMobilePermissionGate, MobilePermissionGate>()
            .AddScoped<MobileAttendanceReader>()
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
            .AddScoped<IUseCase<GetLeaveRequestsQuery, MobilePage<MobileLeaveRequestDto>>, GetLeaveRequestsHandler>()
            .AddScoped<IUseCase<GetLeaveRequestQuery, MobileLeaveRequestDto>, GetLeaveRequestHandler>()
            .AddScoped<IUseCase<CancelLeaveRequestCommand, MobileLeaveRequestDto>, CancelLeaveRequestHandler>()
            .AddScoped<IUseCase<GetPayslipsQuery, MobilePage<MobilePayslipSummaryDto>>, GetPayslipsHandler>()
            .AddScoped<IUseCase<GetPayslipQuery, MobilePayslipDetailDto>, GetPayslipHandler>()
            .AddScoped<IUseCase<GetPayslipPdfQuery, PayslipDocument>, GetPayslipPdfHandler>()
            .AddScoped<IUseCase<GetMyProfileQuery, MobileProfileDto>, GetMyProfileHandler>()
            .AddScoped<IUseCase<UpdateMyContactCommand, MobileProfileDto>, UpdateMyContactHandler>()
            .AddScoped<IUseCase<UpdateMyEmergencyContactCommand, MobileProfileDto>, UpdateMyEmergencyContactHandler>()
            .AddScoped<IUseCase<GetNotificationsQuery, MobilePage<MobileNotificationDto>>, GetNotificationsHandler>()
            .AddScoped<IUseCase<GetUnreadNotificationCountQuery, UnreadCountDto>, GetUnreadNotificationCountHandler>()
            .AddScoped<IUseCase<MarkNotificationReadCommand, Done>, MarkNotificationReadHandler>()
            .AddScoped<IUseCase<MarkAllNotificationsReadCommand, Done>, MarkAllNotificationsReadHandler>();
}
