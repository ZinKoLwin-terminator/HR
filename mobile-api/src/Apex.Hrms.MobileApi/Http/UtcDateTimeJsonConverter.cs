using System.Text.Json;
using System.Text.Json.Serialization;

namespace Apex.Hrms.MobileApi.Http;

/// <summary>
/// Writes every time of the mobile API as a UTC instant ("...Z"). Times are stored in UTC, but EF returns them with an unspecified
/// kind; without the "Z" the app takes them for the time of the phone.
/// </summary>
internal sealed class UtcDateTimeJsonConverter : JsonConverter<DateTime>
{
    public override DateTime Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options) => reader.GetDateTime();

    public override void Write(Utf8JsonWriter writer, DateTime value, JsonSerializerOptions options) =>
        writer.WriteStringValue(value.Kind == DateTimeKind.Unspecified ? DateTime.SpecifyKind(value, DateTimeKind.Utc) : value.ToUniversalTime());
}
