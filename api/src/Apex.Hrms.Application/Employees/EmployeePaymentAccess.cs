using Apex.Hrms.Application.Security;
using Apex.Hrms.Domain.Common;
using Apex.Hrms.Domain.Payroll;

namespace Apex.Hrms.Application.Employees;

/// <summary>
/// Who may redirect an employee's pay. The payment method (Bank or Cash) and the bank account decide where the salary goes, so
/// both follow the bank account permission and the separation of duties of the salary: nobody, whatever their role (HR
/// Administrator included), changes them on their own record; another holder of <c>employees:EditBank</c> does it. A caller with
/// no linked employee (the built-in administrator) is never refused for "own record". Every refusal is Forbidden (403).
/// </summary>
public static class EmployeePaymentAccess
{
    /// <summary>The refusal (403) of a payment method change on the caller's own record.</summary>
    public const string OwnPaymentMethodMessage = "You cannot change your own payment method.";

    /// <summary>The refusal (403) of a payment method change by a caller without <c>employees:EditBank</c>.</summary>
    public const string PaymentMethodNeedsBankMessage = "Changing the payment method needs the bank account permission (employees:EditBank).";

    /// <summary>The refusal (403) of a change to the caller's own bank account.</summary>
    public const string OwnBankAccountMessage = "You cannot change your own bank account.";

    /// <summary>
    /// Checks a payment method change. Only a real change is checked: the client sends the current method with every update, and
    /// an unchanged (or left out) method is never refused. The own-record rule comes first, so a caller learns the rule that would
    /// still refuse them with the permission.
    /// </summary>
    public static Result EnsureMayChangePaymentMethod(
        int? callerEmployeeId,
        ICallerPermissions permissions,
        int employeeId,
        PaymentMethod current,
        PaymentMethod? requested)
    {
        if (requested is not { } method || method == current)
        {
            return Result.Success();
        }

        if (callerEmployeeId is { } caller && caller == employeeId)
        {
            return Result.Failure(AppError.Forbidden(OwnPaymentMethodMessage));
        }

        return permissions.Has(EmployeePermissions.ModuleKey, EmployeePermissions.EditBank)
            ? Result.Success()
            : Result.Failure(AppError.Forbidden(PaymentMethodNeedsBankMessage));
    }

    /// <summary>Refuses (Forbidden) a change to the bank account of the caller's own record. Reading it stays allowed.</summary>
    public static Result EnsureNotOwnBankAccount(int? callerEmployeeId, int employeeId) =>
        callerEmployeeId is { } caller && caller == employeeId
            ? Result.Failure(AppError.Forbidden(OwnBankAccountMessage))
            : Result.Success();
}

/// <summary>The permission keys of the employees module the Application layer reads (the policies themselves live in the Api).</summary>
internal static class EmployeePermissions
{
    public const string ModuleKey = "employees";

    public const string ViewBank = "ViewBank";

    public const string EditBank = "EditBank";
}
