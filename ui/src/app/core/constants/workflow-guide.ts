import { Bilingual } from './module-guide';

export interface MapNode {
  id: string;
  label: string;
  icon: string;
  /** Top-left corner in the 960 × 520 diagram. */
  x: number;
  y: number;
  /** Screen opened by the "Open" link. */
  route?: string;
  summary: Bilingual;
}

export interface MapEdge {
  from: string;
  to: string;
  /** What flows along the arrow. */
  label: Bilingual;
  /** A step that people must do by hand (no automatic link). */
  manual?: boolean;
}

export interface WorkflowStep {
  /** Module name shown as a tag. */
  module: string;
  title: Bilingual;
  text: Bilingual;
  route?: string;
}

export interface Workflow {
  id: string;
  title: Bilingual;
  summary: Bilingual;
  steps: readonly WorkflowStep[];
}

export const MAP_NODES: readonly MapNode[] = [
  {
    id: 'settings',
    label: 'Settings',
    icon: 'settings',
    x: 20,
    y: 30,
    route: '/settings/users',
    summary: {
      en: 'User accounts, roles and permissions.',
      my: 'User Account၊ Role နှင့် Permission များ။',
    },
  },
  {
    id: 'recruitment',
    label: 'Recruitment',
    icon: 'person_search',
    x: 250,
    y: 30,
    route: '/recruitment/pipeline',
    summary: {
      en: 'Finds and selects the person to hire.',
      my: 'ခန့်မည့်သူကို ရှာဖွေရွေးချယ်သည်။',
    },
  },
  {
    id: 'organization',
    label: 'Organization',
    icon: 'corporate_fare',
    x: 20,
    y: 230,
    route: '/organization/companies',
    summary: {
      en: 'Company structure and job grades. The foundation of everything else.',
      my: 'ကုမ္ပဏီဖွဲ့စည်းပုံနှင့် Job Grade။ အခြားအရာအားလုံး၏ အခြေခံ။',
    },
  },
  {
    id: 'employees',
    label: 'Employees',
    icon: 'groups',
    x: 250,
    y: 230,
    route: '/employees/list',
    summary: {
      en: 'The employee profile that the other modules refer to.',
      my: 'အခြား Module များ ကိုးကားသော ဝန်ထမ်း Profile။',
    },
  },
  {
    id: 'dataexchange',
    label: 'Data Exchange',
    icon: 'swap_vert',
    x: 20,
    y: 430,
    route: '/data-exchange/import',
    summary: {
      en: 'Bulk-load employees, the organization and shift, salary and pay item records from Excel.',
      my: 'Excel မှ ဝန်ထမ်း၊ Organization နှင့် Shift/Salary/Pay item မှတ်တမ်းများကို အစုလိုက်ထည့်သည်။',
    },
  },
  {
    id: 'attendance',
    label: 'Attendance',
    icon: 'schedule',
    x: 520,
    y: 30,
    route: '/attendance/overview',
    summary: {
      en: 'Shifts, daily records and overtime requests.',
      my: 'Shift၊ နေ့စဉ်မှတ်တမ်းနှင့် OT တောင်းခံမှု။',
    },
  },
  {
    id: 'leave',
    label: 'Leave',
    icon: 'beach_access',
    x: 520,
    y: 230,
    route: '/leave/applications',
    summary: {
      en: 'Entitlement, applications and approvals.',
      my: 'ခွင့်ရက်၊ ခွင့်တင်ခြင်းနှင့် ခွင့်ပြုချက်။',
    },
  },
  {
    id: 'holidays',
    label: 'Holiday calendar',
    icon: 'event',
    route: '/attendance/holidays',
    x: 760,
    y: 130,
    summary: {
      en: "Public and company holidays used when counting working days; a company holiday counts only for that company's staff.",
      my: 'အလုပ်ရက်ရေတွက်ရာတွင် သုံးသော အများပြည်သူနှင့် ကုမ္ပဏီအားလပ်ရက်များ — ကုမ္ပဏီအားလပ်ရက်ကို ထိုကုမ္ပဏီဝန်ထမ်းများအတွက်သာ ရေတွက်သည်။',
    },
  },
  {
    id: 'salary',
    label: 'Salary setup',
    icon: 'request_quote',
    x: 250,
    y: 430,
    route: '/payroll/employee-salaries',
    summary: {
      en: 'Components, structures and each employee’s basic salary.',
      my: 'Component၊ Structure နှင့် ဝန်ထမ်းတစ်ဦးစီ၏ Basic လစာ။',
    },
  },
  {
    id: 'payroll',
    label: 'Payroll',
    icon: 'payments',
    x: 760,
    y: 360,
    route: '/payroll/processing',
    summary: {
      en: 'Monthly processing, payslips and history.',
      my: 'လစဉ်တွက်ချက်ခြင်း၊ Payslip နှင့် History။',
    },
  },
];

export const MAP_EDGES: readonly MapEdge[] = [
  {
    from: 'organization',
    to: 'employees',
    label: {
      en: 'Company, branch, department, position and grade chosen on the profile',
      my: 'Profile တွင် ရွေးရသော ကုမ္ပဏီ၊ ဘဏ်ခွဲ၊ ဌာန၊ ရာထူးနှင့် Grade',
    },
  },
  {
    from: 'organization',
    to: 'leave',
    label: {
      en: 'The job grade decides which leave policy applies',
      my: 'Job Grade အလိုက် ခွင့် Policy ကို ရွေးသည်',
    },
  },
  {
    from: 'organization',
    to: 'salary',
    label: {
      en: 'The grade’s salary band limits the basic salary',
      my: 'Grade ၏ လစာအကွာအဝေးသည် Basic လစာကို ကန့်သတ်သည်',
    },
  },
  {
    from: 'recruitment',
    to: 'employees',
    manual: true,
    label: {
      en: 'Manual step: after “Selected”, HR registers the person as an employee',
      my: 'လက်ဖြင့်လုပ်ရသည် — “Selected” ဖြစ်ပြီးနောက် HR က ဝန်ထမ်းအဖြစ် စာရင်းသွင်းရသည်',
    },
  },
  {
    from: 'dataexchange',
    to: 'employees',
    label: {
      en: 'Employees imported from Excel after validation',
      my: 'စစ်ဆေးပြီး Excel မှ ကူးထည့်သော ဝန်ထမ်းများ',
    },
  },
  {
    from: 'employees',
    to: 'settings',
    label: {
      en: 'A user account is linked to one employee',
      my: 'User Account တစ်ခုသည် ဝန်ထမ်းတစ်ဦးနှင့် ချိတ်ထားသည်',
    },
  },
  {
    from: 'employees',
    to: 'attendance',
    label: {
      en: 'Shift assignment and daily records belong to the employee',
      my: 'Shift ခွဲပေးမှုနှင့် နေ့စဉ်မှတ်တမ်းများသည် ဝန်ထမ်းနှင့် ပိုင်ဆိုင်သည်',
    },
  },
  {
    from: 'employees',
    to: 'leave',
    label: {
      en: 'Balances and applications belong to the employee',
      my: 'ခွင့်လက်ကျန်နှင့် ခွင့်လျှောက်လွှာများသည် ဝန်ထမ်းနှင့် ပိုင်ဆိုင်သည်',
    },
  },
  {
    from: 'employees',
    to: 'salary',
    label: {
      en: 'Each employee has a salary assignment (set separately)',
      my: 'ဝန်ထမ်းတစ်ဦးစီတွင် လစာသတ်မှတ်ချက်ရှိသည် (သီးခြားသတ်မှတ်ရသည်)',
    },
  },
  {
    from: 'employees',
    to: 'payroll',
    label: {
      en: 'Joining and exit dates decide proration for the month',
      my: 'ဝင်/ထွက်ရက်များက လအတွက် အချိုးကျတွက်ချက်မှုကို ဆုံးဖြတ်သည်',
    },
  },
  {
    from: 'leave',
    to: 'attendance',
    label: {
      en: 'Approved leave turns past attendance records into “On Leave”',
      my: 'ခွင့်ပြုပြီးခွင့်သည် ယခင်တက်ရောက်မှုမှတ်တမ်းများကို “On Leave” ပြောင်းသည်',
    },
  },
  {
    from: 'leave',
    to: 'payroll',
    label: {
      en: 'Approved unpaid leave becomes a deduction',
      my: 'ခွင့်ပြုပြီး လစာမဲ့ခွင့်သည် နုတ်ငွေဖြစ်လာသည်',
    },
  },
  {
    from: 'attendance',
    to: 'payroll',
    label: {
      en: 'Only approved overtime requests are paid, by the overtime policy. Daily records also count for the absence deduction, the attendance bonus and late fines when their rules are on, and for overtime when the policy limits it to the punched time.',
      my: 'ခွင့်ပြုပြီး OT တောင်းခံမှုများကိုသာ Overtime Policy အတိုင်း ပေးသည်။ နေ့စဉ်မှတ်တမ်းကို Absence deduction၊ Attendance bonus နှင့် Late fine စည်းမျဉ်းများ ဖွင့်ထားလျှင်လည်းကောင်း၊ Policy က OT ကို Punch လုပ်သည့်အချိန်အထိ ကန့်သတ်ထားလျှင်လည်းကောင်း ဖတ်သည်။',
    },
  },
  {
    from: 'salary',
    to: 'payroll',
    label: {
      en: 'Basic salary, structure and components',
      my: 'Basic လစာ၊ Structure နှင့် Component များ',
    },
  },
  {
    from: 'holidays',
    to: 'leave',
    label: {
      en: 'Holidays are not counted as leave days',
      my: 'အားလပ်ရက်များကို ခွင့်ရက်အဖြစ် မရေတွက်ပါ',
    },
  },
  {
    from: 'holidays',
    to: 'attendance',
    label: {
      en: 'Holiday punches are shown as Present with a remark',
      my: 'အားလပ်ရက်တွင် Punch လုပ်လျှင် Present နှင့် မှတ်ချက်ပြသည်',
    },
  },
  {
    from: 'holidays',
    to: 'payroll',
    label: {
      en: 'Working days in the month exclude holidays',
      my: 'လအတွင်း အလုပ်ရက်များတွင် အားလပ်ရက်မပါ',
    },
  },
];

export const WORKFLOWS: readonly Workflow[] = [
  {
    id: 'setup',
    title: { en: '1. First-time setup', my: '၁။ ပထမဆုံး Setup' },
    summary: {
      en: 'Do this once, in this order, before adding people.',
      my: 'ဝန်ထမ်းမထည့်မီ ဤအစဉ်အတိုင်း တစ်ကြိမ်လုပ်ပါ။',
    },
    steps: [
      {
        module: 'Organization',
        title: { en: 'Build the structure', my: 'ဖွဲ့စည်းပုံ တည်ဆောက်ပါ' },
        text: {
          en: 'Company → branch → department → section → positions.',
          my: 'Company → Branch → Department → Section → Position။',
        },
        route: '/organization/companies',
      },
      {
        module: 'Organization',
        title: { en: 'Define job grades', my: 'Job Grade သတ်မှတ်ပါ' },
        text: {
          en: 'Each grade has a salary band. Leave policies and salaries use it later.',
          my: 'Grade တိုင်းတွင် လစာအကွာအဝေးရှိသည်။ နောက်ပိုင်း ခွင့် Policy နှင့် လစာတွင် သုံးသည်။',
        },
        route: '/organization/job-grades',
      },
      {
        module: 'Leave',
        title: {
          en: 'Create leave types and policies',
          my: 'ခွင့်အမျိုးအစားနှင့် Policy ဖန်တီးပါ',
        },
        text: {
          en: 'Policies are chosen by job grade, minimum service and monthly accrual.',
          my: 'Policy ကို Job Grade၊ အလုပ်သက်နှင့် လစဉ်စုဆောင်းမှုအလိုက် ရွေးသည်။',
        },
        route: '/leave/policies',
      },
      {
        module: 'Attendance',
        title: { en: 'Define shifts', my: 'Shift များ သတ်မှတ်ပါ' },
        text: {
          en: 'Working hours and rules that decide Present, Late and overtime.',
          my: 'Present၊ Late နှင့် OT ကို ဆုံးဖြတ်သော အလုပ်ချိန်နှင့် စည်းမျဉ်းများ။',
        },
        route: '/attendance/shifts',
      },
      {
        module: 'Payroll',
        title: {
          en: 'Create salary components and structures',
          my: 'Salary Component နှင့် Structure ဖန်တီးပါ',
        },
        text: {
          en: 'Earnings and deductions, grouped into reusable structures.',
          my: 'ဝင်ငွေ/နုတ်ငွေများကို ပြန်သုံးနိုင်သော Structure အဖြစ် စုစည်းပါ။',
        },
        route: '/payroll/salary-components',
      },
      {
        module: 'Payroll',
        title: { en: 'Set the overtime policies', my: 'Overtime Policy သတ်မှတ်ပါ' },
        text: {
          en: 'A policy for everyone is ready (1.5 times the hourly rate). Add one for a company, grade or employment type that is paid differently.',
          my: 'အားလုံးအတွက် Policy (နာရီစားနှုန်း ၁.၅ ဆ) အသင့်ရှိသည်။ ကွဲပြားစွာပေးသော ကုမ္ပဏီ၊ Grade သို့မဟုတ် Employment Type အတွက် ထည့်ပါ။',
        },
        route: '/payroll/overtime-policies',
      },
      {
        module: 'Settings',
        title: { en: 'Create users and roles', my: 'User နှင့် Role ဖန်တီးပါ' },
        text: {
          en: 'Give people accounts. In the demo build permissions are simulated; with the API the server enforces them.',
          my: 'လူများအတွက် Account ပေးပါ။ Demo Build တွင် Permission သည် နမူနာသာ၊ API ဖြင့်သုံးလျှင် Server က ကန့်သတ်သည်။',
        },
        route: '/settings/users',
      },
    ],
  },
  {
    id: 'hire',
    title: { en: '2. Hire to first payday', my: '၂။ ခန့်အပ်ခြင်းမှ ပထမလစာအထိ' },
    summary: {
      en: 'From an open vacancy to a person who can be paid. Steps 6–8 are done by hand.',
      my: 'လစ်လပ်ချက်ဖွင့်ခြင်းမှ လစာပေးနိုင်သည့်အထိ။ အဆင့် ၆–၈ ကို လက်ဖြင့်လုပ်ရသည်။',
    },
    steps: [
      {
        module: 'Recruitment',
        title: { en: 'Create and publish a job opening', my: 'Job Opening ဖန်တီး၍ Publish လုပ်ပါ' },
        text: {
          en: 'Starts as Draft. Only Open openings accept applications.',
          my: 'Draft ဖြင့်စသည်။ Open ဖြစ်သော Opening တွင်သာ လျှောက်လွှာလက်ခံသည်။',
        },
        route: '/recruitment/job-openings',
      },
      {
        module: 'Recruitment',
        title: { en: 'Add candidates and screen them', my: 'Candidate ထည့်၍ Screening လုပ်ပါ' },
        text: {
          en: 'One application per candidate per opening. Rejecting needs a reason.',
          my: 'Candidate တစ်ဦးလျှင် Opening တစ်ခုအတွက် လျှောက်လွှာတစ်ခု။ ပယ်ချလျှင် အကြောင်းပြချက်လို။',
        },
        route: '/recruitment/candidates',
      },
      {
        module: 'Recruitment',
        title: {
          en: 'Schedule and complete the interview',
          my: 'အင်တာဗျူးချိန်း၍ ပြီးဆုံးအောင်လုပ်ပါ',
        },
        text: {
          en: 'An interviewer cannot be double-booked. Completing needs a score (1–5) and a recommendation.',
          my: 'Interviewer ကို နှစ်နေရာမချိန်းနိုင်။ ပြီးဆုံးရန် ရမှတ် (၁–၅) နှင့် အကြံပြုချက်လို။',
        },
        route: '/recruitment/interviews',
      },
      {
        module: 'Recruitment',
        title: { en: 'Select the candidate', my: 'Candidate ကို ရွေးချယ်ပါ' },
        text: {
          en: 'Needs a completed interview with “Hire” or “Strong hire” and a free vacancy.',
          my: '“Hire” သို့ “Strong hire” ပါသော အင်တာဗျူးပြီးခြင်းနှင့် လစ်လပ်နေသောနေရာ လို။',
        },
        route: '/recruitment/pipeline',
      },
      {
        module: 'Employees',
        title: {
          en: 'Register the employee (manual)',
          my: 'ဝန်ထမ်းအဖြစ် စာရင်းသွင်းပါ (လက်ဖြင့်)',
        },
        text: {
          en: 'Recruitment does not create the employee automatically. HR adds the profile (status Probation).',
          my: 'Recruitment က ဝန်ထမ်းကို အလိုအလျောက်မဖန်တီးပါ။ HR က Profile ထည့်ရသည် (Status Probation)။',
        },
        route: '/employees/new',
      },
      {
        module: 'Payroll',
        title: { en: 'Assign a salary (manual)', my: 'လစာသတ်မှတ်ပါ (လက်ဖြင့်)' },
        text: {
          en: 'Basic salary must stay inside the job grade’s band. Without it the employee is skipped in payroll.',
          my: 'Basic လစာသည် Job Grade ၏ အကွာအဝေးအတွင်း ရှိရမည်။ မသတ်မှတ်လျှင် Payroll တွင် ကျော်သွားမည်။',
        },
        route: '/payroll/employee-salaries',
      },
      {
        module: 'Attendance',
        title: { en: 'Assign a shift (manual)', my: 'Shift ခွဲပေးပါ (လက်ဖြင့်)' },
        text: {
          en: 'So daily records and the weekly schedule work for the new employee.',
          my: 'ဝန်ထမ်းအသစ်အတွက် နေ့စဉ်မှတ်တမ်းနှင့် အပတ်စဉ်ဇယား အလုပ်လုပ်စေရန်။',
        },
        route: '/attendance/shift-assignment',
      },
      {
        module: 'Payroll',
        title: { en: 'Included in the next payroll', my: 'နောက်လစာတွက်ချက်မှုတွင် ပါဝင်မည်' },
        text: {
          en: 'The first month is prorated by calendar days from the joining date, unless the company’s salary proration rule says otherwise.',
          my: 'ပထမလကို ဝင်ရက်မှစ၍ ပြက္ခဒိန်ရက်အလိုက် (သို့မဟုတ် ကုမ္ပဏီ၏ Salary Proration စည်းမျဉ်းအတိုင်း) အချိုးကျတွက်ချက်သည်။',
        },
        route: '/payroll/processing',
      },
    ],
  },
  {
    id: 'leave',
    title: { en: '3. A leave request', my: '၃။ ခွင့်တောင်းဆိုမှု' },
    summary: {
      en: 'What happens from applying to the effect on attendance and pay.',
      my: 'ခွင့်တင်ခြင်းမှ တက်ရောက်မှုနှင့် လစာအပေါ် သက်ရောက်မှုအထိ။',
    },
    steps: [
      {
        module: 'Leave',
        title: { en: 'Apply for leave', my: 'ခွင့်လျှောက်ပါ' },
        text: {
          en: 'Days count working days only (no weekends or holidays), or 0.5 for a half day. Overlaps and ineligible leave types are refused.',
          my: 'အလုပ်ရက်သာ ရေတွက်သည် (စနေ၊ တနင်္ဂနွေ၊ အားလပ်ရက်မပါ)၊ တစ်ဝက်ခွင့်ဆိုလျှင် ၀.၅။ ထပ်နေခြင်းနှင့် အရည်အချင်းမပြည့်သော ခွင့်ကို ပယ်သည်။',
        },
        route: '/leave/applications',
      },
      {
        module: 'Leave',
        title: { en: 'Submit', my: 'Submit လုပ်ပါ' },
        text: {
          en: 'Checked against the balance; a required document must be attached.',
          my: 'လက်ကျန်နှင့် တိုက်စစ်သည်၊ လိုအပ်သော စာရွက်တွဲရမည်။',
        },
        route: '/leave/applications',
      },
      {
        module: 'Leave',
        title: { en: 'Approve or reject', my: 'ခွင့်ပြု သို့ ပယ်ချပါ' },
        text: {
          en: 'Handled in the approvals queue by someone other than the applicant.',
          my: 'လျှောက်ထားသူမဟုတ်သူက Approvals Queue တွင် ဆုံးဖြတ်သည်။',
        },
        route: '/leave/approvals',
      },
      {
        module: 'Attendance',
        title: { en: 'Attendance is updated', my: 'တက်ရောက်မှု ပြောင်းလဲသည်' },
        text: {
          en: 'Past working days in the range become “On Leave”. Future days get no record yet.',
          my: 'အပိုင်းအခြားအတွင်း ကျော်လွန်ပြီးသော အလုပ်ရက်များသည် “On Leave” ဖြစ်သွားသည်။ အနာဂတ်ရက်များတွင် မှတ်တမ်းမရှိသေးပါ။',
        },
        route: '/attendance/records',
      },
      {
        module: 'Payroll',
        title: { en: 'Unpaid leave reduces pay', my: 'လစာမဲ့ခွင့်က လစာကို လျှော့စေသည်' },
        text: {
          en: 'At processing, approved unpaid days are deducted at the daily rate.',
          my: 'Process လုပ်ချိန်တွင် ခွင့်ပြုပြီး လစာမဲ့ရက်များကို နေ့ပျမ်းမျှလစာဖြင့် နုတ်သည်။',
        },
        route: '/payroll/processing',
      },
    ],
  },
  {
    id: 'month',
    title: { en: '4. The monthly cycle', my: '၄။ လစဉ်လုပ်ငန်းစဉ်' },
    summary: {
      en: 'What HR does every month, from daily records to the payslip.',
      my: 'နေ့စဉ်မှတ်တမ်းမှ Payslip အထိ HR လစဉ်လုပ်ရသည်များ။',
    },
    steps: [
      {
        module: 'Attendance',
        title: { en: 'Daily records build up', my: 'နေ့စဉ်မှတ်တမ်းများ စုဆောင်းသည်' },
        text: {
          en: 'Check in/out creates the day’s record from the shift rules. Fix mistakes through an approved adjustment, also for a day without a record or, with a bulk adjustment, for many employees at once.',
          my: 'Check in/out က Shift စည်းမျဉ်းအလိုက် မှတ်တမ်းဖန်တီးသည်။ အမှားများကို ခွင့်ပြုချက်ပါ Adjustment ဖြင့် ပြင်ပါ — မှတ်တမ်းမရှိသောရက်အတွက်လည်းကောင်း၊ Bulk adjustment ဖြင့် ဝန်ထမ်းများစွာအတွက် တစ်ပြိုင်နက်လည်းကောင်း။',
        },
        route: '/attendance/records',
      },
      {
        module: 'Attendance',
        title: { en: 'Approve overtime', my: 'OT ကို ခွင့်ပြုပါ' },
        text: {
          en: 'Extra hours are paid only if an overtime request is approved, at the rates of the overtime policy.',
          my: 'အချိန်ပို ခွင့်ပြုထားမှသာ ပိုက်ဆံပေးသည်။',
        },
        route: '/attendance/overtime',
      },
      {
        module: 'Leave',
        title: { en: 'Approve pending leave', my: 'စောင့်ဆိုင်းနေသော ခွင့်များကို ဆုံးဖြတ်ပါ' },
        text: {
          en: 'Do this before processing: later approvals do not change payslips already made.',
          my: 'Process မလုပ်မီ လုပ်ပါ — နောက်မှ ခွင့်ပြုလျှင် ထုတ်ပြီး Payslip မပြောင်းပါ။',
        },
        route: '/leave/approvals',
      },
      {
        module: 'Payroll',
        title: { en: 'Create the month’s period', my: 'လအတွက် Period ဖန်တီးပါ' },
        text: {
          en: 'One per month, not in the future, and earlier months must be finished first.',
          my: 'တစ်လလျှင် တစ်ခု၊ အနာဂတ်မဖြစ်ရ၊ အရင်လများ မပြီးမချင်း မလုပ်နိုင်။',
        },
        route: '/payroll/processing',
      },
      {
        module: 'Payroll',
        title: { en: 'Process', my: 'Process လုပ်ပါ' },
        text: {
          en: 'Uses salary, joining/exit dates, unpaid leave, approved overtime and holidays. Employees without a salary are skipped with a warning.',
          my: 'လစာ၊ ဝင်/ထွက်ရက်၊ လစာမဲ့ခွင့်၊ ခွင့်ပြုပြီး OT နှင့် အားလပ်ရက်ကို သုံးသည်။ လစာမရှိသူကို သတိပေးချက်နှင့် ကျော်သည်။',
        },
        route: '/payroll/processing',
      },
      {
        module: 'Payroll',
        title: { en: 'Review and approve', my: 'စစ်ဆေး၍ Approve လုပ်ပါ' },
        text: {
          en: 'Check each employee’s gross, deductions and net. Something wrong? Return the period to draft and process again.',
          my: 'ဝန်ထမ်းတစ်ဦးစီ၏ Gross၊ Deduction၊ Net ကို စစ်ပါ။ မှားလျှင် Draft သို့ပြန်ပြီး ပြန်တွက်ပါ။',
        },
        route: '/payroll/processing',
      },
      {
        module: 'Payroll',
        title: { en: 'Mark as paid', my: 'Mark as paid လုပ်ပါ' },
        text: {
          en: 'Records the status only; no money moves. After this the period is final.',
          my: 'Status ကိုသာ မှတ်သည်၊ ငွေမလွှဲပါ။ ထို့နောက် Period သည် အပြီးအပိုင်။',
        },
        route: '/payroll/processing',
      },
      {
        module: 'Payroll',
        title: { en: 'Payslips and history', my: 'Payslip နှင့် History' },
        text: {
          en: 'Payslips are snapshots that can be viewed and printed (one, or the whole period from Payroll Review). History compares gross and net by month.',
          my: 'Payslip သည် Snapshot ဖြစ်ပြီး ကြည့်/ပရင့်ထုတ်နိုင်သည် (တစ်စောင်၊ သို့မဟုတ် Payroll Review မှ Period တစ်ခုလုံး)။ History တွင် လအလိုက် Gross/Net နှိုင်းယှဉ်နိုင်သည်။',
        },
        route: '/payroll/payslips',
      },
    ],
  },
  {
    id: 'kpi-plan',
    title: { en: '5. A KPI plan and its review', my: '၅။ KPI Plan နှင့် ၎င်း၏ Review' },
    summary: {
      en: 'How HR prepares each employee’s KPIs for an evaluation period, the employee submits results, the manager reviews them and HR gives the final review.',
      my: 'Evaluation Period တစ်ခုအတွက် ဝန်ထမ်းတစ်ဦးချင်းစီ၏ KPI များကို HR ပြင်ဆင်ပုံ၊ ဝန်ထမ်းက ရလဒ် Submit လုပ်ပုံ၊ Manager က Review လုပ်ပုံနှင့် HR က Final review ပေးပုံ။',
    },
    steps: [
      {
        module: 'Performance',
        title: { en: 'Set up the KPIs', my: 'KPI များကို Setup လုပ်ပါ' },
        text: {
          en: 'Categories, then reusable templates with their scoring method, default target and weight.',
          my: 'Category များ၊ ထို့နောက် Scoring Method၊ ပုံသေ Target နှင့် Weight ပါသော ပြန်သုံးနိုင်သည့် Template များ။',
        },
        route: '/performance/templates',
      },
      {
        module: 'Performance',
        title: { en: 'Create the period', my: 'Period ဖန်တီးပါ' },
        text: {
          en: 'One company, one type, dates that do not overlap another period of that type. It starts as Draft.',
          my: 'ကုမ္ပဏီတစ်ခု၊ အမျိုးအစားတစ်ခု၊ အမျိုးအစားတူ အခြား Period နှင့် ရက်မထပ်ရ။ Draft အဖြစ် စတင်သည်။',
        },
        route: '/performance/periods',
      },
      {
        module: 'Performance',
        title: { en: 'Assign KPIs', my: 'KPI များ Assign လုပ်ပါ' },
        text: {
          en: 'To one employee or in bulk. The template is copied into the scorecard, which starts in Planning.',
          my: 'ဝန်ထမ်းတစ်ဦးချင်း သို့ အစုလိုက်။ Template ကို Scorecard ထဲ ကူးထည့်ပြီး Scorecard သည် Planning ဖြင့် စတင်သည်။',
        },
        route: '/performance/assignments',
      },
      {
        module: 'Performance',
        title: { en: 'Finalize the plan', my: 'Plan ကို Finalize လုပ်ပါ' },
        text: {
          en: 'Only at exactly 100% weight. The employee’s current manager becomes the reviewer and the scorecard moves to Draft.',
          my: 'Weight ၁၀၀% အတိအကျတွင်သာ။ ဝန်ထမ်း၏ လက်ရှိ Manager က Reviewer ဖြစ်လာပြီး Scorecard သည် Draft သို့ ရောက်သည်။',
        },
        route: '/performance/assignments',
      },
      {
        module: 'Performance',
        title: { en: 'Activate the period', my: 'Period ကို Activate လုပ်ပါ' },
        text: {
          en: 'Employees can then enter and submit results.',
          my: 'ထို့နောက် ဝန်ထမ်းများ ရလဒ်ထည့်ပြီး Submit လုပ်နိုင်သည်။',
        },
        route: '/performance/periods',
      },
      {
        module: 'Performance',
        title: { en: 'The employee submits', my: 'ဝန်ထမ်းက Submit လုပ်သည်' },
        text: {
          en: 'In My KPIs: an actual and a comment per KPI, evidence files if any, Save draft, then Submit once every KPI has a result. The server calculates the score. After the due date the submission is marked Late.',
          my: 'My KPIs တွင် — KPI တစ်ခုစီအတွက် Actual နှင့် Comment၊ ရှိလျှင် Evidence ဖိုင်များ၊ Save draft၊ KPI တိုင်းတွင် ရလဒ်ရှိမှ Submit။ Server က ရမှတ်ကို တွက်သည်။ Due date ကျော်လျှင် Late ဟု မှတ်သည်။',
        },
        route: '/performance/my-kpis',
      },
      {
        module: 'Performance',
        title: { en: 'The manager reviews', my: 'Manager က Review လုပ်သည်' },
        text: {
          en: 'In Reviews: start the review, rate each KPI 1 to 5 with feedback, then Approve, Return for revision (with a reason; the employee corrects and resubmits) or Reject (with a reason; final). Nobody reviews their own scorecard.',
          my: 'Reviews တွင် — Review စတင်၊ KPI တစ်ခုချင်းကို 1 မှ 5 Rating နှင့် Feedback ပေးပြီး Approve၊ Return for revision (အကြောင်းပြချက်ဖြင့် — ဝန်ထမ်းက ပြင်ပြီး ထပ် Submit) သို့ Reject (အကြောင်းပြချက်ဖြင့် — အပြီးသတ်)။ ကိုယ့် Scorecard ကို ကိုယ်တိုင် Review မလုပ်ရ။',
        },
        route: '/performance/reviews',
      },
      {
        module: 'Performance',
        title: { en: 'HR gives the final review', my: 'HR က Final review ပေးသည်' },
        text: {
          en: 'Only when the period asks for it: the Approved scorecard waits in HR’s Reviews, where another HR person than the approver finalizes, returns or rejects it. Otherwise approval finalizes at once.',
          my: 'Period က လိုအပ်မှသာ — Approved Scorecard သည် HR ၏ Reviews တွင် စောင့်ပြီး Approve လုပ်ခဲ့သူမဟုတ်သော HR က Finalize၊ Return သို့ Reject လုပ်သည်။ မဟုတ်လျှင် Approve လုပ်သည်နှင့် ချက်ချင်း Finalize ဖြစ်သည်။',
        },
        route: '/performance/reviews',
      },
      {
        module: 'Performance',
        title: {
          en: 'Complete and close the period',
          my: 'Period ကို Complete နှင့် Close လုပ်ပါ',
        },
        text: {
          en: 'Complete it when results are in (reviews can still finish), and Close it when everything is final.',
          my: 'ရလဒ်များ ရောက်ပြီးလျှင် Complete လုပ်ပါ (Review များ ဆက်ပြီးနိုင်သည်)၊ အားလုံးပြီးဆုံးလျှင် Close လုပ်ပါ။',
        },
        route: '/performance/periods',
      },
      {
        module: 'Performance',
        title: { en: 'Read the results', my: 'ရလဒ်များကို ကြည့်ပါ' },
        text: {
          en: 'The KPI Dashboard shows the period at a glance (yours, your team’s or, for HR, everyone’s) and Reports list the details, export them to Excel or print them. Averages and rankings count Finalized scorecards only.',
          my: 'KPI Dashboard သည် Period ကို တစ်ချက်တည်းမြင်စေပြီး (ကိုယ့်ဟာ၊ အဖွဲ့၏ဟာ သို့ HR အတွက် အားလုံး) Reports က အသေးစိတ်ကို ပြ၊ Excel သို့ ထုတ်၊ Print လုပ်နိုင်သည်။ ပျမ်းမျှနှင့် Ranking များသည် Finalized Scorecard များကိုသာ ရေတွက်သည်။',
        },
        route: '/performance/dashboard',
      },
    ],
  },
  {
    id: 'grievance',
    title: {
      en: '6. A grievance from report to resolution',
      my: '၆။ Grievance တစ်ခု တင်ပြချက်မှ ဖြေရှင်းချက်အထိ',
    },
    summary: {
      en: 'How an employee raises a grievance (named or anonymous), HR handles it, an investigator looks into it and a reviewer approves the resolution.',
      my: 'ဝန်ထမ်းက Grievance (အမည်ဖြင့် သို့ အမည်မဖော်ဘဲ) တင်ပြပုံ၊ HR က ကိုင်တွယ်ပုံ၊ Investigator က စုံစမ်းပုံနှင့် Reviewer က Resolution ကို Approve လုပ်ပုံ။',
    },
    steps: [
      {
        module: 'Grievances',
        title: { en: 'The employee reports', my: 'ဝန်ထမ်းက တင်ပြသည်' },
        text: {
          en: 'In My Grievances: a category, what happened, files if any, named or anonymous (where the category allows it), the declaration, then Submit. The case gets its number and HR is told. When an employee tells HR in person, by phone, email or letter, HR can record it in their name with Record grievance in Case Management.',
          my: 'My Grievances တွင် — Category၊ ဖြစ်ရပ်၊ ရှိလျှင် ဖိုင်များ၊ အမည်ဖြင့် သို့ အမည်မဖော် (Category ခွင့်ပြုလျှင်)၊ Declaration ပြီးမှ Submit။ Case နံပါတ်ရပြီး HR ကို အကြောင်းကြားသည်။ ဝန်ထမ်းက HR ထံ နှုတ်ဖြင့် သို့ စာဖြင့် တင်ပြလျှင် HR က Case Management ရှိ Record grievance ဖြင့် ၎င်း၏ အမည်ဖြင့် မှတ်တမ်းတင်နိုင်သည်။',
        },
        route: '/grievances/my',
      },
      {
        module: 'Grievances',
        title: { en: 'HR acknowledges and triages', my: 'HR က Acknowledge နှင့် Triage လုပ်သည်' },
        text: {
          en: 'In Case Management: a priority and a target date (Critical escalates to the reviewers at once), then the subject employee, involved department and legal hold if needed. HR may also reject the case with a reason.',
          my: 'Case Management တွင် — Priority နှင့် Target date (Critical ဆိုလျှင် Reviewer များထံ ချက်ချင်း Escalate)၊ လိုအပ်လျှင် Subject employee၊ ဌာနနှင့် Legal hold။ HR က အကြောင်းပြချက်ဖြင့် Reject လည်း လုပ်နိုင်သည်။',
        },
        route: '/grievances/cases',
      },
      {
        module: 'Grievances',
        title: { en: 'HR assigns an investigator', my: 'HR က Investigator Assign လုပ်သည်' },
        text: {
          en: 'A Lead (and members if needed). Nobody investigates a case about them or that they submitted by name.',
          my: 'Lead တစ်ဦး (လိုအပ်လျှင် Member များ)။ ကိုယ့်အကြောင်းဖြစ်သော သို့ ကိုယ်တိုင် အမည်ဖြင့် တင်ပြခဲ့သော Case ကို မည်သူမျှ Investigate မလုပ်ရ။',
        },
        route: '/grievances/cases',
      },
      {
        module: 'Grievances',
        title: { en: 'The investigation', my: 'စုံစမ်းစစ်ဆေးခြင်း' },
        text: {
          en: 'In Investigations: start it, record interviews, notes and findings, ask the employee for information (the case waits for the answer), then the Lead proposes a resolution.',
          my: 'Investigations တွင် — စတင်၊ Interview၊ Note နှင့် Finding မှတ်တမ်းတင်၊ ဝန်ထမ်းထံ အချက်အလက်တောင်း (Case သည် အဖြေကိုစောင့်သည်) ပြီးနောက် Lead က Resolution အဆိုပြုသည်။',
        },
        route: '/grievances/investigations',
      },
      {
        module: 'Grievances',
        title: { en: 'A reviewer decides', my: 'Reviewer က ဆုံးဖြတ်သည်' },
        text: {
          en: 'In Reviews: approve, choosing whether the employee sees the summary, or send the proposal back with a reason. The proposer cannot decide.',
          my: 'Reviews တွင် — ဝန်ထမ်းက Summary မြင်မမြင် ရွေးပြီး Approve လုပ်ပါ၊ သို့ အကြောင်းပြချက်ဖြင့် Proposal ကို ပြန်ပို့ပါ။ အဆိုပြုသူက မဆုံးဖြတ်ရ။',
        },
        route: '/grievances/reviews',
      },
      {
        module: 'Grievances',
        title: {
          en: 'Close, follow up and read the figures',
          my: 'Close၊ ဆက်လက်လုပ်ဆောင်ပြီး ကိန်းဂဏန်းကြည့်ပါ',
        },
        text: {
          en: 'HR closes the resolved case and tracks corrective actions. The Dashboard and Reports show the figures without singling anyone out; archive Closed or Rejected cases when they are no longer needed (not under legal hold).',
          my: 'HR က Resolve ပြီး Case ကို Close လုပ်ကာ Corrective action များကို ခြေရာခံသည်။ Dashboard နှင့် Reports က မည်သူ့ကိုမျှ ခွဲထုတ်မပြဘဲ ကိန်းဂဏန်းများ ပြသည် — မလိုတော့သော Closed သို့ Rejected Case များကို Archive လုပ်ပါ (Legal hold မရှိလျှင်)။',
        },
        route: '/grievances/dashboard',
      },
    ],
  },
];
