using Apex.Hrms.Domain.Common;

namespace Apex.Hrms.Domain.Tests.Common;

public sealed class CommonRulesTests
{
    [Theory]
    [InlineData("HR", true)]
    [InlineData("HR-TA", true)]
    [InlineData("A1-B2", true)]
    [InlineData("9X", true)]
    [InlineData("", false)]
    [InlineData(null, false)]
    [InlineData("hr", false)]
    [InlineData("-HR", false)]
    [InlineData("HR TA", false)]
    [InlineData("HR_TA", false)]
    public void RecordCodeRules_IsValid_accepts_only_stored_upper_case_letters_digits_and_dashes(string? code, bool expected) =>
        Assert.Equal(expected, RecordCodeRules.IsValid(code));

    [Theory]
    [InlineData("fin", "FIN")]
    [InlineData("Fin-2", "FIN-2")]
    [InlineData("  hr-ta ", "HR-TA")]
    [InlineData("FIN", "FIN")]
    [InlineData("", "")]
    [InlineData("fi n", "FI N")]
    [InlineData("fin_", "FIN_")]
    [InlineData("ıt", "ıT")]
    [InlineData("ßa", "ßA")]
    public void RecordCodeRules_Normalize_trims_and_upper_cases_ascii_letters_only(string code, string expected)
    {
        Assert.Equal(expected, RecordCodeRules.Normalize(code));
        Assert.Equal(expected, RecordCodeRules.Normalize(RecordCodeRules.Normalize(code)));
    }

    [Fact]
    public void RecordCodeRules_Normalize_keeps_null() => Assert.Null(RecordCodeRules.Normalize(null));

    [Theory]
    [InlineData("fin", true)]
    [InlineData("Fin-2", true)]
    [InlineData(" hr ", true)]
    [InlineData("9x", true)]
    [InlineData("fi n", false)]
    [InlineData("fin_", false)]
    [InlineData("-fin", false)]
    [InlineData("ıt", false)]
    [InlineData("  ", false)]
    [InlineData(null, false)]
    public void RecordCodeRules_IsValidInput_accepts_any_letter_case_of_the_format(string? code, bool expected) =>
        Assert.Equal(expected, RecordCodeRules.IsValidInput(code));

    [Fact]
    public void RecordCodeRules_message_does_not_ask_for_upper_case() =>
        Assert.Equal("Use letters, numbers and dashes only.", RecordCodeRules.InvalidMessage);

    [Theory]
    [InlineData("Active", true)]
    [InlineData("Inactive", true)]
    [InlineData("active", false)]
    [InlineData("All", false)]
    [InlineData("1", false)]
    [InlineData(null, false)]
    public void RecordStatusText_parses_exact_names_only(string? text, bool expected) =>
        Assert.Equal(expected, RecordStatusText.TryParse(text, out _));

    [Fact]
    public void Violations_with_one_entry_use_its_summary_as_the_message()
    {
        var result = new Violations().Add("name", "Name is required.", "The name is missing.").ToResult();

        Assert.True(result.IsFailure);
        Assert.Equal(ErrorType.Validation, result.Error.Type);
        Assert.Equal("The name is missing.", result.Error.Message);
        Assert.Equal(["Name is required."], result.Error.FieldErrors!["name"]);
    }

    [Fact]
    public void Violations_with_several_entries_use_a_generic_message_and_group_by_field()
    {
        var result = new Violations().Add("a", "one").Add("a", "two").Add("b", "three").ToResult();

        Assert.Equal("One or more validation errors occurred.", result.Error.Message);
        Assert.Equal(["one", "two"], result.Error.FieldErrors!["a"]);
        Assert.Equal(["three"], result.Error.FieldErrors["b"]);
    }

    [Fact]
    public void Violations_without_entries_succeed() => Assert.True(new Violations().ToResult().IsSuccess);

    [Fact]
    public void Result_exposes_value_only_on_success_and_error_only_on_failure()
    {
        var success = Result.Success(5);
        var failure = Result.Failure<int>(AppError.NotFound("missing"));

        Assert.Equal(5, success.Value);
        Assert.Throws<InvalidOperationException>(() => success.Error);
        Assert.Throws<InvalidOperationException>(() => failure.Value);
        Assert.Equal(ErrorType.NotFound, failure.Error.Type);
    }
}
