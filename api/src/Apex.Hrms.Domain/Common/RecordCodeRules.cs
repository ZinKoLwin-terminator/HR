namespace Apex.Hrms.Domain.Common;

/// <summary>
/// Record codes: letters, digits and dashes, starting with a letter or digit. Input may use any letter case;
/// <see cref="Normalize"/> trims it and upper-cases the letters, and the stored value is what
/// <see cref="IsValid"/> and the CK_*_Code constraints check.
/// </summary>
public static class RecordCodeRules
{
    public const string InvalidMessage = "Use letters, numbers and dashes only.";

    /// <summary>
    /// Trims and upper-cases ASCII letters a-z only. Any other character is left as it is, so a non-ASCII letter
    /// (such as the Turkish dotless i, which ToUpperInvariant turns into I) still fails <see cref="IsValid"/>.
    /// Null stays null. Idempotent.
    /// </summary>
    [return: System.Diagnostics.CodeAnalysis.NotNullIfNotNull(nameof(code))]
    public static string? Normalize(string? code) =>
        code is null ? null : string.Concat(code.Trim().Select(ToUpperAscii));

    /// <summary>True for input that is valid once normalized. Request validators and domain checks both use this.</summary>
    public static bool IsValidInput(string? code) => IsValid(Normalize(code));

    /// <summary>True for a stored (normalized) code: upper-case letters, digits and dashes, starting with a letter or digit.</summary>
    public static bool IsValid(string? code) =>
        !string.IsNullOrEmpty(code)
        && IsUpperAlphanumeric(code[0])
        && code.All(character => IsUpperAlphanumeric(character) || character == '-');

    private static char ToUpperAscii(char character) => char.IsAsciiLetterLower(character) ? (char)(character - 32) : character;

    private static bool IsUpperAlphanumeric(char character) =>
        character is (>= 'A' and <= 'Z') or (>= '0' and <= '9');
}
