import type { Bilingual, GuideSection, GuideStep, ModuleGuide } from './module-guides';

const b = (en: string, my: string): Bilingual => ({ en, my });

const step = (
  title: Bilingual,
  text: Bilingual,
  route?: string,
  routeLabel?: string,
): GuideStep => ({ title, text, route, routeLabel });

const section = (title: Bilingual, who: Bilingual, steps: GuideStep[]): GuideSection => ({
  title,
  who,
  steps,
});

const HR = b('HR administrator', 'HR စီမံခန့်ခွဲသူ');
const EVERYONE = b('Everyone', 'လူတိုင်း');

/** User guides of the modules other than Leave (see MODULE_GUIDES). */
export const OTHER_GUIDES: Readonly<Record<string, ModuleGuide>> = {
  organization: {
    intro: b(
      'Organization describes how the group is built: companies, then branches, departments and sections, and the jobs people hold. Set it up from the top down, because each level sits under the one above it.',
      'Organization မှာ အုပ်စုတစ်ခုလုံးရဲ့ ဖွဲ့စည်းပုံကို သတ်မှတ်ပါတယ်။ ကုမ္ပဏီ၊ ဌာနခွဲ၊ ဌာန၊ ဌာနခွဲငယ်နဲ့ ရာထူးတွေ ဖြစ်ပါတယ်။ အဆင့်တစ်ခုစီက အပေါ်အဆင့်အောက်မှာ ရှိတာမို့ အပေါ်ကနေ အောက်ကို စီစဉ်ပါ။',
    ),
    sections: [
      section(b('1. Build the structure', '၁။ ဖွဲ့စည်းပုံ တည်ဆောက်ခြင်း'), HR, [
        step(
          b('Add the companies', 'ကုမ္ပဏီများ ထည့်ပါ'),
          b(
            'A company is a legal entity that employs people. Everything else sits under one.',
            'ကုမ္ပဏီဆိုတာ လူတွေကို ခန့်ထားတဲ့ ဥပဒေကြောင်းအရ အဖွဲ့အစည်းပါ။ တခြားအရာအားလုံးက ကုမ္ပဏီတစ်ခုအောက်မှာ ရှိပါတယ်။',
          ),
          '/organization/companies',
          'Companies',
        ),
        step(
          b('Add branches, departments and sections', 'ဌာနခွဲ၊ ဌာန၊ ဌာနခွဲငယ်များ ထည့်ပါ'),
          b(
            'Branches are offices or sites of a company. Departments are teams inside a branch. Sections are smaller units inside a department.',
            'ဌာနခွဲက ကုမ္ပဏီရဲ့ ရုံးခန်း သို့မဟုတ် နေရာပါ။ ဌာနက ဌာနခွဲထဲက အဖွဲ့တွေပါ။ ဌာနခွဲငယ်က ဌာနထဲက ပိုသေးတဲ့ ယူနစ်တွေပါ။',
          ),
          '/organization/branches',
          'Branches',
        ),
      ]),
      section(b('2. Define the jobs', '၂။ ရာထူးများ သတ်မှတ်ခြင်း'), HR, [
        step(
          b('Add job grades', 'ရာထူးအဆင့်များ ထည့်ပါ'),
          b(
            'Grades are the levels used for pay and seniority. Add them before positions.',
            'အဆင့်တွေက လစာနဲ့ အကြီးအငယ်ကို ဖော်ပြတဲ့ level တွေပါ။ ရာထူးမတိုင်ခင် ထည့်ပါ။',
          ),
          '/organization/job-grades',
          'Job Grades',
        ),
        step(
          b('Add positions', 'ရာထူးများ ထည့်ပါ'),
          b(
            'Positions are the job titles people hold, such as Accountant, linked to a grade.',
            'ရာထူးတွေက လူတွေ ကိုင်ထားတဲ့ ရာထူးအမည်တွေ (ဥပမာ စာရင်းကိုင်) ဖြစ်ပြီး အဆင့်တစ်ခုနဲ့ ချိတ်ထားပါတယ်။',
          ),
          '/organization/positions',
          'Positions',
        ),
      ]),
      section(b('3. See who reports to whom', '၃။ ဘယ်သူ ဘယ်သူ့ကို တင်ပြရလဲ ကြည့်ခြင်း'), EVERYONE, [
        step(
          b('Open the reporting structure', 'Reporting structure ကို ဖွင့်ပါ'),
          b(
            'It shows who reports to whom, from each company down to every employee.',
            'ကုမ္ပဏီတစ်ခုစီကနေ ဝန်ထမ်းတစ်ယောက်ချင်းစီအထိ ဘယ်သူက ဘယ်သူ့ကို တင်ပြရလဲ ပြပါတယ်။',
          ),
          '/organization/reporting-structure',
          'Reporting Structure',
        ),
      ]),
    ],
    tips: [
      b(
        'Set up companies first. Employees, shifts and pay all depend on the structure.',
        'ကုမ္ပဏီကို အရင်သတ်မှတ်ပါ။ ဝန်ထမ်း၊ အလုပ်ချိန်နဲ့ လစာတွေက ဒီဖွဲ့စည်းပုံပေါ်မှာ မူတည်ပါတယ်။',
      ),
    ],
  },

  people: {
    intro: b(
      'People holds every employee record: hiring, documents and exits. Start a record when someone is hired and keep it up to date from there.',
      'People မှာ ဝန်ထမ်းမှတ်တမ်းအားလုံး ရှိပါတယ်။ ခန့်ထားခြင်း၊ စာရွက်စာတမ်းနဲ့ အလုပ်ထွက်ခြင်းတွေပါ။ လူတစ်ယောက်ကို ခန့်တဲ့အခါ မှတ်တမ်းဖွင့်ပြီး ထိုနေရာကနေ ပြင်ဆင်ထိန်းသိမ်းပါ။',
    ),
    sections: [
      section(b('1. Hire someone', '၁။ ဝန်ထမ်းသစ် ခန့်ခြင်း'), HR, [
        step(
          b('Add the employee', 'ဝန်ထမ်းကို ထည့်ပါ'),
          b(
            'Press "Add employee" and fill in the personal, job and pay details. Make sure the company, department and position already exist in Organization.',
            '"Add employee" ကိုနှိပ်ပြီး ကိုယ်ရေး၊ အလုပ်နဲ့ လစာအချက်အလက်တွေ ဖြည့်ပါ။ ကုမ္ပဏီ၊ ဌာနနဲ့ ရာထူးတွေ Organization ထဲမှာ ရှိပြီးသား ဖြစ်ရပါမယ်။',
          ),
          '/employees/new',
          'Add Employee',
        ),
        step(
          b('Attach documents', 'စာရွက်စာတမ်းများ တွဲပါ'),
          b(
            'Store contracts, IDs and other files against the employee.',
            'စာချုပ်၊ မှတ်ပုံတင်နဲ့ တခြားဖိုင်တွေကို ဝန်ထမ်းအမည်အောက်မှာ သိမ်းပါ။',
          ),
          '/employees/documents',
          'Documents',
        ),
      ]),
      section(b('2. Keep records up to date', '၂။ မှတ်တမ်းများ မြှင့်တင်ထားခြင်း'), HR, [
        step(
          b('Find and open an employee', 'ဝန်ထမ်းကို ရှာပြီး ဖွင့်ပါ'),
          b(
            'The employee list has search and export. Open a row to see or change the record.',
            'ဝန်ထမ်းစာရင်းမှာ ရှာဖွေခြင်းနဲ့ export လုပ်ခြင်း ရှိပါတယ်။ အတန်းတစ်ခုကိုဖွင့်ပြီး မှတ်တမ်းကို ကြည့်ပါ၊ ပြင်ပါ။',
          ),
          '/employees/list',
          'Employee List',
        ),
      ]),
      section(b('3. When someone leaves', '၃။ အလုပ်ထွက်သည့်အခါ'), HR, [
        step(
          b('Mark "Do not rehire" if needed', 'လိုရင် "Do not rehire" မှတ်ပါ'),
          b(
            'People who must not be hired again are listed here, so a future hire can be checked against it.',
            'ထပ်မခန့်ရတဲ့သူတွေကို ဒီမှာ စာရင်းသွင်းပါတယ်။ နောက်ပိုင်း ခန့်ချိန်မှာ ဒီစာရင်းနဲ့ တိုက်စစ်နိုင်ပါတယ်။',
          ),
          '/employees/do-not-rehire',
          'Do Not Rehire',
        ),
      ]),
    ],
    tips: [
      b(
        'Keep the record accurate: attendance, leave and payroll all read from it.',
        'မှတ်တမ်းကို မှန်ကန်အောင်ထားပါ။ ရက်ပတ်စဉ်တက်ခြင်း၊ ခွင့်နဲ့ လစာတွေက ဒီမှတ်တမ်းကို ဖတ်ပါတယ်။',
      ),
    ],
  },

  attendance: {
    intro: b(
      'Attendance records who worked and when. HR defines the shifts and who works them, employees check in and out, and exceptions and corrections are reviewed afterwards.',
      'Attendance မှာ ဘယ်သူ ဘယ်အချိန် အလုပ်လုပ်လဲ မှတ်တမ်းတင်ပါတယ်။ HR က အလုပ်ချိန်နဲ့ ဘယ်သူ ဘယ်အချိန်လုပ်မလဲ သတ်မှတ်ပြီး၊ ဝန်ထမ်းတွေက check in/out လုပ်ကာ၊ ချို့ယွင်းချက်နဲ့ ပြင်ဆင်မှုတွေကို နောက်မှ စစ်ဆေးပါတယ်။',
    ),
    sections: [
      section(b('1. Set up working time', '၁။ အလုပ်ချိန် သတ်မှတ်ခြင်း'), HR, [
        step(
          b('Create the shifts', 'Shift များ ဖန်တီးပါ'),
          b(
            'A shift is the working hours, breaks and grace time. Add a rotation pattern if people alternate, such as day then night.',
            'Shift ဆိုတာ အလုပ်ချိန်၊ နားချိန်နဲ့ grace time ပါ။ နေ့ပြီးညလို ပြောင်းလုပ်ရရင် rotation pattern ထပ်ထည့်ပါ။',
          ),
          '/attendance/shifts',
          'Shifts',
        ),
        step(
          b('Add the holidays', 'ရုံးပိတ်ရက်များ ထည့်ပါ'),
          b(
            'Enter the public and company holidays for the year.',
            'တစ်နှစ်စာ အများပြည်သူနဲ့ ကုမ္ပဏီ ရုံးပိတ်ရက်တွေ ထည့်ပါ။',
          ),
          '/attendance/holidays',
          'Holidays',
        ),
        step(
          b('Assign shifts to employees', 'ဝန်ထမ်းများကို Shift သတ်မှတ်ပါ'),
          b(
            'Choose which shift or rotation each employee works. The schedule then shows who works when, day by day.',
            'ဝန်ထမ်းတစ်ယောက်ချင်းစီ ဘယ် shift သို့မဟုတ် rotation လုပ်မလဲ ရွေးပါ။ ထို့နောက် schedule မှာ ဘယ်သူ ဘယ်အချိန်လုပ်လဲ ရက်အလိုက် မြင်ရပါမယ်။',
          ),
          '/attendance/shift-assignment',
          'Shift Assignment',
        ),
      ]),
      section(b('2. Record the day', '၂။ နေ့စဉ် မှတ်တမ်းတင်ခြင်း'), b('Employee', 'ဝန်ထမ်း'), [
        step(
          b('Check in and out', 'Check in / out လုပ်ပါ'),
          b(
            'Record the start and the end of the working day.',
            'အလုပ်ချိန်စတာနဲ့ ပြီးတာကို မှတ်တမ်းတင်ပါ။',
          ),
          '/attendance/check-in',
          'Check In / Out',
        ),
        step(
          b('Fix a mistake', 'မှားတာကို ပြင်ပါ'),
          b(
            'If a check-in or out was missed or wrong, file an adjustment for approval.',
            'Check in/out ကျန်ခဲ့ရင် သို့မဟုတ် မှားရင် ပြင်ဆင်ဖို့ လျှောက်ပြီး အတည်ပြုခံပါ။',
          ),
          '/attendance/adjustments',
          'Adjustments',
        ),
        step(
          b('Claim overtime', 'အချိန်ပိုကို တောင်းပါ'),
          b(
            'Extra hours worked are recorded here and approved before they count.',
            'အချိန်ပိုလုပ်တာတွေကို ဒီမှာ မှတ်ပြီး အတည်ပြုပြီးမှ ရေတွက်ပါတယ်။',
          ),
          '/attendance/overtime',
          'Overtime',
        ),
      ]),
      section(b('3. Review', '၃။ ပြန်လည်စစ်ဆေးခြင်း'), HR, [
        step(
          b('Watch today', 'ယနေ့ကို ကြည့်ပါ'),
          b(
            'The dashboard shows who is present, late and absent today.',
            'Dashboard မှာ ယနေ့ ဘယ်သူ တက်၊ နောက်ကျ၊ ပျက်ကွက်လဲ ပြပါတယ်။',
          ),
          '/attendance/dashboard',
          'Dashboard',
        ),
        step(
          b('Check the records and exceptions', 'မှတ်တမ်းနဲ့ ချို့ယွင်းချက်များ စစ်ပါ'),
          b(
            'Records lists every check-in and out. Exceptions lists late arrivals and early leavers.',
            'Records မှာ check in/out အားလုံးကို ပြပါတယ်။ Exceptions မှာ နောက်ကျတဲ့သူနဲ့ စောပြန်တဲ့သူတွေ ပြပါတယ်။',
          ),
          '/attendance/records',
          'Attendance Records',
        ),
      ]),
    ],
    tips: [
      b(
        'Pay depends on attendance: check exceptions and adjustments before you run payroll.',
        'လစာက attendance ပေါ်မှာ မူတည်ပါတယ်။ Payroll မတွက်ခင် exceptions နဲ့ adjustments တွေကို စစ်ပါ။',
      ),
    ],
  },

  payroll: {
    intro: b(
      'Payroll turns salaries, attendance and adjustments into payslips. Set up how pay is built once, then each month prepare, approve and close a pay run.',
      'Payroll က လစာ၊ attendance နဲ့ ပြင်ဆင်မှုတွေကို payslip အဖြစ် ပြောင်းပေးပါတယ်။ လစာဘယ်လိုတည်ဆောက်မလဲ တစ်ကြိမ်သတ်မှတ်ပြီး လစဉ် pay run ကို ပြင်ဆင်၊ အတည်ပြု၊ ပိတ်ပါ။',
    ),
    sections: [
      section(b('1. Set up salaries', '၁။ လစာ သတ်မှတ်ခြင်း'), HR, [
        step(
          b('Create salary components', 'လစာ အစိတ်အပိုင်းများ ဖန်တီးပါ'),
          b(
            'Components are the earnings and deductions a salary is built from.',
            'Components တွေက လစာကို တည်ဆောက်တဲ့ ရငွေနဲ့ နုတ်ငွေတွေပါ။',
          ),
          '/payroll/salary-components',
          'Salary Components',
        ),
        step(
          b('Group them into structures', 'Structure အဖြစ် စုစည်းပါ'),
          b(
            'A structure is a reusable set of components for a grade or role.',
            'Structure ဆိုတာ အဆင့် သို့မဟုတ် ရာထူးတစ်ခုအတွက် ပြန်သုံးလို့ရတဲ့ components အစုပါ။',
          ),
          '/payroll/salary-structures',
          'Salary Structures',
        ),
        step(
          b('Assign each employee’s salary', 'ဝန်ထမ်းတစ်ယောက်ချင်းစီ၏ လစာ သတ်မှတ်ပါ'),
          b(
            'Give every employee a salary. Someone without one cannot be paid, and the overview flags them.',
            'ဝန်ထမ်းတိုင်းကို လစာသတ်မှတ်ပေးပါ။ မရှိရင် လစာပေးလို့မရပါဘူး၊ overview မှာ သတိပေးပါလိမ့်မယ်။',
          ),
          '/payroll/employee-salaries',
          'Employee Salaries',
        ),
      ]),
      section(b('2. Set the pay rules', '၂။ လစာစည်းမျဉ်း သတ်မှတ်ခြင်း'), HR, [
        step(
          b('Overtime, bonus and deduction rules', 'အချိန်ပို၊ ဘောနပ်စ်နဲ့ နုတ်ငွေ စည်းမျဉ်း'),
          b(
            'Decide how overtime is paid, the bonus for a clean attendance month, what an unpaid absence takes off, and part-month pay for joiners and leavers.',
            'အချိန်ပိုကို ဘယ်လိုပေးမလဲ၊ တက်ရောက်မှုကောင်းတဲ့လအတွက် ဘောနပ်စ်၊ လစာမဲ့ပျက်ကွက်ရင် ဘယ်လောက်နုတ်မလဲ၊ လခွဲဝင်/ထွက်သူ လစာတွေကို သတ်မှတ်ပါ။',
          ),
          '/payroll/overtime-policies',
          'Overtime Policies',
        ),
        step(
          b('Add one-off pay items', 'တစ်ကြိမ်သာ ပေးချေမှုများ ထည့်ပါ'),
          b(
            'One-off additions and deductions for a period, such as a commission or an advance.',
            'ကာလတစ်ခုအတွက် တစ်ကြိမ်သာ ထပ်ပေါင်း/နုတ်တာတွေ (ဥပမာ ကော်မရှင်၊ ကြိုတင်ငွေ)။',
          ),
          '/payroll/pay-items',
          'Pay Items',
        ),
      ]),
      section(b('3. Run the month', '၃။ လစဉ် payroll ပြေးခြင်း'), HR, [
        step(
          b('Prepare, approve and close the run', 'Run ကို ပြင်ဆင်၊ အတည်ပြု၊ ပိတ်ပါ'),
          b(
            'Open Payroll Processing, prepare the month, check the totals, approve it and close it.',
            'Payroll Processing ကိုဖွင့်ပြီး လကို ပြင်ဆင်ပါ၊ စုစုပေါင်းတွေ စစ်ပါ၊ အတည်ပြုပြီး ပိတ်ပါ။',
          ),
          '/payroll/processing',
          'Payroll Processing',
        ),
        step(
          b('Check payslips and history', 'Payslip နဲ့ မှတ်တမ်းကို စစ်ပါ'),
          b(
            'Payslips shows every employee’s statement by run. History shows past runs and their totals.',
            'Payslips မှာ run တစ်ခုချင်းစီအလိုက် ဝန်ထမ်းတိုင်းရဲ့ statement ရှိပါတယ်။ History မှာ အရင် run တွေနဲ့ စုစုပေါင်းတွေ ရှိပါတယ်။',
          ),
          '/payroll/payslips',
          'Payslips',
        ),
      ]),
    ],
    tips: [
      b(
        'Payroll examples here are demonstrations, not statutory calculations. Check them against your own rules.',
        'ဒီမှာရှိတဲ့ payroll စည်းမျဉ်းတွေက နမူနာသာဖြစ်ပြီး ဥပဒေအရ တွက်ချက်မှု မဟုတ်ပါ။ သင့်ကိုယ်ပိုင်စည်းမျဉ်းနဲ့ တိုက်စစ်ပါ။',
      ),
    ],
  },

  recruitment: {
    intro: b(
      'Recruitment follows a hire from an open role to a selected candidate: open a vacancy, collect applicants, interview, and move each one through the stages.',
      'Recruitment က လစ်လပ်နေတဲ့ ရာထူးကနေ ရွေးချယ်ခံရသူအထိ လိုက်ပါတယ်။ ရာထူးဖွင့်၊ လျှောက်ထားသူ စုဆောင်း၊ အင်တာဗျူး၊ ပြီးတော့ အဆင့်ဆင့် ရွှေ့ပါတယ်။',
    ),
    sections: [
      section(b('1. Open a role', '၁။ ရာထူးဖွင့်ခြင်း'), HR, [
        step(
          b('Create the job opening', 'Job opening ဖန်တီးပါ'),
          b(
            'Add the open role and how many people it needs.',
            'လစ်လပ်နေတဲ့ ရာထူးနဲ့ လူဘယ်လောက်လိုလဲ ထည့်ပါ။',
          ),
          '/recruitment/job-openings',
          'Job Openings',
        ),
      ]),
      section(b('2. Handle applicants', '၂။ လျှောက်ထားသူများ စီမံခြင်း'), HR, [
        step(
          b('Add candidates', 'Candidate များ ထည့်ပါ'),
          b(
            'Record everyone who applied and where they stand.',
            'လျှောက်ထားသူအားလုံးနဲ့ သူတို့ ဘယ်အဆင့်ရောက်နေလဲ မှတ်ပါ။',
          ),
          '/recruitment/candidates',
          'Candidates',
        ),
        step(
          b('Schedule interviews', 'အင်တာဗျူး စီစဉ်ပါ'),
          b(
            'Set interviews and record their outcomes.',
            'အင်တာဗျူးတွေ သတ်မှတ်ပြီး ရလဒ်တွေ မှတ်ပါ။',
          ),
          '/recruitment/interviews',
          'Interviews',
        ),
        step(
          b('Move people along the pipeline', 'Pipeline မှာ အဆင့်ရွှေ့ပါ'),
          b(
            'The pipeline shows candidates by stage, from applied to selected.',
            'Pipeline မှာ လျှောက်ထားသူတွေကို အဆင့်အလိုက် (လျှောက်ထားခြင်းကနေ ရွေးချယ်ခြင်းအထိ) ပြပါတယ်။',
          ),
          '/recruitment/pipeline',
          'Pipeline',
        ),
      ]),
    ],
    tips: [
      b(
        'When someone is selected, add them in People to start their employee record.',
        'တစ်ယောက်ကို ရွေးချယ်ပြီးရင် People မှာ ထည့်ပြီး ဝန်ထမ်းမှတ်တမ်း စတင်ပါ။',
      ),
    ],
  },

  performance: {
    intro: b(
      'Performance rates employees against KPIs. HR defines the KPI sets and review cycles, assigns them to employees, and reviewers score them; results roll up into reports.',
      'Performance က ဝန်ထမ်းတွေကို KPI နဲ့ အကဲဖြတ်ပါတယ်။ HR က KPI အစုနဲ့ review cycle သတ်မှတ်၊ ဝန်ထမ်းတွေကို ပေးအပ်၊ reviewer တွေက အမှတ်ပေးပြီး ရလဒ်တွေကို report မှာ ပြပါတယ်။',
    ),
    sections: [
      section(b('1. Set up', '၁။ စတင်သတ်မှတ်ခြင်း'), HR, [
        step(
          b('Define KPIs, periods and rating bands', 'KPI၊ ကာလနဲ့ rating band သတ်မှတ်ပါ'),
          b(
            'Templates are the KPI sets for a role, grouped by category. Periods are the review cycles. Rating bands turn a score into a rating.',
            'Templates က ရာထူးတစ်ခုအတွက် KPI အစုတွေ (category အလိုက်) ပါ။ Periods က review cycle ပါ။ Rating bands က အမှတ်ကို rating အဖြစ် ပြောင်းပေးပါတယ်။',
          ),
          '/performance/templates',
          'KPI Templates',
        ),
        step(
          b('Assign to employees', 'ဝန်ထမ်းများကို ပေးအပ်ပါ'),
          b(
            'Choose which template and period each employee gets.',
            'ဝန်ထမ်းတစ်ယောက်ချင်းစီ ဘယ် template နဲ့ ဘယ်ကာလ ရမလဲ ရွေးပါ။',
          ),
          '/performance/assignments',
          'Assignments',
        ),
      ]),
      section(
        b('2. Review', '၂။ အကဲဖြတ်ခြင်း'),
        b('Employee and reviewer', 'ဝန်ထမ်းနဲ့ reviewer'),
        [
          step(
            b('Follow your own KPIs', 'ကိုယ့် KPI ကို လိုက်ကြည့်ပါ'),
            b(
              'Employees see their KPIs and how they are doing.',
              'ဝန်ထမ်းတွေက ကိုယ့် KPI နဲ့ ဘယ်လိုရှိနေလဲ ကြည့်နိုင်ပါတယ်။',
            ),
            '/performance/my-kpis',
            'My KPIs',
          ),
          step(
            b('Rate employees', 'ဝန်ထမ်းများကို အမှတ်ပေးပါ'),
            b(
              'Reviewers score each employee against their KPIs.',
              'Reviewer တွေက ဝန်ထမ်းတစ်ယောက်ချင်းစီကို KPI နဲ့ ယှဉ်ပြီး အမှတ်ပေးပါတယ်။',
            ),
            '/performance/reviews',
            'Reviews',
          ),
        ],
      ),
      section(b('3. See the results', '၃။ ရလဒ်ကြည့်ခြင်း'), HR, [
        step(
          b('Dashboard and reports', 'Dashboard နဲ့ Reports'),
          b(
            'Scores and progress across the company, and results by employee, team and period.',
            'ကုမ္ပဏီတစ်ခုလုံးရဲ့ အမှတ်နဲ့ တိုးတက်မှု၊ ဝန်ထမ်း၊ အဖွဲ့နဲ့ ကာလအလိုက် ရလဒ်တွေ။',
          ),
          '/performance/dashboard',
          'Dashboard',
        ),
      ]),
    ],
  },

  fines: {
    intro: b(
      'Fines records penalties given to staff and carries them to the payslip. Decide the kinds of fine and the attendance rules once, then issue and track fines.',
      'Fines မှာ ဝန်ထမ်းတွေကို ချမှတ်တဲ့ ဒဏ်ကြေးတွေကို မှတ်ပြီး payslip ထိ ယူသွားပါတယ်။ ဒဏ်ကြေးအမျိုးအစားနဲ့ attendance စည်းမျဉ်းကို တစ်ကြိမ်သတ်မှတ်ပြီး ချမှတ်၊ ခြေရာခံပါ။',
    ),
    sections: [
      section(b('1. Set up the rules', '၁။ စည်းမျဉ်း သတ်မှတ်ခြင်း'), HR, [
        step(
          b('Create the fine types', 'ဒဏ်ကြေးအမျိုးအစားများ ဖန်တီးပါ'),
          b('The kinds of fine and their amounts.', 'ဒဏ်ကြေးအမျိုးအစားတွေနဲ့ ပမာဏတွေ။'),
          '/fines/types',
          'Fine Types',
        ),
        step(
          b('Set the attendance policy', 'Attendance policy သတ်မှတ်ပါ'),
          b(
            'Decide which late and early cases raise a fine automatically.',
            'နောက်ကျတာ၊ စောပြန်တာ ဘယ်လိုအခြေအနေမှာ ဒဏ်ကြေးကို အလိုအလျောက် ချမှတ်မလဲ ဆုံးဖြတ်ပါ။',
          ),
          '/fines/attendance-policy',
          'Attendance Policy',
        ),
      ]),
      section(b('2. Issue and track', '၂။ ချမှတ်ခြင်းနှင့် ခြေရာခံခြင်း'), HR, [
        step(
          b('Issue a fine', 'ဒဏ်ကြေးချမှတ်ပါ'),
          b(
            'Issue fines to staff and follow each one through to the payslip.',
            'ဝန်ထမ်းတွေကို ဒဏ်ကြေးချမှတ်ပြီး payslip ထိ တစ်ခုချင်းစီ လိုက်ကြည့်ပါ။',
          ),
          '/fines/staff',
          'Staff Fines',
        ),
      ]),
    ],
    tips: [
      b(
        'Employees can see their own fines under My Workspace.',
        'ဝန်ထမ်းတွေက ကိုယ့်ဒဏ်ကြေးတွေကို My Workspace မှာ ကြည့်နိုင်ပါတယ်။',
      ),
    ],
  },

  grievances: {
    intro: b(
      'Grievances handles complaints from raising to closing: an employee raises a case, it is investigated, reviewed and decided.',
      'Grievances က တိုင်ကြားမှုတွေကို စတင်တာကနေ ပိတ်တဲ့အထိ ကိုင်တွယ်ပါတယ်။ ဝန်ထမ်းက case တင်၊ စုံစမ်း၊ ပြန်လည်သုံးသပ်ပြီး ဆုံးဖြတ်ပါတယ်။',
    ),
    sections: [
      section(b('1. Raise a case', '၁။ Case တင်ခြင်း'), b('Employee', 'ဝန်ထမ်း'), [
        step(
          b('Raise and follow a grievance', 'တိုင်ကြားပြီး လိုက်ကြည့်ပါ'),
          b(
            'Raise a grievance and follow it until it is decided.',
            'တိုင်ကြားမှုတင်ပြီး ဆုံးဖြတ်တဲ့အထိ လိုက်ကြည့်ပါ။',
          ),
          '/grievances/my',
          'My Grievances',
        ),
      ]),
      section(b('2. Handle cases', '၂။ Case များ ကိုင်တွယ်ခြင်း'), HR, [
        step(
          b('Set the categories', 'Category များ သတ်မှတ်ပါ'),
          b(
            'The kinds of grievance people can raise.',
            'လူတွေ တင်နိုင်တဲ့ တိုင်ကြားမှုအမျိုးအစားတွေ။',
          ),
          '/grievances/categories',
          'Categories',
        ),
        step(
          b('Work the cases', 'Case များကို လုပ်ဆောင်ပါ'),
          b(
            'Every grievance from raised to closed. Record findings and evidence in Investigations.',
            'တင်တာကနေ ပိတ်တဲ့အထိ တိုင်ကြားမှုအားလုံး။ ရလဒ်နဲ့ သက်သေတွေကို Investigations မှာ မှတ်ပါ။',
          ),
          '/grievances/cases',
          'Cases',
        ),
        step(
          b('Decide', 'ဆုံးဖြတ်ပါ'),
          b(
            'Reviews lists cases waiting for a decision. Review Summary shows decisions made.',
            'Reviews မှာ ဆုံးဖြတ်ချက်စောင့်နေတဲ့ case တွေ ရှိပါတယ်။ Review Summary မှာ ချမှတ်ပြီး ဆုံးဖြတ်ချက်တွေ ရှိပါတယ်။',
          ),
          '/grievances/reviews',
          'Reviews',
        ),
      ]),
    ],
  },

  'data-exchange': {
    intro: b(
      'Data Exchange brings records in from Excel and keeps a history of every import, so you can load many records at once and see what happened.',
      'Data Exchange က Excel ကနေ records တွေကို တစ်ခါတည်း ထည့်ပေးပြီး import တစ်ခုချင်းစီရဲ့ မှတ်တမ်းကို သိမ်းပါတယ်။',
    ),
    sections: [
      section(b('Import records', 'Records များ import လုပ်ခြင်း'), HR, [
        step(
          b('Import from Excel', 'Excel ကနေ import လုပ်ပါ'),
          b(
            'Bring in employees and other records from an Excel file.',
            'ဝန်ထမ်းနဲ့ တခြား records တွေကို Excel ဖိုင်ကနေ ထည့်ပါ။',
          ),
          '/data-exchange/import',
          'Import',
        ),
        step(
          b('Check the result', 'ရလဒ်ကို စစ်ပါ'),
          b(
            'Import History lists past imports and their results, including rows that failed.',
            'Import History မှာ အရင် import တွေနဲ့ ရလဒ် (မအောင်မြင်တဲ့ row တွေအပါအဝင်) ရှိပါတယ်။',
          ),
          '/data-exchange/history',
          'Import History',
        ),
      ]),
    ],
    tips: [
      b(
        'Import structure (Organization) first, then employees.',
        'ဖွဲ့စည်းပုံ (Organization) ကို အရင် import လုပ်ပြီးမှ ဝန်ထမ်းတွေကို လုပ်ပါ။',
      ),
    ],
  },

  settings: {
    intro: b(
      'Settings controls the system: company defaults, who can sign in, and what each person can do.',
      'Settings က စနစ်ကို ထိန်းချုပ်ပါတယ်။ ကုမ္ပဏီ default တွေ၊ ဘယ်သူ ဝင်ခွင့်ရှိလဲ၊ တစ်ယောက်ချင်းစီ ဘာတွေလုပ်ခွင့်ရှိလဲ။',
    ),
    sections: [
      section(
        b('1. Set the defaults', '၁။ Default များ သတ်မှတ်ခြင်း'),
        b('Administrator', 'စီမံခန့်ခွဲသူ'),
        [
          step(
            b('General settings', 'General settings'),
            b(
              'Company name, currency, dates and other defaults.',
              'ကုမ္ပဏီအမည်၊ ငွေကြေး၊ ရက်စွဲပုံစံနဲ့ တခြား default တွေ။',
            ),
            '/settings/general',
            'General',
          ),
        ],
      ),
      section(
        b('2. Control access', '၂။ ဝင်ခွင့်ထိန်းချုပ်ခြင်း'),
        b('Administrator', 'စီမံခန့်ခွဲသူ'),
        [
          step(
            b('Create roles', 'Role များ ဖန်တီးပါ'),
            b(
              'A role is a set of permissions, such as HR Administrator or Manager. Create roles before users.',
              'Role ဆိုတာ permission အစုပါ (ဥပမာ HR Administrator၊ Manager)။ User မတိုင်ခင် role တွေ ဖန်တီးပါ။',
            ),
            '/settings/roles',
            'Roles',
          ),
          step(
            b('Add users', 'User များ ထည့်ပါ'),
            b(
              'Choose who can sign in and give each one a role.',
              'ဘယ်သူ ဝင်နိုင်လဲ ရွေးပြီး တစ်ယောက်ချင်းစီကို role ပေးပါ။',
            ),
            '/settings/users',
            'Users',
          ),
          step(
            b('Look up permissions', 'Permission များ ကြည့်ပါ'),
            b(
              'Every permission key, by module. Use it to check what a role allows.',
              'Module အလိုက် permission key အားလုံး။ Role တစ်ခုက ဘာခွင့်ပြုလဲ စစ်ဖို့ သုံးပါ။',
            ),
            '/settings/permissions',
            'Permissions',
          ),
        ],
      ),
    ],
    tips: [
      b(
        'Give each person only the permissions their job needs.',
        'တစ်ယောက်ချင်းစီကို သူ့အလုပ်နဲ့ လိုအပ်တဲ့ permission ပဲ ပေးပါ။',
      ),
    ],
  },

  announcements: {
    intro: b(
      'Announcements shares company news. You write a draft, choose who should see it, publish it now or schedule it, and then see who has read it.',
      'Announcements က ကုမ္ပဏီသတင်းတွေကို မျှဝေပါတယ်။ Draft ရေး၊ ဘယ်သူတွေ မြင်ရမလဲ ရွေး၊ ချက်ချင်း publish လုပ် သို့မဟုတ် အချိန်သတ်မှတ်ပြီး၊ ဘယ်သူ ဖတ်ပြီးလဲ ကြည့်ပါတယ်။',
    ),
    sections: [
      section(b('1. Write it', '၁။ ရေးသားခြင်း'), b('Announcement writer', 'ကြေညာချက် ရေးသူ'), [
        step(
          b('Create a draft', 'Draft ဖန်တီးပါ'),
          b(
            'Press "New announcement" and write the title and message. Set the priority, pin it on top if it matters, and set an expiry date if it should disappear. Tick the confirmation box if people must confirm they have read it.',
            '"New announcement" ကိုနှိပ်ပြီး ခေါင်းစဉ်နဲ့ စာသားရေးပါ။ Priority သတ်မှတ်ပါ၊ အရေးကြီးရင် အပေါ်မှာ pin လုပ်ပါ၊ ဖျောက်ချင်ရင် expiry ရက်သတ်မှတ်ပါ။ ဖတ်ပြီးကြောင်း အတည်ပြုခိုင်းချင်ရင် confirmation ကို အမှန်ခြစ်ပါ။',
          ),
          '/announcements/new',
          'New Announcement',
        ),
        step(
          b('Choose who sees it', 'ဘယ်သူတွေ မြင်ရမလဲ ရွေးပါ'),
          b(
            'Send it to everybody, or pick companies, branches, departments or individual employees. Files can be attached once the draft is saved.',
            'လူတိုင်းကို ပို့ပါ၊ သို့မဟုတ် ကုမ္ပဏီ၊ ဌာနခွဲ၊ ဌာန၊ ဝန်ထမ်းတစ်ယောက်ချင်း ရွေးပါ။ Draft သိမ်းပြီးမှ ဖိုင်တွဲလို့ရပါမယ်။',
          ),
          '/announcements/new',
          'New Announcement',
        ),
      ]),
      section(b('2. Send it', '၂။ ပို့ခြင်း'), b('Approver', 'အတည်ပြုသူ'), [
        step(
          b('Publish now or schedule', 'ချက်ချင်းထုတ် သို့မဟုတ် အချိန်သတ်မှတ်'),
          b(
            'Open the draft and choose "Publish now" (people are notified straight away) or pick a time and press "Schedule". Only a draft can be edited.',
            'Draft ကိုဖွင့်ပြီး "Publish now" (ချက်ချင်း အကြောင်းကြားမယ်) သို့မဟုတ် အချိန်ရွေးပြီး "Schedule" နှိပ်ပါ။ Draft ကိုသာ ပြင်လို့ရပါတယ်။',
          ),
          '/announcements',
          'All Announcements',
        ),
      ]),
      section(
        b('3. Follow up', '၃။ နောက်ဆက်တွဲ လိုက်ကြည့်ခြင်း'),
        b('Announcement writer', 'ကြေညာချက် ရေးသူ'),
        [
          step(
            b('See who has read it', 'ဘယ်သူ ဖတ်ပြီးလဲ ကြည့်ပါ'),
            b(
              'Each announcement shows how many people read it and, when confirmation is required, who confirmed. Use the search and filters to find one.',
              'ကြေညာချက်တိုင်းမှာ ဘယ်နှစ်ယောက် ဖတ်ပြီးလဲ၊ confirmation လိုရင် ဘယ်သူ အတည်ပြုပြီးလဲ ပြပါတယ်။ Search နဲ့ filter သုံးပြီး ရှာပါ။',
            ),
            '/announcements',
            'All Announcements',
          ),
          step(
            b('Withdraw if needed', 'လိုရင် ပြန်ရုပ်သိမ်းပါ'),
            b(
              'A published announcement can be withdrawn from its page. A draft that is no longer needed can be deleted.',
              'Publish လုပ်ပြီးသား ကြေညာချက်ကို သူ့စာမျက်နှာကနေ ပြန်ရုပ်သိမ်းနိုင်ပါတယ်။ မလိုတော့တဲ့ draft ကို ဖျက်နိုင်ပါတယ်။',
            ),
            '/announcements',
            'All Announcements',
          ),
        ],
      ),
    ],
    tips: [
      b(
        'Employees read announcements under My Workspace.',
        'ဝန်ထမ်းတွေက ကြေညာချက်တွေကို My Workspace မှာ ဖတ်ပါတယ်။',
      ),
    ],
  },

  my: {
    intro: b(
      'My Workspace is your own space: your payslips, your fines and the company announcements.',
      'My Workspace က သင့်ကိုယ်ပိုင်နေရာပါ။ သင့် payslip၊ သင့်ဒဏ်ကြေးနဲ့ ကုမ္ပဏီ ကြေညာချက်တွေ ရှိပါတယ်။',
    ),
    sections: [
      section(b('What you can do here', 'ဒီမှာ လုပ်နိုင်တာများ'), EVERYONE, [
        step(
          b('View your payslips', 'သင့် payslip ကြည့်ပါ'),
          b('View your salary statements.', 'သင့်လစာ statement တွေကို ကြည့်ပါ။'),
          '/my/payslips',
          'My Payslips',
        ),
        step(
          b('Review your fines', 'သင့်ဒဏ်ကြေးများ ကြည့်ပါ'),
          b(
            'Review the fines recorded against you.',
            'သင့်အပေါ် မှတ်ထားတဲ့ ဒဏ်ကြေးတွေကို ကြည့်ပါ။',
          ),
          '/my/fines',
          'My Fines',
        ),
        step(
          b('Read announcements', 'ကြေညာချက်များ ဖတ်ပါ'),
          b('Read company announcements.', 'ကုမ္ပဏီ ကြေညာချက်တွေ ဖတ်ပါ။'),
          '/my/announcements',
          'My Announcements',
        ),
      ]),
    ],
  },
};
