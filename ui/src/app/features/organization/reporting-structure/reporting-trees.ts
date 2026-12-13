import {
  CURRENT_EMPLOYMENT_STATUSES,
  Employee,
  fullName,
} from '../../../core/models/employee.models';
import { OrgLookups } from '../organization-lookups';

/**
 * REPORTING STRUCTURE TREES: the current employees as a tree by manager (who reports to whom),
 * by department (company → department → section → people) or by position (job grade → position →
 * people). Read-only views built from the organization lookups.
 */

export type ReportingView = 'employee' | 'department' | 'position';

export const REPORTING_VIEWS: readonly {
  value: ReportingView;
  label: string;
  icon: string;
}[] = [
  { value: 'employee', label: 'By employee', icon: 'account_tree' },
  { value: 'department', label: 'By department', icon: 'corporate_fare' },
  { value: 'position', label: 'By position', icon: 'badge' },
];

export type TreeNodeKind = 'person' | 'company' | 'department' | 'section' | 'grade' | 'position';

export interface TreeNode {
  /** Unique in the tree: kind letter and id, e.g. "e12", "d3", "p7". */
  key: string;
  kind: TreeNodeKind;
  label: string;
  meta: string;
  /** Employee code, or the code of the company, department, grade or position. */
  code: string;
  /** Set on person nodes. */
  employee: Employee | null;
  children: TreeNode[];
  /** Person: all direct and indirect reports. Group: the people in it. */
  people: number;
}

/** Every node, depth first. */
export function flattenTree(nodes: readonly TreeNode[]): TreeNode[] {
  const all: TreeNode[] = [];
  const walk = (list: readonly TreeNode[]) =>
    list.forEach((n) => {
      all.push(n);
      walk(n.children);
    });
  walk(nodes);
  return all;
}

/** The matching nodes and the path to them; a matching node keeps all of its children. */
export function pruneTree(nodes: readonly TreeNode[], term: string): TreeNode[] {
  const result: TreeNode[] = [];
  for (const node of nodes) {
    const children = pruneTree(node.children, term);
    const matches = `${node.label} ${node.code} ${node.meta}`.toLowerCase().includes(term);
    if (matches || children.length) {
      result.push({ ...node, children: matches ? node.children : children });
    }
  }
  return result;
}

/** "3 direct · 12 total" for a manager, "12 people" for a group; empty for a person with no reports. */
export function countLabel(node: TreeNode): string {
  if (node.kind === 'person') {
    return node.children.length ? `${node.children.length} direct · ${node.people} total` : '';
  }
  return node.people === 1 ? '1 person' : `${node.people} people`;
}

interface Context {
  people: Employee[];
  name: (e: Employee) => string;
  position: (id: number | null) => string;
  department: (id: number | null) => string;
  section: (id: number | null) => string;
  grade: (id: number | null) => string;
  gradeLevel: (id: number | null) => number;
}

function context(l: OrgLookups): Context {
  const map = <T extends { id: number }>(rows: T[], text: (r: T) => string) => {
    const byId = new Map(rows.map((r) => [r.id, text(r)]));
    return (id: number | null) => (id === null ? '' : (byId.get(id) ?? ''));
  };
  const levels = new Map(l.grades.map((g) => [g.id, g.level]));
  return {
    people: l.employeeRecords.filter((e) =>
      CURRENT_EMPLOYMENT_STATUSES.includes(e.employmentStatus),
    ),
    name: fullName,
    position: map(l.positions, (p) => p.title),
    department: map(l.departments, (d) => d.name),
    section: map(l.sections, (s) => s.name),
    grade: map(l.grades, (g) => g.name),
    gradeLevel: (id) => (id === null ? 0 : (levels.get(id) ?? 0)),
  };
}

const joined = (...parts: string[]) => parts.filter(Boolean).join(' · ');

function person(c: Context, e: Employee, meta: string, children: TreeNode[] = []): TreeNode {
  return {
    key: `e${e.id}`,
    kind: 'person',
    label: c.name(e),
    meta,
    code: e.employeeCode,
    employee: e,
    children,
    people: children.reduce((sum, r) => sum + 1 + r.people, 0),
  };
}

/** Most senior first (job grade level), then by name. */
function bySeniority(c: Context) {
  return (a: Employee, b: Employee) =>
    c.gradeLevel(b.jobGradeId) - c.gradeLevel(a.jobGradeId) || c.name(a).localeCompare(c.name(b));
}

/** Who reports to whom; people whose manager left (or who have none) are at the top. */
export function managerTree(l: OrgLookups): TreeNode[] {
  const c = context(l);
  const ids = new Set(c.people.map((e) => e.id));
  const byManager = new Map<number | null, Employee[]>();
  for (const e of c.people) {
    const key = e.managerId !== null && ids.has(e.managerId) ? e.managerId : null;
    byManager.set(key, [...(byManager.get(key) ?? []), e]);
  }
  const build = (e: Employee): TreeNode => {
    const reports = (byManager.get(e.id) ?? [])
      .map(build)
      .sort((a, b) => b.people - a.people || a.label.localeCompare(b.label));
    return person(c, e, joined(c.position(e.positionId), c.department(e.departmentId)), reports);
  };
  return (byManager.get(null) ?? []).map(build).sort((a, b) => b.people - a.people);
}

function group(
  kind: TreeNodeKind,
  id: number | string,
  label: string,
  meta: string,
  code: string,
  children: TreeNode[],
): TreeNode {
  const people = children.reduce((sum, n) => sum + (n.kind === 'person' ? 1 : n.people), 0);
  return { key: `${kind[0]}${id}`, kind, label, meta, code, employee: null, children, people };
}

/** Company → department → section → people, most senior first. */
export function departmentTree(l: OrgLookups): TreeNode[] {
  const c = context(l);
  const seniority = bySeniority(c);
  const meta = (e: Employee) => joined(c.position(e.positionId), c.grade(e.jobGradeId));

  const departmentNode = (departmentId: number, staff: Employee[]): TreeNode => {
    const dept = l.departments.find((d) => d.id === departmentId);
    const bySection = new Map<number, Employee[]>();
    const direct: Employee[] = [];
    for (const e of staff) {
      if (e.sectionId === null) direct.push(e);
      else bySection.set(e.sectionId, [...(bySection.get(e.sectionId) ?? []), e]);
    }
    const sections = [...bySection.entries()]
      .map(([id, members]) =>
        group(
          'section',
          id,
          c.section(id) || `Section #${id}`,
          'Section',
          l.sections.find((s) => s.id === id)?.code ?? '',
          members.sort(seniority).map((e) => person(c, e, meta(e))),
        ),
      )
      .sort((a, b) => a.label.localeCompare(b.label));
    const children = [...direct.sort(seniority).map((e) => person(c, e, meta(e))), ...sections];
    const sectionText = sections.length === 1 ? '1 section' : `${sections.length} sections`;
    return group(
      'department',
      departmentId,
      dept?.name ?? `Department #${departmentId}`,
      sections.length ? `Department · ${sectionText}` : 'Department',
      dept?.code ?? '',
      children,
    );
  };

  const departments = (staff: Employee[]) => {
    const byDept = new Map<number, Employee[]>();
    for (const e of staff) byDept.set(e.departmentId, [...(byDept.get(e.departmentId) ?? []), e]);
    return [...byDept.entries()]
      .map(([id, members]) => departmentNode(id, members))
      .sort((a, b) => b.people - a.people || a.label.localeCompare(b.label));
  };

  const companyIds = [...new Set(c.people.map((e) => e.companyId))];
  return companyIds
    .map((id) => {
      const company = l.companies.find((co) => co.id === id);
      const nodes = departments(c.people.filter((e) => e.companyId === id));
      return group(
        'company',
        id,
        company?.name ?? `Company #${id}`,
        nodes.length === 1 ? 'Company · 1 department' : `Company · ${nodes.length} departments`,
        company?.code ?? '',
        nodes,
      );
    })
    .sort((a, b) => b.people - a.people || a.label.localeCompare(b.label));
}

/** Job grade (most senior first) → position → people. Positions nobody holds are left out. */
export function positionTree(l: OrgLookups): TreeNode[] {
  const c = context(l);
  const byPosition = new Map<number, Employee[]>();
  for (const e of c.people)
    byPosition.set(e.positionId, [...(byPosition.get(e.positionId) ?? []), e]);

  const positionNode = (id: number, holders: Employee[]): TreeNode => {
    const pos = l.positions.find((p) => p.id === id);
    return group(
      'position',
      id,
      pos?.title ?? `Position #${id}`,
      joined(
        'Position',
        c.department(pos?.departmentId ?? null),
        c.section(pos?.sectionId ?? null),
      ),
      pos?.code ?? '',
      holders
        .sort((a, b) => c.name(a).localeCompare(c.name(b)))
        .map((e) => person(c, e, joined(c.department(e.departmentId), c.section(e.sectionId)))),
    );
  };

  const byGrade = new Map<number, TreeNode[]>();
  for (const [id, holders] of byPosition) {
    const gradeId = l.positions.find((p) => p.id === id)?.jobGradeId ?? holders[0].jobGradeId;
    byGrade.set(gradeId, [...(byGrade.get(gradeId) ?? []), positionNode(id, holders)]);
  }
  return [...byGrade.entries()]
    .sort(([a], [b]) => c.gradeLevel(b) - c.gradeLevel(a))
    .map(([id, positions]) => {
      const grade = l.grades.find((g) => g.id === id);
      positions.sort((a, b) => b.people - a.people || a.label.localeCompare(b.label));
      return group(
        'grade',
        id,
        grade?.name ?? `Job grade #${id}`,
        joined(
          grade ? `Level ${grade.level}` : 'Job grade',
          positions.length === 1 ? '1 position' : `${positions.length} positions`,
        ),
        grade?.code ?? '',
        positions,
      );
    });
}

export function reportingTree(view: ReportingView, l: OrgLookups): TreeNode[] {
  if (view === 'department') return departmentTree(l);
  if (view === 'position') return positionTree(l);
  return managerTree(l);
}

export interface TreeStat {
  label: string;
  /** For the compact summary: "91 people". */
  short: string;
  value: number;
  icon: string;
  tone?: 'success' | 'warning' | 'neutral';
  hint?: string;
}

/** The summary cards of a view. */
export function treeStats(view: ReportingView, roots: readonly TreeNode[]): TreeStat[] {
  const all = flattenTree(roots);
  const count = (kind: TreeNodeKind) => all.filter((n) => n.kind === kind).length;
  const people = count('person');
  const largest = (kind: TreeNodeKind) =>
    Math.max(0, ...all.filter((n) => n.kind === kind).map((n) => n.people));

  if (view === 'department') {
    return [
      { label: 'People', short: 'people', value: people, icon: 'groups' },
      {
        label: 'Departments',
        short: 'departments',
        value: count('department'),
        icon: 'corporate_fare',
        tone: 'success',
      },
      {
        label: 'Sections',
        short: 'sections',
        value: count('section'),
        icon: 'account_tree',
        tone: 'warning',
      },
      {
        label: 'Largest department',
        short: 'in largest dept',
        value: largest('department'),
        icon: 'leaderboard',
        tone: 'neutral',
        hint: 'People in it',
      },
    ];
  }
  if (view === 'position') {
    return [
      { label: 'People', short: 'people', value: people, icon: 'groups' },
      {
        label: 'Positions held',
        short: 'positions',
        value: count('position'),
        icon: 'badge',
        tone: 'success',
      },
      {
        label: 'Job grades',
        short: 'grades',
        value: count('grade'),
        icon: 'military_tech',
        tone: 'warning',
      },
      {
        label: 'Largest position',
        short: 'in largest position',
        value: largest('position'),
        icon: 'leaderboard',
        tone: 'neutral',
        hint: 'People holding it',
      },
    ];
  }

  let depth = 0;
  const walk = (nodes: readonly TreeNode[], level: number) => {
    if (nodes.length) depth = Math.max(depth, level);
    nodes.forEach((n) => walk(n.children, level + 1));
  };
  walk(roots, 1);
  const managers = all.filter((n) => n.children.length > 0);
  const span = managers.length
    ? Math.round((managers.reduce((s, m) => s + m.children.length, 0) / managers.length) * 10) / 10
    : 0;
  return [
    { label: 'People in structure', short: 'people', value: people, icon: 'groups' },
    {
      label: 'People managers',
      short: 'managers',
      value: managers.length,
      icon: 'supervisor_account',
      tone: 'success',
    },
    { label: 'Management levels', short: 'levels', value: depth, icon: 'stairs', tone: 'warning' },
    {
      label: 'Average span of control',
      short: 'avg span',
      value: span,
      icon: 'account_tree',
      tone: 'neutral',
      hint: 'Direct reports per manager',
    },
  ];
}

/**
 * The nodes open before the user expands or collapses anything: by employee the top people and
 * their direct reports; by department the companies; by position the job grades.
 */
export function defaultOpenKeys(view: ReportingView, roots: readonly TreeNode[]): Set<string> {
  const keys = new Set<string>();
  const depth =
    view === 'employee' ? 2 : roots.some((r) => r.kind === 'company' || r.kind === 'grade') ? 1 : 0;
  const walk = (nodes: readonly TreeNode[], level: number) =>
    nodes.forEach((n) => {
      if (level < depth && n.children.length) keys.add(n.key);
      walk(n.children, level + 1);
    });
  walk(roots, 0);
  return keys;
}
