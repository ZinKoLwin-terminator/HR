using System.Runtime.CompilerServices;
using Apex.Hrms.Api.Hosting;

namespace Apex.Hrms.Api.Tests;

/// <summary>
/// The API tests never reach a database. Every host they start would otherwise run the shift-assignment activator ten seconds
/// after startup, and its batch would write to whatever database the Development settings name (a developer's local HR
/// database). Switching it off through the environment (read by <c>WebApplication.CreateBuilder</c>) covers every host of this
/// assembly; <see cref="ShiftAssignmentActivatorTests"/> drives the activator directly.
/// </summary>
internal static class NoBackgroundDatabaseWork
{
#pragma warning disable CA2255 // A test assembly: the switch must be set before any test starts a host.
    [ModuleInitializer]
#pragma warning restore CA2255
    internal static void SwitchOffTheBackgroundServices()
    {
        foreach (var key in new[] { ShiftAssignmentActivator.EnabledKey, PunchLocationCleaner.EnabledKey, AnnouncementPublisher.EnabledKey, FamilyMemberCleaner.EnabledKey })
        {
            Environment.SetEnvironmentVariable(key.Replace(":", "__", StringComparison.Ordinal), "false");
        }
    }
}
