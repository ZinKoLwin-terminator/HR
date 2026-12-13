using Apex.Hrms.Application.Payroll.Absences;
using Apex.Hrms.Application.Payroll.Assignments;
using Apex.Hrms.Application.Payroll.Bonuses;
using Apex.Hrms.Application.Payroll.Components;
using Apex.Hrms.Application.Payroll.OvertimePolicies;
using Apex.Hrms.Application.Payroll.Fines;
using Apex.Hrms.Application.Payroll.Items;
using Apex.Hrms.Application.Payroll.Payslips;
using Apex.Hrms.Application.Payroll.Proration;
using Apex.Hrms.Application.Payroll.Runs;
using Apex.Hrms.Application.Payroll.Structures;
using Apex.Hrms.Application.References;
using Apex.Hrms.Application.UseCases;
using Apex.Hrms.Domain.Employees;
using Apex.Hrms.Domain.Organization;
using Apex.Hrms.Domain.Payroll;
using Apex.Hrms.Domain.Payroll.Overtime;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Apex.Hrms.Application.Payroll;

internal static class PayrollServiceCollectionExtensions
{
    public static IServiceCollection AddPayroll(this IServiceCollection services)
    {
        services.AddScoped<PayrollProcessor>();
        services.AddScoped<PayrollOvertimeLoader>();

        return services
            .AddSalaryComponents()
            .AddSalaryStructures()
            .AddSalaryAssignments()
            .AddOvertimePolicies()
            .AddPayrollRuns()
            .AddPayslips()
            .AddFines()
            .AddPayItems()
            .AddAttendanceBonus()
            .AddAbsenceDeduction()
            .AddProration()
            .AddPayrollReferences();
    }

    private static IServiceCollection AddSalaryComponents(this IServiceCollection services) => services
        .AddCrudResource<SalaryComponent, SalaryComponentDetails, SalaryComponentCreateRequest, SalaryComponentUpdateRequest, SalaryComponentDto, SalaryComponentFilter, SalaryComponentMapping, SalaryComponentRules, SalaryComponentQuerySpecification>();

    private static IServiceCollection AddSalaryStructures(this IServiceCollection services) => services
        .AddScoped<ISalaryStructureSummaryHandler, SalaryStructureSummaryHandler>()
        .AddCrudResource<SalaryStructure, SalaryStructureDetails, SalaryStructureCreateRequest, SalaryStructureUpdateRequest, SalaryStructureDto, SalaryStructureFilter, SalaryStructureMapping, SalaryStructureRules, SalaryStructureQuerySpecification>();

    /// <summary>Assignments have no code and no status: reads are shared, create, update and delete have their own flows.</summary>
    private static IServiceCollection AddSalaryAssignments(this IServiceCollection services)
    {
        services.AddScoped<SalaryAssignmentMapping>();
        services.AddScoped<IEntityDescriptor<SalaryAssignment>>(provider => provider.GetRequiredService<SalaryAssignmentMapping>());
        services.AddScoped<IDtoMapper<SalaryAssignment, SalaryAssignmentDto>>(provider => provider.GetRequiredService<SalaryAssignmentMapping>());
        services.AddScoped<IQuerySpecification<SalaryAssignment, SalaryAssignmentFilter>, SalaryAssignmentQuerySpecification>();
        services.TryAddScoped<EntityLoader<SalaryAssignment>>();
        services.AddScoped<SalaryAssignmentRules>();
        services.TryAddScoped<SampleMonthlyPay>();
        services.AddScoped<ISalaryPreviewHandler, SalaryPreviewHandler>();

        // There is deliberately no "get all" handler: salaries are only listed in pages of a limited size.
        services.AddScoped<IGetByIdHandler<SalaryAssignmentDto>, GetByIdHandler<SalaryAssignment, SalaryAssignmentDto>>();
        services.AddScoped<IQueryHandler<SalaryAssignmentDto, SalaryAssignmentFilter>, QueryHandler<SalaryAssignment, SalaryAssignmentDto, SalaryAssignmentFilter>>();
        services.AddScoped<ICreateHandler<SalaryAssignmentCreateRequest, SalaryAssignmentDto>, SalaryAssignmentCreateHandler>();
        services.AddScoped<IUpdateHandler<SalaryAssignmentUpdateRequest, SalaryAssignmentDto>, SalaryAssignmentUpdateHandler>();
        services.AddScoped<IDeleteHandler<SalaryAssignmentDto>, SalaryAssignmentDeleteHandler>();
        return services;
    }

    /// <summary>Overtime policies are dated versions: they have their own flows, and their responses say whether a payslip used them.</summary>
    private static IServiceCollection AddOvertimePolicies(this IServiceCollection services)
    {
        services.AddScoped<OvertimePolicyMapping>();
        services.AddScoped<IEntityDescriptor<OvertimePolicy>>(provider => provider.GetRequiredService<OvertimePolicyMapping>());
        services.AddScoped<IDtoMapper<OvertimePolicy, OvertimePolicy>>(provider => provider.GetRequiredService<OvertimePolicyMapping>());
        services.AddScoped<IQuerySpecification<OvertimePolicy, OvertimePolicyFilter>, OvertimePolicyQuerySpecification>();
        services.TryAddScoped<EntityLoader<OvertimePolicy>>();
        services.AddScoped<OvertimePolicyRules>();
        services.AddScoped<OvertimePolicyUsage>();
        services.AddScoped<OvertimePolicyLookup>();
        services.AddScoped<QueryHandler<OvertimePolicy, OvertimePolicy, OvertimePolicyFilter>>();

        services.AddScoped<IGetAllHandler<OvertimePolicyDto>, OvertimePolicyGetAllHandler>();
        services.AddScoped<IGetByIdHandler<OvertimePolicyDto>, OvertimePolicyGetHandler>();
        services.AddScoped<IQueryHandler<OvertimePolicyDto, OvertimePolicyFilter>, OvertimePolicyQueryHandler>();
        services.AddScoped<ICreateHandler<OvertimePolicyCreateRequest, OvertimePolicyDto>, OvertimePolicyCreateHandler>();
        services.AddScoped<IUpdateHandler<OvertimePolicyUpdateRequest, OvertimePolicyDto>, OvertimePolicyUpdateHandler>();
        services.AddScoped<IDeleteHandler<OvertimePolicyDto>, OvertimePolicyDeleteHandler>();
        services.AddScoped<ICommandHandler<ReviseOvertimePolicyCommand, OvertimePolicyDto>, ReviseOvertimePolicyHandler>();
        services.AddScoped<ICommandHandler<EndOvertimePolicyCommand, OvertimePolicyDto>, EndOvertimePolicyHandler>();
        services.AddScoped<IOvertimePreviewHandler, OvertimePreviewHandler>();
        return services;
    }

    /// <summary>Runs: reads, create, update and delete of drafts, and one command per workflow move.</summary>
    private static IServiceCollection AddPayrollRuns(this IServiceCollection services)
    {
        services
            .AddResource<PayrollRun, PayrollRunDetails, PayrollRunDto, PayrollRunFilter, PayrollRunMapping, PayrollRunQuerySpecification>()
            .AddCreate<PayrollRun, PayrollRunDetails, PayrollRunCreateRequest, PayrollRunDto, PayrollRunRules>()
            .AddUpdate<PayrollRun, PayrollRunDetails, PayrollRunUpdateRequest, PayrollRunDto, PayrollRunRules>();
        services.AddScoped<IDeleteHandler<PayrollRunDto>, PayrollRunDeleteHandler>();
        services.AddScoped<ICommandHandler<ProcessPayrollRunCommand, PayrollRunDto>, ProcessPayrollRunHandler>();
        services.AddScoped<ICommandHandler<ApprovePayrollRunCommand, PayrollRunDto>, ApprovePayrollRunHandler>();
        services.AddScoped<ICommandHandler<MarkPayrollRunPaidCommand, PayrollRunDto>, MarkPayrollRunPaidHandler>();
        services.AddScoped<ICommandHandler<ReturnPayrollRunToDraftCommand, PayrollRunDto>, ReturnPayrollRunToDraftHandler>();
        return services;
    }

    /// <summary>Payslips are read-only: they are made by processing a run and removed by returning it to draft.</summary>
    private static IServiceCollection AddPayslips(this IServiceCollection services)
    {
        services.AddScoped<PayslipMapping>();
        services.AddScoped<IDtoMapper<Payslip, PayslipDto>>(provider => provider.GetRequiredService<PayslipMapping>());
        services.AddScoped<IQuerySpecification<Payslip, PayslipFilter>, PayslipQuerySpecification>();
        services.AddScoped<IGetByIdHandler<PayslipDto>, PayslipGetHandler>();
        services.AddScoped<IMyPayslipsHandler, MyPayslipsHandler>();
        services.AddScoped<IPayslipViewsHandler, PayslipViewsHandler>();
        services.AddScoped<PayslipOvertimeReader>();
        services.AddScoped<IPayslipOvertimeHandler, PayslipOvertimeHandler>();
        services.AddScoped<IPayslipDocumentsHandler, PayslipDocumentsHandler>();
        services.AddScoped<IQueryHandler<PayslipDto, PayslipFilter>, QueryHandler<Payslip, PayslipDto, PayslipFilter>>();
        return services;
    }

    /// <summary>Fine types, the attendance rules and the fines of the employees.</summary>
    private static IServiceCollection AddFines(this IServiceCollection services)
    {
        services.AddCrudResource<FineType, FineTypeDetails, FineTypeCreateRequest, FineTypeUpdateRequest, FineTypeDto, FineTypeFilter, FineTypeMapping, FineTypeRules, FineTypeQuerySpecification>();
        // The attendance type cannot be deleted: this registration replaces the shared one.
        services.TryAddScoped<DeleteHandler<FineType, FineTypeDto>>();
        services.AddScoped<IDeleteHandler<FineTypeDto>, FineTypeDeleteHandler>();
        services.AddScoped<LateFineCollector>();
        services.AddScoped<DueFines>();
        services.AddScoped<FineIssueFinder>();
        services.AddScoped<IFinePolicyHandler, FinePolicyHandler>();
        services.AddScoped<IFineReadHandler, FineReadHandler>();
        services.AddScoped<IMyFinesHandler, MyFinesHandler>();
        services.AddScoped<IFineHandler, FineHandler>();
        services.AddScoped<IFineGenerator, FineGenerator>();
        return services;
    }

    /// <summary>
    /// Monthly pay items have no code and no status: create, update and delete have their own flows (under the overtime lock), and
    /// one read handler joins the employee, the component and the lock of the month for the list, the record and the summary.
    /// </summary>
    private static IServiceCollection AddPayItems(this IServiceCollection services)
    {
        services.AddScoped<PayItemMapping>();
        services.AddScoped<IEntityDescriptor<PayItem>>(provider => provider.GetRequiredService<PayItemMapping>());
        services.TryAddScoped<EntityLoader<PayItem>>();
        services.AddScoped<PayItemRules>();
        services.AddScoped<DuePayItems>();
        services.AddScoped<PayItemReadHandler>();

        // There is deliberately no "get all" handler: salary figures are only listed in pages of a limited size.
        services.AddScoped<IQueryHandler<PayItemDto, PayItemFilter>>(provider => provider.GetRequiredService<PayItemReadHandler>());
        services.AddScoped<IGetByIdHandler<PayItemDto>>(provider => provider.GetRequiredService<PayItemReadHandler>());
        services.AddScoped<IPayItemSummaryHandler>(provider => provider.GetRequiredService<PayItemReadHandler>());
        services.AddScoped<ICreateHandler<PayItemCreateRequest, PayItemDto>, PayItemCreateHandler>();
        services.AddScoped<IUpdateHandler<PayItemUpdateRequest, PayItemDto>, PayItemUpdateHandler>();
        services.AddScoped<IDeleteHandler<PayItemDto>, PayItemDeleteHandler>();
        return services;
    }

    /// <summary>The attendance bonus rules and the generator that turns a month's attendance into pay items.</summary>
    private static IServiceCollection AddAttendanceBonus(this IServiceCollection services)
    {
        services.AddScoped<AttendanceBonusCollector>();
        services.AddScoped<IAttendanceBonusPolicyHandler, AttendanceBonusPolicyHandler>();
        services.AddScoped<IAttendanceBonusGenerator, AttendanceBonusGenerator>();
        return services;
    }

    /// <summary>The absence deduction rules (payroll processing reads them and the attendance bonus collector).</summary>
    private static IServiceCollection AddAbsenceDeduction(this IServiceCollection services)
    {
        services.AddScoped<IAbsenceDeductionPolicyHandler, AbsenceDeductionPolicyHandler>();
        return services;
    }

    /// <summary>The salary proration rules (payroll processing reads them).</summary>
    private static IServiceCollection AddProration(this IServiceCollection services)
    {
        services.AddScoped<IProrationPolicyHandler, ProrationPolicyHandler>();
        return services;
    }

    /// <summary>What payroll records block: deleting a component, a structure, an employee, a company or a job grade that they point at.</summary>
    private static IServiceCollection AddPayrollReferences(this IServiceCollection services) => services
        .AddReference<Company, OvertimePolicy>("overtime policy(ies)", ReferenceUse.Delete, ownerId => policy => policy.CompanyId == ownerId)
        .AddReference<JobGrade, OvertimePolicy>("overtime policy(ies)", ReferenceUse.Delete, ownerId => policy => policy.JobGradeId == ownerId)
        .AddReference<SalaryComponent, OvertimePolicyComponent>("overtime policy(ies)", ReferenceUse.Delete, ownerId => link => link.SalaryComponentId == ownerId)
        .AddReference<SalaryComponent, SalaryStructureComponent>("salary structure(s)", ReferenceUse.Delete, ownerId => link => link.SalaryComponentId == ownerId)
        .AddReference<SalaryStructure, SalaryAssignment>("salary assignment(s)", ReferenceUse.Delete, ownerId => assignment => assignment.SalaryStructureId == ownerId)
        .AddReference<Employee, SalaryAssignment>("salary assignment(s)", ReferenceUse.Delete, ownerId => assignment => assignment.EmployeeId == ownerId)
        .AddReference<Employee, PayItem>("pay item(s)", ReferenceUse.Delete, ownerId => item => item.EmployeeId == ownerId)
        .AddReference<SalaryComponent, PayItem>("pay item(s)", ReferenceUse.Delete, ownerId => item => item.SalaryComponentId == ownerId)
        .AddReference<FineType, Fine>("fine(s)", ReferenceUse.Delete, ownerId => fine => fine.FineTypeId == ownerId)
        .AddReference<Employee, Fine>("fine(s)", ReferenceUse.Delete, ownerId => fine => fine.EmployeeId == ownerId)
        .AddReference<Company, FinePolicy>("attendance fine rule(s)", ReferenceUse.Delete, ownerId => policy => policy.CompanyId == ownerId)
        .AddReference<Company, AttendanceBonusPolicy>("attendance bonus rule(s)", ReferenceUse.Delete, ownerId => policy => policy.CompanyId == ownerId)
        .AddReference<Company, AbsenceDeductionPolicy>("absence deduction rule(s)", ReferenceUse.Delete, ownerId => policy => policy.CompanyId == ownerId)
        .AddReference<Company, ProrationPolicy>("proration rule(s)", ReferenceUse.Delete, ownerId => policy => policy.CompanyId == ownerId)
        .AddReference<SalaryComponent, AttendanceBonusPolicy>("attendance bonus rule(s)", ReferenceUse.Delete, ownerId => policy => policy.SalaryComponentId == ownerId)
        .AddReference<JobGrade, AttendanceBonusPolicyExcludedGrade>("attendance bonus rule(s)", ReferenceUse.Delete, ownerId => link => link.JobGradeId == ownerId)
        .AddReference<Employee, Payslip>("payslip(s)", ReferenceUse.Delete, ownerId => payslip => payslip.EmployeeId == ownerId);
}
