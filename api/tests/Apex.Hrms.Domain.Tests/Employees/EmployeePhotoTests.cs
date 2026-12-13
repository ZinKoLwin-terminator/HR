using System.Text;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Performance;
using Apex.Hrms.TestSupport;

namespace Apex.Hrms.Domain.Tests.Employees;

/// <summary>
/// The profile photo: PNG or JPEG by content, at most 1 MB and 4096 × 4096 pixels, and an address that only <see cref="Employee.ChangePhoto"/>
/// sets (create and update ignore the one in the details).
/// </summary>
public sealed class EmployeePhotoTests
{
    private const string Address = "/api/employees/1/photo/0123456789abcdef0123456789abcdef";

    private static readonly byte[] Gif = [.. "GIF89a"u8, 0x01, 0x00, 0x01, 0x00];

    private static readonly ChangeContext Context = new(new DateOnly(2026, 11, 9), "Test User");

    private static EmployeeDetails Details(string? photoUrl = null) => new(
        "EMP001", "Mia", "Hartley", Gender.Female, "mia.hartley@example.test", photoUrl, 1, 1, 1, null, 1, 1, null, null,
        EmploymentType.FullTime, new DateOnly(2024, 3, 1), ProbationEndDate: null);

    private static Employee NewEmployee(string? photoUrl = null) => Employee.Create(
        "EMP001",
        Details(photoUrl),
        new PersonalDetails(
            new DateOnly(1994, 5, 17), MaritalStatus.Unmarried, "Myanmar", "NRC-TEST-000001", null, "+95 9 555 0101", null,
            new PostalAddress("12 Test Street", null, "Yangon", null, null, "Myanmar"),
            new EmergencyContact("Test Contact", EmergencyRelationship.Sibling, "+95 9 555 0102")),
        EmploymentStatus.Active,
        Context,
        "Developer").Value;

    private static string[] FileErrors(Result<EvidenceKind> result)
    {
        Assert.True(result.IsFailure);
        Assert.Equal(ErrorType.Validation, result.Error.Type);
        return result.Error.FieldErrors!["file"];
    }

    [Fact]
    public void A_png_and_a_jpeg_are_accepted_by_their_content()
    {
        Assert.Equal(EvidenceKind.Png, EmployeePhoto.Inspect(EvidenceSamples.PngImage()).Value);
        Assert.Equal(EvidenceKind.Jpeg, EmployeePhoto.Inspect(EvidenceSamples.JpegImage()).Value);
        Assert.Equal("image/png", EmployeePhoto.ContentTypeOf(EvidenceSamples.PngImage()));
        Assert.Equal("image/jpeg", EmployeePhoto.ContentTypeOf(EvidenceSamples.JpegImage()));
    }

    public static TheoryData<string, byte[]> NotPictures => new()
    {
        { "gif", Gif },
        { "pdf", EvidenceSamples.Pdf() },
        { "text", Encoding.UTF8.GetBytes("just some fictional text") },
        { "html", EvidenceSamples.Html() },
        { "svg", EvidenceSamples.Svg() },
        { "docx", EvidenceSamples.Docx() },
        { "empty", [] },
    };

    [Theory]
    [MemberData(nameof(NotPictures))]
    public void Anything_but_a_png_or_a_jpeg_is_refused_on_file(string kind, byte[] content)
    {
        Assert.True(EmployeePhoto.Inspect(content).IsFailure, kind);
        Assert.Equal(["Choose a PNG or JPG image."], FileErrors(EmployeePhoto.Inspect(content)));
        Assert.Null(EmployeePhoto.ContentTypeOf(content));
    }

    [Fact]
    public void A_picture_of_exactly_one_megabyte_is_accepted_and_one_byte_more_is_refused()
    {
        var exact = EmployeePhoto.Inspect(EvidenceSamples.PngImage(length: 1_048_576));
        var tooLarge = EmployeePhoto.Inspect(EvidenceSamples.JpegImage(length: 1_048_577));

        Assert.True(exact.IsSuccess);
        Assert.Equal(1_048_576, EmployeePhoto.MaxBytes);
        Assert.Equal(["The image is larger than 1 MB."], FileErrors(tooLarge));
        Assert.Null(EmployeePhoto.ContentTypeOf(EvidenceSamples.JpegImage(length: 1_048_577)));
    }

    [Theory]
    [InlineData(4096, 4096)]
    [InlineData(1, 4096)]
    [InlineData(4096, 1)]
    public void A_picture_of_at_most_4096_pixels_each_way_is_accepted(int width, int height)
    {
        Assert.True(EmployeePhoto.Inspect(EvidenceSamples.PngImage(width, height)).IsSuccess);
        Assert.True(EmployeePhoto.Inspect(EvidenceSamples.JpegImage(width, height)).IsSuccess);
    }

    [Theory]
    [InlineData(4097, 64)]
    [InlineData(64, 4097)]
    [InlineData(65535, 65535)]
    public void A_wider_or_taller_picture_is_refused_whatever_its_file_size(int width, int height)
    {
        const string Message = "The image must be at most 4096 × 4096 pixels.";

        Assert.Equal([Message], FileErrors(EmployeePhoto.Inspect(EvidenceSamples.PngImage(width, height))));
        Assert.Equal([Message], FileErrors(EmployeePhoto.Inspect(EvidenceSamples.JpegImage(width, height))));
        Assert.Equal([Message], FileErrors(EmployeePhoto.Inspect(EvidenceSamples.PngImage(int.MaxValue, 1))));
        Assert.Null(EmployeePhoto.ContentTypeOf(EvidenceSamples.PngImage(width, height)));
    }

    public static TheoryData<string, byte[]> UnreadableHeaders => new()
    {
        { "png signature only", EvidenceSamples.Png(64) },
        { "png cut inside IHDR", EvidenceSamples.PngImage()[..20] },
        { "png of zero width", EvidenceSamples.PngImage(0, 64) },
        { "jpeg without a frame", EvidenceSamples.Jpeg(64) },
        { "jpeg cut inside the frame", EvidenceSamples.JpegImage()[..26] },
        { "jpeg cut after the marker", [0xFF, 0xD8, 0xFF] },
        { "jpeg segment longer than the file", [0xFF, 0xD8, 0xFF, 0xE0, 0x40, 0x00, 1, 2, 3] },
        { "jpeg scan before the frame", [0xFF, 0xD8, 0xFF, 0xDA, 0x00, 0x08, 1, 2, 3, 4, 5, 6] },
        { "jpeg of zero height", EvidenceSamples.JpegImage(64, 0) },
    };

    [Theory]
    [MemberData(nameof(UnreadableHeaders))]
    public void A_header_whose_size_cannot_be_read_is_refused(string kind, byte[] content)
    {
        Assert.True(EmployeePhoto.Inspect(content).IsFailure, kind);
        Assert.Equal(["Choose a PNG or JPG image."], FileErrors(EmployeePhoto.Inspect(content)));
    }

    [Fact]
    public void Change_photo_sets_and_clears_the_address_and_refuses_one_longer_than_the_column()
    {
        var employee = NewEmployee();

        Assert.True(employee.ChangePhoto(Address).IsSuccess);
        Assert.Equal(Address, employee.PhotoUrl);
        var tooLong = employee.ChangePhoto("/" + new string('a', Employee.PhotoUrlMaxLength));
        Assert.Equal(ErrorType.Validation, tooLong.Error.Type);
        Assert.Equal(Address, employee.PhotoUrl);
        Assert.True(employee.ChangePhoto(null).IsSuccess);
        Assert.Null(employee.PhotoUrl);
    }

    [Fact]
    public void Create_and_update_never_take_the_photo_address_from_the_details()
    {
        var created = NewEmployee(photoUrl: Address);
        Assert.Null(created.PhotoUrl);

        Assert.True(created.ChangePhoto(Address).IsSuccess);
        Assert.True(created.Update(Details("/api/employees/1/photo/ffffffffffffffffffffffffffffffff"), Context, PlacementNotes.None).IsSuccess);
        Assert.Equal(Address, created.PhotoUrl);
        Assert.True(created.Update(Details(photoUrl: null), Context, PlacementNotes.None).IsSuccess);
        Assert.Equal(Address, created.PhotoUrl);
    }
}
