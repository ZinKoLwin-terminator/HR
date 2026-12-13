using System.IO.Compression;
using System.Text;

namespace Apex.Hrms.TestSupport;

/// <summary>Fictional, generated evidence files: just enough of a PDF, PNG, JPEG or Office package for the content checks. No real document is ever used.</summary>
internal static class EvidenceSamples
{
    public static byte[] Pdf(int length = 64) => Padded("%PDF-1.4\n%fictional evidence\n"u8.ToArray(), length);

    public static byte[] Png(int length = 64) => Padded([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], length);

    public static byte[] Jpeg(int length = 64) => Padded([0xFF, 0xD8, 0xFF, 0xE0], length);

    /// <summary>A PNG header that declares a size: the signature and an <c>IHDR</c> chunk of <paramref name="width"/> × <paramref name="height"/>, padded to <paramref name="length"/>.</summary>
    public static byte[] PngImage(int width = 64, int height = 64, int length = 64) => Padded(
        [
            0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
            0, 0, 0, 13, (byte)'I', (byte)'H', (byte)'D', (byte)'R',
            .. BigEndian32(width), .. BigEndian32(height),
            8, 6, 0, 0, 0, 0, 0, 0, 0,
        ],
        length);

    /// <summary>
    /// A JPEG header that declares a size: start of image, an APP0 segment (so the frame is not the first segment) and a baseline
    /// start-of-frame segment of <paramref name="width"/> × <paramref name="height"/>, padded to <paramref name="length"/>.
    /// </summary>
    public static byte[] JpegImage(int width = 64, int height = 64, int length = 64) => Padded(
        [
            0xFF, 0xD8,
            0xFF, 0xE0, 0x00, 0x10, (byte)'J', (byte)'F', (byte)'I', (byte)'F', 0, 1, 1, 0, 0, 1, 0, 1, 0, 0,
            0xFF, 0xC0, 0x00, 0x11, 8, (byte)(height >> 8), (byte)height, (byte)(width >> 8), (byte)width, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
        ],
        length);

    /// <summary>A zip with the parts of a Word document.</summary>
    public static byte[] Docx() => Zip("[Content_Types].xml", "word/document.xml");

    /// <summary>A zip with the parts of an Excel workbook.</summary>
    public static byte[] Xlsx() => Zip("[Content_Types].xml", "xl/workbook.xml");

    /// <summary>
    /// A zip with the given entries (each holding a few bytes of fictional text). The entry time is fixed: by default a zip
    /// entry is stamped with the current time, so two calls straddling a 2-second boundary would give different bytes and a
    /// byte-for-byte comparison of "the same" sample would fail at random.
    /// </summary>
    public static byte[] Zip(params string[] entries)
    {
        var fixedTime = new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);
        using var stream = new MemoryStream();
        using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var name in entries)
            {
                var entry = archive.CreateEntry(name);
                entry.LastWriteTime = fixedTime;
                using var writer = new StreamWriter(entry.Open(), Encoding.UTF8);
                writer.Write("<fictional/>");
            }
        }

        return stream.ToArray();
    }

    /// <summary>Text that is not a file of any allowed kind (an HTML page).</summary>
    public static byte[] Html() => Encoding.UTF8.GetBytes("<html><script>alert(1)</script></html>");

    /// <summary>A Windows executable header ("MZ").</summary>
    public static byte[] Executable() => Padded([0x4D, 0x5A, 0x90, 0x00], 64);

    public static byte[] Svg() => Encoding.UTF8.GetBytes("<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>");

    private static byte[] BigEndian32(int value) => [(byte)(value >> 24), (byte)(value >> 16), (byte)(value >> 8), (byte)value];

    private static byte[] Padded(byte[] header, int length)
    {
        var content = new byte[Math.Max(length, header.Length)];
        header.CopyTo(content, 0);
        return content;
    }
}
