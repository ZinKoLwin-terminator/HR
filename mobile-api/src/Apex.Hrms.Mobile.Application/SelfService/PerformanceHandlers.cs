using Apex.Hrms.Application;
using Apex.Hrms.Application.Performance.Scorecards;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Performance;
using Apex.Hrms.Mobile.Application.Auth;

namespace Apex.Hrms.Mobile.Application.SelfService;

/// <summary>The caller's own scorecards, newest period first, without the ones HR is still planning.</summary>
public sealed record GetMyScorecardsQuery(MobilePageRequest Page);

public sealed record GetMyScorecardQuery(int Id);

public sealed record SaveMyResultsCommand(int Id, SaveScorecardResultsRequest Request);

public sealed record SubmitMyScorecardCommand(int Id, string? RowVersion);

/// <summary>
/// A scorecard of the caller in the shape of the web API, and whether they may enter results, add evidence and submit right now
/// (Draft or Returned, the period accepts it and the role holds kpi:Create). It only tells the app what to offer: every write checks
/// it again.
/// </summary>
public sealed record MobileScorecardDto(ScorecardDetailDto Scorecard, bool CanEdit);

/// <summary>Turns a scorecard into the answer of the app. A scorecard that is not the caller's looks like a missing one.</summary>
internal sealed class MobileScorecards(MobileSelf self, IMobilePermissionGate gate)
{
    public async Task<Result<MobileScorecardDto>> AnswerAsync(Result<ScorecardDetailDto> result, CancellationToken cancellationToken)
    {
        if (result.IsFailure)
        {
            return Result.Failure<MobileScorecardDto>(result.Error);
        }

        var scorecard = result.Value;
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobileScorecardDto>(own.Error);
        }

        if (scorecard.EmployeeId != own.Value)
        {
            return Result.Failure<MobileScorecardDto>(MobileIds.NotFound("scorecard"));
        }

        var canEdit = IsOpen(scorecard.Status, scorecard.PeriodStatus) && await gate.HasAsync("kpi", "Create", cancellationToken);
        return Result.Success(new MobileScorecardDto(scorecard, canEdit));
    }

    /// <summary>The rule of the domain (<see cref="EvaluationPeriod.AcceptsEmployeeWork(EvaluationPeriodStatus, ScorecardStatus)"/>) on the texts of the answer.</summary>
    internal static bool IsOpen(string scorecardStatus, string periodStatus) =>
        ScorecardStatusText.TryParse(scorecardStatus, out var status)
        && status is ScorecardStatus.Draft or ScorecardStatus.Returned
        && EvaluationPeriodStatusText.TryParse(periodStatus, out var period)
        && EvaluationPeriod.AcceptsEmployeeWork(period, status);
}

internal sealed class GetMyScorecardsHandler(MobileSelf self, IMyScorecardsHandler mine) : IUseCase<GetMyScorecardsQuery, MobilePage<ScorecardDto>>
{
    public async Task<Result<MobilePage<ScorecardDto>>> HandleAsync(GetMyScorecardsQuery request, CancellationToken cancellationToken)
    {
        var own = self.EmployeeId();
        if (own.IsFailure)
        {
            return Result.Failure<MobilePage<ScorecardDto>>(own.Error);
        }

        var page = await mine.HandleAsync(
            new PageRequest<ScorecardFilter>(request.Page.PageNumber - 1, request.Page.PageSize, null, null, new ScorecardFilter()),
            cancellationToken);
        return page.IsFailure
            ? Result.Failure<MobilePage<ScorecardDto>>(page.Error)
            : Result.Success(MobilePage.Of(page.Value.Items, request.Page.PageNumber, request.Page.PageSize, page.Value.Total));
    }
}

internal sealed class GetMyScorecardHandler(IGetByIdHandler<ScorecardDetailDto> scorecards, MobileScorecards answers) : IUseCase<GetMyScorecardQuery, MobileScorecardDto>
{
    public async Task<Result<MobileScorecardDto>> HandleAsync(GetMyScorecardQuery request, CancellationToken cancellationToken) =>
        await answers.AnswerAsync(await scorecards.HandleAsync(request.Id, cancellationToken), cancellationToken);
}

/// <summary>Saves a draft of the results with the rules of the web: own scorecard, Draft or Returned, the row version current.</summary>
internal sealed class SaveMyResultsHandler(IUpdateHandler<SaveScorecardResultsRequest, ScorecardDetailDto> save, MobileScorecards answers) : IUseCase<SaveMyResultsCommand, MobileScorecardDto>
{
    public async Task<Result<MobileScorecardDto>> HandleAsync(SaveMyResultsCommand request, CancellationToken cancellationToken) =>
        await answers.AnswerAsync(await save.HandleAsync(request.Id, request.Request, cancellationToken), cancellationToken);
}

/// <summary>Submits for review; the server scores the stored results.</summary>
internal sealed class SubmitMyScorecardHandler(ICommandHandler<SubmitScorecardCommand, ScorecardDetailDto> submit, MobileScorecards answers) : IUseCase<SubmitMyScorecardCommand, MobileScorecardDto>
{
    public async Task<Result<MobileScorecardDto>> HandleAsync(SubmitMyScorecardCommand request, CancellationToken cancellationToken) =>
        await answers.AnswerAsync(await submit.HandleAsync(new SubmitScorecardCommand(request.Id, request.RowVersion), cancellationToken), cancellationToken);
}
