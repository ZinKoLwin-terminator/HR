using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Notifications;
using Apex.Hrms.Infrastructure.Persistence.Configurations;
using Microsoft.EntityFrameworkCore;

namespace Apex.Hrms.Infrastructure.Persistence;

internal sealed class EfPushDeviceStore(HrmsDbContext context, IClock clock) : IPushDeviceStore
{
    public async Task RegisterAsync(int userId, string deviceId, string platform, string token, CancellationToken cancellationToken)
    {
        await using var transaction = await context.Database.BeginTransactionAsync(cancellationToken);
        await context.Set<PushDeviceRow>()
            .Where(device => device.DeviceId == deviceId || device.Token == token)
            .ExecuteDeleteAsync(cancellationToken);
        var row = new PushDeviceRow
        {
            UserId = userId,
            DeviceId = deviceId,
            Platform = platform,
            Token = token,
            UpdatedAtUtc = clock.UtcNow.UtcDateTime,
        };
        context.Add(row);
        await context.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        context.Entry(row).State = EntityState.Detached;
    }

    public Task RemoveAsync(string deviceId, CancellationToken cancellationToken) =>
        context.Set<PushDeviceRow>().Where(device => device.DeviceId == deviceId).ExecuteDeleteAsync(cancellationToken);
}
