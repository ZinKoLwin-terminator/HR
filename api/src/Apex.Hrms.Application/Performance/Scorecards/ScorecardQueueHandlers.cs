using Apex.Hrms.Application.Abstractions;
using Apex.Hrms.Application.Security;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Performance;

namespace Apex.Hrms.Application.Performance.Scorecards;

/// <summary>
/// The caller's own scorecards (<c>GET /api/kpi/my-scorecards</c>), newest period first, without the ones still in Planning (HR is
/// still assigning those). A caller with no linked employee (the built-in administrator) has none: an empty page.
/// </summary>
internal sealed class MyScorecardsHandler(ScorecardReader reader, ICurrentUser user) : IMyScorecardsHandler
{
    public Task<Result<PagedResult<ScorecardDto>>> HandleAsync(PageRequest<ScorecardFilter> request, CancellationToken cancellationToken)
    {
        if (user.EmployeeId is not { } own)
        {
            return Task.FromResult(Result.Success(new PagedResult<ScorecardDto>([], 0, 0, Paging.ClampPageSize(request.PageSize))));
        }

        var mine = reader.Scoped().Where(scorecard => scorecard.EmployeeId == own && scorecard.Status != ScorecardStatus.Planning);
        return reader.PageAsync(mine, request, row => row.PeriodStartDate, fallbackDescending: true, cancellationToken);
    }
}

/// <summary>
/// The scorecards waiting for the caller (<c>GET /api/kpi/reviews/pending</c>), oldest submission first. A manager sees the scorecards in
/// the manager stage (Submitted, Resubmitted, Under Review) that name them as the reviewer. The HR tier sees every scorecard in the
/// manager stage and every Approved one, except those whose manager-stage approval they recorded themselves (they cannot give the HR
/// review). Never the caller's own scorecard, and only scorecards whose period is Active or Completed (the periods in which a review step
/// is allowed). The rule lives in <see cref="ReviewQueue.WaitingFor"/>, which the reviewed list uses too.
/// </summary>
internal sealed class PendingReviewsHandler(ScorecardReader reader, IReadModel read, ICurrentUser user, SelfService self) : IPendingReviewsHandler
{
    public Task<Result<PagedResult<ScorecardDto>>> HandleAsync(PageRequest<ScorecardFilter> request, CancellationToken cancellationToken)
    {
        var waiting = ReviewQueue.WaitingFor(reader.Scoped(), read, user, self);
        return reader.PageAsync(waiting, request, row => row.SubmittedOn ?? DateOnly.MinValue, fallbackDescending: false, cancellationToken);
    }
}

/// <summary>
/// The scorecards the caller has already decided on (<c>GET /api/kpi/reviews/reviewed</c>), the most recent decision first. A scorecard
/// is reviewed by the caller when its review history holds a decision (Approve, Return, Reject or Finalize; not Start Review, Submit,
/// Resubmit or Finalize Plan) recorded by the caller's user. Never the caller's own scorecard, and never one that is waiting for the
/// caller again (the scorecards of <see cref="PendingReviewsHandler"/>, e.g. returned and then resubmitted, or approved by someone else
/// and now waiting for the HR review): it moves back to the pending list and leaves this one until the caller decides again. Any period
/// status (a closed period's decisions stay listed). Row scoping applies as for every scorecard read. Without a sort in the request the
/// list is ordered by the time of the caller's latest decision on each scorecard, newest first (the id breaks ties). A caller with no
/// user, or with no decisions, gets an empty page.
/// </summary>
internal sealed class ReviewedScorecardsHandler(ScorecardReader reader, IReadModel read, ICurrentUser user, SelfService self) : IReviewedScorecardsHandler
{
    public Task<Result<PagedResult<ScorecardDto>>> HandleAsync(PageRequest<ScorecardFilter> request, CancellationToken cancellationToken)
    {
        if (user.UserId is not { } userId)
        {
            return Task.FromResult(Result.Success(new PagedResult<ScorecardDto>([], 0, 0, Paging.ClampPageSize(request.PageSize))));
        }

        var approve = ReviewActionType.Approve;
        var returned = ReviewActionType.Return;
        var reject = ReviewActionType.Reject;
        var finalize = ReviewActionType.Finalize;
        var decisions = read.Query<ReviewAction>().Where(action =>
            action.ActorUserId == userId
            && (action.Action == approve || action.Action == returned || action.Action == reject || action.Action == finalize));
        var decided = decisions.Select(action => action.ScorecardId);
        var waiting = ReviewQueue.WaitingFor(read.Query<Scorecard>(), read, user, self).Select(scorecard => scorecard.Id);

        var reviewed = reader.Scoped().Where(scorecard => decided.Contains(scorecard.Id) && !waiting.Contains(scorecard.Id));
        if (user.EmployeeId is { } own)
        {
            reviewed = reviewed.Where(scorecard => scorecard.EmployeeId != own);
        }

        return reader.PageAsync(
            reviewed,
            request,
            row => decisions.Where(action => action.ScorecardId == row.Id).Max(action => (DateTime?)action.OccurredAtUtc) ?? DateTime.MinValue,
            fallbackDescending: true,
            cancellationToken);
    }
}

/// <summary>The review queue rule shared by the pending and the reviewed lists.</summary>
internal static class ReviewQueue
{
    /// <summary>
    /// The scorecards of <paramref name="source"/> waiting for the caller's review step (see <see cref="PendingReviewsHandler"/>): in a
    /// period that is Active or Completed, never the caller's own, in the manager stage naming the caller as reviewer (Team tier), or in
    /// the manager stage or Approved and not approved by the caller (the HR tier). Nothing for a caller with neither.
    /// </summary>
    public static IQueryable<Scorecard> WaitingFor(IQueryable<Scorecard> source, IReadModel read, ICurrentUser user, SelfService self)
    {
        // Only scorecards whose period still allows a review (Active or Completed): one in a Draft or Closed period could not be acted on.
        var active = EvaluationPeriodStatus.Active;
        var completed = EvaluationPeriodStatus.Completed;
        var reviewable = read.Query<EvaluationPeriod>().Where(period => period.Status == active || period.Status == completed).Select(period => period.Id);
        var waiting = source.Where(scorecard => reviewable.Contains(scorecard.PeriodId));
        if (user.EmployeeId is { } own)
        {
            waiting = waiting.Where(scorecard => scorecard.EmployeeId != own);
        }

        if (self.TierOf("kpi") == AccessTier.All)
        {
            var userId = user.UserId;
            var approvals = read.Query<ReviewAction>().Where(action => action.Step == ReviewStep.Manager && action.Action == ReviewActionType.Approve);
            return waiting.Where(scorecard =>
                scorecard.Status == ScorecardStatus.Submitted
                || scorecard.Status == ScorecardStatus.Resubmitted
                || scorecard.Status == ScorecardStatus.UnderReview
                || (scorecard.Status == ScorecardStatus.Approved
                    && approvals.Where(action => action.ScorecardId == scorecard.Id).OrderByDescending(action => action.Id).Select(action => action.ActorUserId).FirstOrDefault() != userId));
        }

        if (user.EmployeeId is { } reviewer)
        {
            return waiting.Where(scorecard =>
                scorecard.ReviewerEmployeeId == reviewer
                && (scorecard.Status == ScorecardStatus.Submitted
                    || scorecard.Status == ScorecardStatus.Resubmitted
                    || scorecard.Status == ScorecardStatus.UnderReview));
        }

        return waiting.Where(Predicates.Never<Scorecard>());
    }
}
