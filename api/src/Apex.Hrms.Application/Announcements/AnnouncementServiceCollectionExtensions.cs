using Apex.Hrms.Application.References;
using Apex.Hrms.Domain.Announcements;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Organization;
using Microsoft.Extensions.DependencyInjection;

namespace Apex.Hrms.Application.Announcements;

internal static class AnnouncementServiceCollectionExtensions
{
    /// <summary>The host also provides <c>IAnnouncementFileStorage</c> and <c>IDueAnnouncements</c>.</summary>
    public static IServiceCollection AddAnnouncements(this IServiceCollection services) => services
        .AddScoped<AnnouncementFiles>()
        .AddScoped<IAnnouncementReader, AnnouncementReader>()
        .AddScoped<IAnnouncementHandler, AnnouncementHandler>()
        .AddScoped<IMyAnnouncements, MyAnnouncements>()
        .AddReference<Company, AnnouncementAudience>("announcement(s)", ReferenceUse.Delete, ownerId => target => target.CompanyId == ownerId)
        .AddReference<Branch, AnnouncementAudience>("announcement(s)", ReferenceUse.Delete, ownerId => target => target.BranchId == ownerId)
        .AddReference<Department, AnnouncementAudience>("announcement(s)", ReferenceUse.Delete, ownerId => target => target.DepartmentId == ownerId)
        .AddReference<Employee, AnnouncementAudience>("announcement(s)", ReferenceUse.Delete, ownerId => target => target.EmployeeId == ownerId);
}
