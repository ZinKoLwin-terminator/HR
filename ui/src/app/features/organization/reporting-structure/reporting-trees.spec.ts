import { Employee } from '../../../core/models/employee.models';
import { OrgLookups } from '../organization-lookups';
import {
  countLabel,
  defaultOpenKeys,
  departmentTree,
  flattenTree,
  managerTree,
  positionTree,
  pruneTree,
  treeStats,
} from './reporting-trees';

const active = { employmentStatus: 'Active' } as const;
const person = (id: number, firstName: string, over: Partial<Employee> = {}): Employee =>
  ({
    id,
    employeeCode: `E${id}`,
    firstName,
    lastName: '',
    companyId: 1,
    departmentId: 10,
    sectionId: null,
    positionId: 100,
    jobGradeId: 1,
    managerId: null,
    photoUrl: null,
    ...active,
    ...over,
  }) as unknown as Employee;

/** Fictional: a director, two managers, three staff and one leaver. */
const lookups = (employees: Employee[], companies = 1): OrgLookups =>
  ({
    companies: [
      { id: 1, code: 'C1', name: 'North Co', status: 'Active' },
      { id: 2, code: 'C2', name: 'South Co', status: 'Active' },
    ].slice(0, companies),
    branches: [],
    departments: [
      { id: 10, companyId: 1, branchId: 1, code: 'ADM', name: 'Administration', status: 'Active' },
      { id: 20, companyId: 1, branchId: 1, code: 'OPS', name: 'Operations', status: 'Active' },
    ],
    sections: [{ id: 5, departmentId: 20, code: 'WH', name: 'Warehouse', status: 'Active' }],
    grades: [
      { id: 1, code: 'G1', name: 'Staff', level: 1, status: 'Active' },
      { id: 3, code: 'G3', name: 'Director', level: 3, status: 'Active' },
    ],
    positions: [
      {
        id: 100,
        departmentId: 20,
        sectionId: 5,
        jobGradeId: 1,
        code: 'CLK',
        title: 'Clerk',
        status: 'Active',
      },
      {
        id: 300,
        departmentId: 10,
        sectionId: null,
        jobGradeId: 3,
        code: 'DIR',
        title: 'Director',
        status: 'Active',
      },
    ],
    employees: [],
    employeeRecords: employees,
  }) as unknown as OrgLookups;

const staff = [
  person(1, 'Dana', { positionId: 300, jobGradeId: 3 }),
  person(2, 'Ari', { managerId: 1, departmentId: 20, sectionId: 5 }),
  person(3, 'Bo', { managerId: 2, departmentId: 20, sectionId: 5 }),
  person(4, 'Cy', { managerId: 2, departmentId: 20 }),
  person(5, 'Gone', { managerId: 1, employmentStatus: 'Resigned' } as Partial<Employee>),
];

describe('reporting structure trees', () => {
  it('builds the manager tree of current employees', () => {
    const roots = managerTree(lookups(staff));
    expect(roots.map((r) => r.label)).toEqual(['Dana']);
    expect(roots[0].people).toBe(3);
    expect(countLabel(roots[0])).toBe('1 direct · 3 total');
    expect(flattenTree(roots).map((n) => n.code)).not.toContain('E5');
  });

  it('groups by department and section, the sectionless people first', () => {
    const [company] = departmentTree(lookups(staff));
    expect([company.kind, company.label, company.meta]).toEqual([
      'company',
      'North Co',
      'Company · 2 departments',
    ]);
    const [ops, admin] = company.children;
    expect([ops.label, ops.people, admin.label, admin.people]).toEqual([
      'Operations',
      3,
      'Administration',
      1,
    ]);
    expect(ops.meta).toBe('Department · 1 section');
    expect(ops.children.map((n) => n.label)).toEqual(['Cy', 'Warehouse']);
    expect(ops.children[1].children.map((n) => n.label)).toEqual(['Ari', 'Bo']);
    expect(countLabel(admin)).toBe('1 person');
  });

  it('puts each company at the top', () => {
    const roots = departmentTree(lookups([...staff, person(6, 'Eli', { companyId: 2 })], 2));
    expect(roots.map((r) => [r.kind, r.label, r.people])).toEqual([
      ['company', 'North Co', 4],
      ['company', 'South Co', 1],
    ]);
  });

  it('groups by job grade, most senior first, then position', () => {
    const roots = positionTree(lookups(staff));
    expect(roots.map((r) => r.label)).toEqual(['Director', 'Staff']);
    expect(roots[1].children[0]).toMatchObject({ kind: 'position', label: 'Clerk', people: 3 });
    expect(roots[1].children[0].meta).toBe('Position · Operations · Warehouse');
  });

  it('keeps the path to a match and a matching group with all its people', () => {
    const roots = departmentTree(lookups(staff));
    expect(flattenTree(pruneTree(roots, 'bo')).map((n) => n.label)).toEqual([
      'North Co',
      'Operations',
      'Warehouse',
      'Bo',
    ]);
    expect(flattenTree(pruneTree(roots, 'warehouse')).map((n) => n.label)).toEqual([
      'North Co',
      'Operations',
      'Warehouse',
      'Ari',
      'Bo',
    ]);
  });

  it('opens the top two levels by employee and the companies or grades otherwise', () => {
    const l = lookups(staff);
    expect([...defaultOpenKeys('employee', managerTree(l))]).toEqual(['e1', 'e2']);
    expect([...defaultOpenKeys('department', departmentTree(l))]).toEqual(['c1']);
    expect([...defaultOpenKeys('position', positionTree(l))]).toEqual(['g3', 'g1']);
  });

  it('summarises each view', () => {
    const l = lookups(staff);
    expect(treeStats('employee', managerTree(l)).map((s) => s.value)).toEqual([4, 2, 3, 1.5]);
    expect(treeStats('department', departmentTree(l)).map((s) => s.value)).toEqual([4, 2, 1, 3]);
    expect(treeStats('position', positionTree(l)).map((s) => s.value)).toEqual([4, 2, 2, 3]);
  });
});
