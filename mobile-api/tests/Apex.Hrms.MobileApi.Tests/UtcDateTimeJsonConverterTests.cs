using System.Text.Json;
using Apex.Hrms.MobileApi.Http;
using Apex.Hrms.MobileApi.Tests.Support;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace Apex.Hrms.MobileApi.Tests;

/// <summary>Times leave the mobile API as UTC instants, whatever kind EF gave them.</summary>
public sealed class UtcDateTimeJsonConverterTests
{
    [Theory]
    [InlineData(DateTimeKind.Unspecified)]
    [InlineData(DateTimeKind.Utc)]
    public void A_stored_time_is_written_with_its_utc_mark(DateTimeKind kind)
    {
        using var host = new MobileHost();
        using var client = host.CreateClient();
        var options = host.Services.GetRequiredService<IOptions<JsonOptions>>().Value.SerializerOptions;
        DateTime? time = new DateTime(2026, 12, 27, 2, 52, 0, kind);

        Assert.Contains(options.Converters, converter => converter is UtcDateTimeJsonConverter);
        Assert.Equal("""["2026-12-27T02:52:00Z"]""", JsonSerializer.Serialize(new[] { time }, options));
        Assert.Equal("[null]", JsonSerializer.Serialize(new DateTime?[] { null }, options));
    }
}
