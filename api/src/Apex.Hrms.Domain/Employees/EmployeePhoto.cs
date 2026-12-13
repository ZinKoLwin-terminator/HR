using System.Buffers.Binary;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Performance;

namespace Apex.Hrms.Domain.Employees;

/// <summary>
/// The rules of an employee's profile photo: a PNG or JPEG picture recognised by its CONTENT (never by the name or the content type
/// the client claims), at most 1 MB and at most <see cref="MaxDimension"/> pixels wide and tall, read from the PNG <c>IHDR</c> chunk
/// or the JPEG start-of-frame segment (so a small file that decodes to a huge bitmap is refused). The client's file name plays no
/// part: the photo is stored under a server key and served by the type its bytes show.
/// </summary>
public static class EmployeePhoto
{
    /// <summary>The largest photo accepted: 1 MB (1,048,576 bytes).</summary>
    public const long MaxBytes = 1024 * 1024;

    /// <summary>The largest width and height accepted, in pixels.</summary>
    public const int MaxDimension = 4096;

    public const string NotAllowedMessage = "Choose a PNG or JPG image.";

    public const string TooLargeMessage = "The image is larger than 1 MB.";

    public const string TooManyPixelsMessage = "The image must be at most 4096 × 4096 pixels.";

    /// <summary>
    /// What the photo is (<see cref="EvidenceKind.Png"/> or <see cref="EvidenceKind.Jpeg"/>), or a Validation error on <c>file</c>:
    /// larger than 1 MB (<see cref="TooLargeMessage"/>); empty, not a PNG or JPEG, or a header whose size cannot be read
    /// (<see cref="NotAllowedMessage"/>); wider or taller than <see cref="MaxDimension"/> (<see cref="TooManyPixelsMessage"/>).
    /// </summary>
    public static Result<EvidenceKind> Inspect(byte[] content)
    {
        ArgumentNullException.ThrowIfNull(content);
        if (content.LongLength > MaxBytes)
        {
            return Refuse(TooLargeMessage);
        }

        // The content alone decides (no name is passed, so no extension has to agree with it).
        var file = EvidenceFiles.Inspect(clientFileName: null, content);
        if (file.IsFailure || file.Value.Kind is not (EvidenceKind.Png or EvidenceKind.Jpeg))
        {
            return Refuse(NotAllowedMessage);
        }

        var size = file.Value.Kind == EvidenceKind.Png ? PngSize(content) : JpegSize(content);
        if (size is not { } dimensions || dimensions.Width == 0 || dimensions.Height == 0)
        {
            return Refuse(NotAllowedMessage);
        }

        return dimensions.Width > MaxDimension || dimensions.Height > MaxDimension
            ? Refuse(TooManyPixelsMessage)
            : Result.Success(file.Value.Kind);
    }

    /// <summary>The content type a stored photo is served with: <c>image/png</c> or <c>image/jpeg</c>, or null when it breaks a rule.</summary>
    public static string? ContentTypeOf(byte[] content)
    {
        ArgumentNullException.ThrowIfNull(content);
        return Inspect(content) is { IsSuccess: true } kind ? EvidenceFiles.ContentTypeOf(kind.Value) : null;
    }

    /// <summary>The size in the <c>IHDR</c> chunk, which must come first, right after the 8-byte signature; null when it is not there.</summary>
    private static (long Width, long Height)? PngSize(byte[] content)
    {
        // Signature (8), chunk length (4) = 13, chunk type "IHDR" (4), width (4), height (4), all big-endian.
        if (content.Length < 24
            || BinaryPrimitives.ReadUInt32BigEndian(content.AsSpan(8)) != 13
            || !content.AsSpan(12, 4).SequenceEqual("IHDR"u8))
        {
            return null;
        }

        return (BinaryPrimitives.ReadUInt32BigEndian(content.AsSpan(16)), BinaryPrimitives.ReadUInt32BigEndian(content.AsSpan(20)));
    }

    /// <summary>
    /// The size in the first start-of-frame segment (SOF0 to SOF15 except DHT, JPG and DAC), found by walking the segments after the
    /// start-of-image marker. Null when the walk leaves the content, meets the start of the scan or the end of the image first, or the
    /// frame segment is too short.
    /// </summary>
    private static (long Width, long Height)? JpegSize(byte[] content)
    {
        var position = 2;
        while (position < content.Length)
        {
            if (content[position] != 0xFF)
            {
                return null;
            }

            // Any number of 0xFF fill bytes may come before a marker.
            while (position < content.Length && content[position] == 0xFF)
            {
                position++;
            }

            if (position >= content.Length)
            {
                return null;
            }

            var marker = content[position++];
            if (marker is 0x01 or (>= 0xD0 and <= 0xD7))
            {
                continue; // Markers without a length.
            }

            if (marker is 0xD8 or 0xD9 or 0xDA || position + 2 > content.Length)
            {
                return null;
            }

            var length = BinaryPrimitives.ReadUInt16BigEndian(content.AsSpan(position));
            if (length < 2 || position + length > content.Length)
            {
                return null;
            }

            if (marker is >= 0xC0 and <= 0xCF and not (0xC4 or 0xC8 or 0xCC))
            {
                // Length (2), precision (1), height (2), width (2).
                return length < 7
                    ? null
                    : (BinaryPrimitives.ReadUInt16BigEndian(content.AsSpan(position + 5)), BinaryPrimitives.ReadUInt16BigEndian(content.AsSpan(position + 3)));
            }

            position += length;
        }

        return null;
    }

    private static Result<EvidenceKind> Refuse(string message) =>
        Result.Failure<EvidenceKind>(AppError.Validation(message, "file", message));
}
