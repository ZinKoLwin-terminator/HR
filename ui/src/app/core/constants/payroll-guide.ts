import { Bilingual, GuideBlock } from './module-guide';

/** Same text in both languages (codes, numbers, formulas). */
const same = (text: string): Bilingual => ({ en: text, my: text });

/** Long-form Payroll walkthrough: one-time setup, then the monthly calculation. */
export const PAYROLL_GUIDE: readonly GuideBlock[] = [
  // ───────────── Setup ─────────────
  {
    type: 'heading',
    text: { en: 'Salary module setup', my: 'Salary Module Setup ရှင်းလင်းချက်' },
  },
  {
    type: 'paragraph',
    text: {
      en: 'Payroll needs three one-time setup steps (and, when overtime is paid differently, overtime policies). After that you only run Payroll Processing each month.',
      my: 'Payroll Module ကို အလုပ်စဖြစ်စေဖို့ တစ်ကြိမ် Setup လုပ်ရမယ့် အဆင့် ၃ ဆင့် ရှိပါတယ် (OT ကို ကွဲပြားစွာပေးရင် Overtime Policy လည်း သတ်မှတ်ပါ)။ ပြီးမှ လစဉ် Payroll Processing ကို လုပ်ပါမယ်။',
    },
  },
  {
    type: 'flow',
    steps: [
      { en: '① Salary Components', my: '① Salary Components' },
      { en: '② Salary Structures', my: '② Salary Structures' },
      { en: '③ Employee Salaries', my: '③ Employee Salaries' },
      { en: '④ Payroll Processing (monthly)', my: '④ Payroll Processing (လစဉ်)' },
    ],
  },

  {
    type: 'heading',
    text: {
      en: '① Salary Components',
      my: '① Salary Components (လစာအစိတ်အပိုင်း)',
    },
  },
  {
    type: 'paragraph',
    text: {
      en: 'Define each earning and deduction. There are three ways to set a value.',
      my: 'ဝင်ငွေ (Earning) နဲ့ နုတ်ငွေ (Deduction) တစ်ခုချင်းစီကို သတ်မှတ်ပါတယ်။ တန်ဖိုးသတ်မှတ်ပုံ ၃ မျိုးရှိပါတယ်။',
    },
  },
  {
    type: 'table',
    head: [
      { en: 'Method', my: 'Calculation' },
      { en: 'Meaning', my: 'အဓိပ္ပာယ်' },
      { en: 'Sample', my: 'နမူနာ' },
    ],
    rows: [
      [same('Fixed'), { en: 'Fixed amount', my: 'ပုံသေပမာဏ' }, same('TRANSPORT = 50,000')],
      [same('PercentOfBasic'), { en: '% of basic', my: 'Basic ၏ %' }, same('HOUSING = 10%')],
      [
        same('PercentOfGross'),
        { en: '% of gross', my: 'Gross ၏ %' },
        same('TAX = 5%, SOCIAL = 2%'),
      ],
    ],
  },
  {
    type: 'paragraph',
    text: {
      en: 'Sample data has 5 earnings (Housing, Transport, Meal, Performance, Executive) and 3 deductions (Tax, Social, Pension — Pension is inactive). Tax and Social are demonstration rates, not real statutory calculations.',
      my: 'Sample data ထဲမှာ Earning ၅ ခု (Housing, Transport, Meal, Performance, Executive) နဲ့ Deduction ၃ ခု (Tax, Social, Pension — Pension က Inactive) ရှိပါတယ်။ Tax နဲ့ Social က Demo နှုန်းသာ ဖြစ်ပြီး တကယ့်ဥပဒေအရ တွက်ချက်မှု မဟုတ်ပါ။',
    },
  },
  {
    type: 'list',
    items: [
      {
        en: '“Try it on a salary” shows each amount and the gross, deductions and net on a sample basic salary.',
        my: '“Try it on a salary” မှာ နမူနာ Basic လစာတစ်ခုပေါ်မှာ Component တစ်ခုချင်း ပမာဏနဲ့ Gross / Deductions / Net ကို ပြပါတယ်။',
      },
      {
        en: 'The Used in column counts the salary structures a component is in. A component in no structure shows “Pay items only”: it is paid only through pay items, with the amount of each item, and is not counted in Try it.',
        my: 'Used in ကော်လံက Component ပါဝင်တဲ့ Salary Structure အရေအတွက်ကို ပြပါတယ်။ Structure တစ်ခုမှာမှ မပါတဲ့ Component က “Pay items only” လို့ ပြပြီး Pay Item တစ်ခုချင်းရဲ့ ပမာဏအတိုင်း Pay Item အဖြစ်သာ ပေးပါတယ်၊ Try it မှာ မတွက်ပါ။',
      },
      {
        en: 'Click a row for its details. An inactive component still in a structure is flagged: “Payroll runs skip it until it is turned on again.”',
        my: 'အတန်းကို နှိပ်ရင် အသေးစိတ်ကို ပြပါတယ်။ Structure ထဲမှာ ကျန်နေသေးတဲ့ Inactive Component ကို “Payroll runs skip it until it is turned on again.” လို့ သတိပေးပါတယ်။',
      },
    ],
  },

  {
    type: 'heading',
    text: { en: '② Salary Structures', my: '② Salary Structures (လစာ Template)' },
  },
  {
    type: 'paragraph',
    text: {
      en: 'A structure groups components into a template. Sample data has three, by job grade.',
      my: 'Component များကို အစုအဝေးလုပ်ထားတဲ့ Template ဖြစ်ပါတယ်။ Sample data မှာ Job Grade အလိုက် ၃ မျိုး ရှိပါတယ်။',
    },
  },
  {
    type: 'table',
    head: [
      { en: 'Structure', my: 'Structure' },
      { en: 'Grades', my: 'Grade' },
      { en: 'Components', my: 'ပါဝင်သော Component' },
    ],
    rows: [
      [same('STAFF'), same('G1–G5'), same('Housing, Transport, Meal, Tax, Social')],
      [same('MGMT'), same('G6–G7'), same('Housing, Transport, Performance, Tax, Social')],
      [same('EXEC'), same('G8–G9'), same('Housing, Transport, Executive, Tax, Social')],
    ],
  },
  {
    type: 'paragraph',
    text: {
      en: 'In the structure form, inactive components are greyed out unless already chosen, and a component used by pay items is marked (“used in N pay items”). Adding one asks “Add pay item components?”: in a structure its own value is paid every month to everyone on it, on top of the pay items.',
      my: 'Structure Form မှာ မရွေးရသေးတဲ့ Inactive Component တွေကို မှိန်ပြပြီး Pay Item မှာ သုံးထားတဲ့ Component ကို (“used in N pay items”) လို့ မှတ်ပြပါတယ်။ အဲဒါကို ထည့်ရင် “Add pay item components?” လို့ မေးပါတယ် — Structure ထဲမှာဆိုရင် Component ရဲ့ ကိုယ်ပိုင်တန်ဖိုးကို Pay Item အပြင် အဲဒီ Structure သုံးသူအားလုံးကို လစဉ် ပေးမှာ ဖြစ်လို့ပါ။',
    },
  },

  {
    type: 'heading',
    text: { en: '③ Employee Salaries', my: '③ Employee Salaries (ဝန်ထမ်းအလိုက် လစာ)' },
  },
  {
    type: 'paragraph',
    text: {
      en: 'Give each employee a basic salary, a structure and an effective date.',
      my: 'ဝန်ထမ်းတစ်ဦးစီအတွက် Basic လစာ + Structure + Effective Date ကို သတ်မှတ်ပါတယ်။',
    },
  },
  {
    type: 'list',
    items: [
      {
        en: 'A raise is a new row with a new effective date; old rows are never edited, so salary history stays.',
        my: 'လစာတိုးရင် မှတ်တမ်းဟောင်းကို မပြင်ဘဲ Effective Date အသစ်နဲ့ အတန်းအသစ် ထပ်ထည့်ပါတယ်။ ဒါကြောင့် လစာမှတ်တမ်း ကျန်ရစ်ပါတယ်။',
      },
      {
        en: 'A raise may start on any day, for example the 15th: payroll splits that month by days between the old and the new salary (Step 1 below).',
        my: 'လစာတိုးတာ ဘယ်ရက်ကမဆို စလို့ရပါတယ်၊ ဥပမာ ၁၅ ရက်နေ့။ Payroll က အဲဒီလကို လစာဟောင်း/လစာသစ် ရက်အလိုက် ခွဲတွက်ပါတယ် (အောက်က အဆင့် ၁)။',
      },
      {
        en: 'Basic must be inside the employee’s Job Grade salary band (min–max); otherwise a validation error is shown.',
        my: 'Basic က ဝန်ထမ်းရဲ့ Job Grade Salary Band (min–max) ထဲမှာ ရှိရပါမယ်။ ပြင်ပရောက်ရင် Validation error ပေးပါတယ်။',
      },
      {
        en: 'Employees with no salary are skipped by payroll, with a warning.',
        my: 'လစာမသတ်မှတ်ထားတဲ့ ဝန်ထမ်းကို Payroll က ကျော်ပြီး သတိပေးပါတယ်။',
      },
    ],
  },

  {
    type: 'heading',
    text: { en: 'Overtime Policies', my: 'Overtime Policies (OT ပေးပုံ)' },
  },
  {
    type: 'paragraph',
    text: {
      en: 'An overtime policy says what an hour of overtime pays, for a company, job grade, employment type or everyone, from a date. The default policy is for everyone. Sample rules only.',
      my: 'Overtime Policy က ကုမ္ပဏီ၊ Job Grade၊ Employment Type သို့မဟုတ် အားလုံးအတွက် ရက်စွဲတစ်ခုမှစပြီး OT တစ်နာရီ ဘယ်လောက်ပေးမလဲကို သတ်မှတ်ပါတယ်။ Default Policy က အားလုံးအတွက်ပါ။ နမူနာစည်းမျဉ်းများသာ ဖြစ်ပါတယ်။',
    },
  },
  {
    type: 'list',
    items: [
      {
        en: 'To pay, for example, 1,700 per hour to one company: Add policy, choose the company, choose “Amount per hour” and enter 1700.',
        my: 'ဥပမာ ကုမ္ပဏီတစ်ခုကို တစ်နာရီ ၁,၇၀၀ ပေးဖို့ — Add policy ကိုနှိပ်၊ ကုမ္ပဏီရွေး၊ “Amount per hour” ရွေးပြီး 1700 ရိုက်ပါ။',
      },
      {
        en: 'The most specific policy on the overtime date wins: company, then job grade, then employment type.',
        my: 'OT ရက်မှာ အတိကျဆုံး Policy ကို သုံးပါတယ် — ကုမ္ပဏီ၊ Job Grade၊ Employment Type အစဉ်အတိုင်း။',
      },
      {
        en: 'A policy used by a payslip is not edited: Revise adds a new version from a later date, so old payslips stay as they were.',
        my: 'Payslip မှာ သုံးပြီးသား Policy ကို မပြင်ရပါ။ Revise က နောက်ရက်စွဲမှစတဲ့ Version အသစ်ထည့်လို့ Payslip အဟောင်းတွေ မပြောင်းပါဘူး။',
      },
    ],
  },

  {
    type: 'heading',
    text: { en: 'Per-company rule pages', my: 'ကုမ္ပဏီအလိုက် စည်းမျဉ်း စာမျက်နှာများ' },
  },
  {
    type: 'list',
    items: [
      {
        en: 'Attendance Bonus, Absence Deduction, Salary Proration and the fines Attendance Policy have one rule for every company and one for each company that differs. A company without its own rule follows All companies.',
        my: 'Attendance Bonus၊ Absence Deduction၊ Salary Proration နဲ့ Fines ရဲ့ Attendance Policy တို့မှာ ကုမ္ပဏီအားလုံးအတွက် စည်းမျဉ်းတစ်ခုနဲ့ ကွဲပြားတဲ့ ကုမ္ပဏီတစ်ခုချင်းအတွက် စည်းမျဉ်း ရှိပါတယ်။ ကိုယ်ပိုင်စည်းမျဉ်း မရှိတဲ့ ကုမ္ပဏီက All companies အတိုင်း လိုက်ပါတယ်။',
      },
      {
        en: 'Every saved rule shows as a card in the Rules list beside the form (company, status, rule, From month); a rule whose first month is still to come says “not started yet”. Open shows that rule in the form (“Shown beside” marks the one open). While the form has unsaved changes, Open is disabled: save or reset the form first.',
        my: 'သိမ်းထားတဲ့ စည်းမျဉ်းတိုင်းကို Form ဘေးက Rules စာရင်းမှာ card အလိုက် (company၊ status၊ rule၊ From) ပြပါတယ်။ စတင်ရက် မရောက်သေးတဲ့ စည်းမျဉ်းမှာ “not started yet” လို့ ပြပါတယ်။ Open က အဲဒီစည်းမျဉ်းကို Form မှာ ဖွင့်ပြပါတယ် (ဖွင့်ထားတဲ့ဟာကို “Shown beside” လို့ ပြ)။ Form မှာ မသိမ်းရသေးတဲ့ ပြောင်းလဲမှုရှိရင် Open ကို နှိပ်လို့မရပါ — အရင် Save သို့ Reset လုပ်ပါ။',
      },
    ],
  },

  {
    type: 'heading',
    text: { en: 'Prerequisites', my: 'လိုအပ်တဲ့ ကြိုတင်ပြင်ဆင်မှု' },
  },
  {
    type: 'list',
    items: [
      {
        en: 'Employees (employee list, joining/exit dates)',
        my: 'Employees (ဝန်ထမ်းစာရင်း၊ ဝင်/ထွက်ရက်)',
      },
      {
        en: 'Organization → Job Grades (salary bands)',
        my: 'Organization → Job Grades (Salary Band)',
      },
      {
        en: 'Holiday Calendar, Leave and Attendance overtime (for the monthly calculation)',
        my: 'Holiday Calendar, Leave, Attendance OT (လစဉ်တွက်ချက်မှုအတွက်)',
      },
    ],
  },

  // ───────────── Monthly flow ─────────────
  {
    type: 'heading',
    text: {
      en: 'What comes next: how payroll is calculated',
      my: 'Payroll ကို ဘယ်လိုဆက်ပြီး calculate လုပ်လဲ',
    },
  },
  {
    type: 'paragraph',
    text: {
      en: 'Once setup is done, payroll is calculated every month in Payroll Processing. All calculation is done by one function, calculatePay(), for each employee and period.',
      my: 'Setup ပြီးရင် လစဉ် Payroll Processing မှာ တွက်ပါတယ်။ တွက်ချက်မှုအားလုံးကို ဝန်ထမ်းတစ်ဦးစီ၊ Period တစ်ခုစီအတွက် calculatePay() function တစ်ခုတည်းက လုပ်ပါတယ်။',
    },
  },
  {
    type: 'heading',
    text: { en: 'Monthly flow', my: 'လစဉ် လုပ်ရမယ့် Flow' },
  },
  {
    type: 'steps',
    items: [
      {
        en: 'In Payroll Processing, create a period (year + month) → status Draft. Future months cannot be created, and an earlier month must be finished first.',
        my: 'Payroll Processing မှာ Period (ခုနှစ်+လ) ဖန်တီးပါ → status Draft။ အနာဂတ်လကို မဖန်တီးနိုင်ပါ၊ အရင်လ မပြီးရင် နောက်လ မလုပ်နိုင်ပါ။',
      },
      {
        en: 'Click Process → a payslip is calculated for every employee → Pending Approval. Each payslip follows the employee’s payment method: Cash is paid in cash; Bank is paid into the account, or in cash with a warning when there is no usable account.',
        my: 'Process နှိပ်ပါ → ဝန်ထမ်းအားလုံးအတွက် Payslip တွက်ချက်ထုတ်ပေးပါတယ် → Pending Approval။ Payslip တိုင်းက ဝန်ထမ်းရဲ့ Payment method အတိုင်း — Cash ဆို ငွေသား၊ Bank ဆို ဘဏ်အကောင့်ထဲ (သုံးလို့ရတဲ့ အကောင့်မရှိရင် ငွေသားနဲ့ warning)။',
      },
      {
        en: 'In Payroll Review, check gross / deductions / net per employee.',
        my: 'Payroll Review မှာ ဝန်ထမ်းအလိုက် Gross / Deduction / Net စစ်ပါ။',
      },
      { en: 'Approve → Approved.', my: 'Approve → Approved။' },
      {
        en: 'Mark as paid → Paid. This only records the status; no bank transfer is made. Paid is final.',
        my: 'Mark as Paid → Paid (Status မှတ်ရုံသာ၊ ဘဏ်ငွေမလွှဲပါ)။ Paid ပြီးရင် ပြန်မပြင်နိုင်ပါ။',
      },
    ],
  },
  {
    type: 'paragraph',
    text: {
      en: 'If you find a mistake before Paid, use Return to Draft (with a reason). Payslips are deleted and you can process again.',
      my: 'Paid မတိုင်ခင် အမှားတွေ့ရင် Return to Draft (reason နဲ့) လုပ်ပြီး Payslip ဖျက်ကာ ပြန်တွက်နိုင်ပါတယ်။',
    },
  },
  {
    type: 'paragraph',
    text: {
      en: 'Payslips opens as a Sheet like the payroll spreadsheet (one column per earning and deduction, and a totals row); Export Excel saves the sheet as shown, filters included. Switch to Table for the paged list; the choice is remembered. A row opens the payslip.',
      my: 'Payslips ကို Payroll spreadsheet လို Sheet အဖြစ် ဖွင့်ပါတယ် (Earning နဲ့ Deduction တစ်ခုလျှင် ကော်လံတစ်ခု၊ စုစုပေါင်းအတန်း)။ Export Excel က Sheet ကို Filter အပါအဝင် ပြထားတဲ့အတိုင်း သိမ်းပါတယ်။ စာမျက်နှာခွဲစာရင်းအတွက် Table ကို ပြောင်းပါ၊ ရွေးထားတာကို မှတ်ထားပါတယ်။ အတန်းကို နှိပ်ရင် Payslip ကို ဖွင့်ပါတယ်။',
    },
  },

  // ───────────── Calculation ─────────────
  {
    type: 'heading',
    text: { en: 'How pay is calculated', my: 'Calculation အဆင့်ဆင့်' },
  },
  {
    type: 'paragraph',
    text: {
      en: 'Each employee and period is calculated in 5 steps.',
      my: 'ဝန်ထမ်းတစ်ဦးစီ၊ Period တစ်ခုစီအတွက် အောက်ပါအဆင့် ၅ ဆင့်အတိုင်း တွက်ပါတယ်။',
    },
  },
  {
    type: 'heading',
    text: {
      en: 'Step 1 — Proration (joiners / leavers)',
      my: 'အဆင့် ၁ — Proration (လဝက်အလုပ်ဝင်/ထွက်)',
    },
  },
  {
    type: 'code',
    lines: [
      'proration = daysEmployed ÷ periodDays   (calendar days)',
      'basic     = Basic × proration',
    ],
  },
  {
    type: 'paragraph',
    text: {
      en: 'An employee with no employed day in the period gets no payslip.',
      my: 'ဝန်ထမ်းက Period တစ်ရက်မှ မရှိရင် Payslip မထုတ်ပါ။',
    },
  },
  {
    type: 'paragraph',
    text: {
      en: 'Payroll → Salary Proration can change this per company, from a month; without an active rule payroll uses calendar days. Only the basic and the Fixed components follow the rule; percentages follow the prorated basic. A full month is always paid in full. Sample rules only.',
      my: 'Payroll → Salary Proration မှာ ကုမ္ပဏီအလိုက်၊ လတစ်လမှစပြီး ဒီတွက်နည်းကို ပြောင်းနိုင်ပါတယ်။ Active စည်းမျဉ်း မရှိရင် ပြက္ခဒိန်ရက်ကို သုံးပါတယ်။ Basic နဲ့ Fixed Component တွေပဲ စည်းမျဉ်းအတိုင်း တွက်ပြီး ရာခိုင်နှုန်းတွေက အချိုးချပြီး Basic ပေါ်မှာ တွက်ပါတယ်။ လပြည့် အလုပ်လုပ်ရင် အမြဲ အပြည့်ပေးပါတယ်။ နမူနာ စည်းမျဉ်းများသာ။',
    },
  },
  {
    type: 'code',
    lines: [
      'Calendar days of the month:  amount × days employed ÷ days of the month',
      'Fixed month of days:         amount × (fixed days − days not employed) ÷ fixed days',
      'Days employed ÷ fixed days:  amount × days employed ÷ fixed days   (only the 1st to the fixed-days-th count)',
      'Fixed days: 28 to 31, for example 30',
      '',
      '330,000, employed 5 of 31 days, fixed month of 30  →  330,000 × (30 − 26) ÷ 30 = 44,000',
      'Joined on the 3rd of a 31-day month, days employed ÷ 30  →  28 ÷ 30   (the 31st does not count)',
    ],
  },
  {
    type: 'paragraph',
    text: {
      en: 'The page’s Try it works an example out. With Days employed ÷ fixed days it also asks for the Part month: Joined in the month (employed to the month end) or Left in the month (employed from the 1st), because days after the fixed days are not paid.',
      my: 'စာမျက်နှာရဲ့ Try it မှာ ဥပမာ တွက်ပြပါတယ်။ Days employed ÷ fixed days ဆိုရင် Part month ကိုပါ ရွေးရပါတယ် — Joined in the month (လကုန်အထိ အလုပ်လုပ်) သို့မဟုတ် Left in the month (၁ ရက်နေ့ကစပြီး အလုပ်လုပ်)၊ သတ်မှတ်ရက်ကျော်တဲ့ ရက်တွေကို မပေးလို့ပါ။',
    },
  },
  {
    type: 'paragraph',
    text: {
      en: 'A salary that changes in the month is paid by the days of each salary, and the payslip says how. Percentages follow the split basic; Fixed components are paid as usual, from the structure in force at the end of the month. Overtime, unpaid leave, absences and late fines use the salary in force on their own day. Approved and paid periods never change.',
      my: 'လလယ်မှာ လစာပြောင်းရင် လစာတစ်ခုချင်းရဲ့ ရက်အလိုက် ခွဲပေးပြီး Payslip မှာ တွက်ပုံကို ပြပါတယ်။ ရာခိုင်နှုန်းတွေက ခွဲပြီးသား Basic ပေါ်မှာ တွက်ပါတယ်။ Fixed Component တွေကို မခွဲဘဲ လကုန်ရက်မှာ သက်ဝင်တဲ့ Structure အတိုင်း ပုံမှန်ပေးပါတယ်။ OT၊ လစာမဲ့ခွင့်၊ ပျက်ကွက်ရက်၊ နောက်ကျဒဏ်ကြေးတို့က အဲဒီရက်မှာ သက်ဝင်နေတဲ့ လစာကို သုံးပါတယ်။ Approved / Paid ဖြစ်ပြီးသား Period တွေ မပြောင်းပါ။',
    },
  },
  {
    type: 'code',
    lines: [
      '600,000 to the 14th, 700,000 from the 15th of a 31-day month:',
      '600,000 × 14 ÷ 31 + 700,000 × 17 ÷ 31  =  270,967.74 + 383,870.97  =  654,838.71',
      'Fixed month of 30 days:  600,000 × 14 ÷ 30 + 700,000 × 16 ÷ 30  =  653,333.33',
    ],
  },
  {
    type: 'heading',
    text: { en: 'Step 2 — Earnings', my: 'အဆင့် ၂ — Earnings' },
  },
  {
    type: 'list',
    items: [
      { en: 'Fixed → amount × proration', my: 'Fixed → ပမာဏ × proration' },
      {
        en: 'PercentOfBasic → prorated basic × %',
        my: 'PercentOfBasic → (prorated basic) × %',
      },
      {
        en: 'Overtime → as the overtime policy of each date says; only approved overtime counts. The default policy pays hours × hourly rate × 1.5, where hourly rate = full basic ÷ (working days × 8). A policy can pay a fixed amount per hour instead.',
        my: 'Overtime → ရက်တစ်ရက်စီရဲ့ Overtime Policy အတိုင်း တွက်ပြီး Approved OT ကိုသာ ယူပါတယ်။ Default Policy က နာရီ × နာရီစားနှုန်း × 1.5 ပေးပြီး နာရီစားနှုန်း = Basic အပြည့် ÷ (အလုပ်ရက် × 8) ဖြစ်ပါတယ်။ Policy မှာ တစ်နာရီ ပုံသေငွေလည်း သတ်မှတ်နိုင်ပါတယ်။',
      },
    ],
  },
  {
    type: 'heading',
    text: { en: 'Step 3 — Gross', my: 'အဆင့် ၃ — Gross' },
  },
  { type: 'code', lines: ['Gross = prorated basic + all earnings'] },
  {
    type: 'heading',
    text: { en: 'Step 4 — Deductions', my: 'အဆင့် ၄ — Deductions' },
  },
  {
    type: 'list',
    items: [
      { en: 'Fixed → amount × proration', my: 'Fixed → ပမာဏ × proration' },
      { en: 'PercentOfBasic → basic × %', my: 'PercentOfBasic → basic × %' },
      { en: 'PercentOfGross → gross × %', my: 'PercentOfGross → gross × %' },
      {
        en: 'Unpaid leave → days × (full basic ÷ working days). Only approved leave of an unpaid type counts; a half day is 0.5.',
        my: 'Unpaid leave → ရက် × (Basic အပြည့် ÷ အလုပ်ရက်)။ Approved ဖြစ်ပြီး လစာမဲ့ခွင့် အမျိုးအစားသာ၊ half-day = 0.5 ရက်။',
      },
    ],
  },
  {
    type: 'heading',
    text: { en: 'Step 5 — Net', my: 'အဆင့် ၅ — Net' },
  },
  { type: 'code', lines: ['Net = Gross − Total Deductions'] },

  {
    type: 'heading',
    text: { en: 'Example', my: 'ဥပမာ' },
  },
  {
    type: 'paragraph',
    text: {
      en: 'Basic 600,000 (full month), STAFF structure:',
      my: 'Basic 600,000 (လအပြည့်)၊ STAFF structure:',
    },
  },
  {
    type: 'code',
    lines: [
      'Housing 10% = 60,000 · Transport 50,000 · Meal 30,000  →  Gross = 740,000',
      'Tax 5% = 37,000 · Social 2% = 14,800  →  Deductions = 51,800',
      'Net = 688,200',
    ],
  },

  {
    type: 'heading',
    text: { en: 'How working days are counted', my: 'အလုပ်ရက်ရေတွက်ပုံ' },
  },
  {
    type: 'paragraph',
    text: {
      en: 'Working days exclude the configured weekend and the holidays in the Holiday Calendar. Unpaid leave uses this count, and so does overtime when its policy divides by the working days.',
      my: 'အလုပ်ရက်ရေတွင် သတ်မှတ်ထားတဲ့ ပိတ်ရက်ကိုနှုတ်ပြီး Holiday Calendar ရက်တွေကိုလည်း နှုတ်ပါတယ်။ Unpaid leave က ဒီအလုပ်ရက်ကို အခြေခံပြီး OT ကလည်း Policy မှာ အလုပ်ရက်နဲ့စားဖို့ သတ်မှတ်ထားရင် သုံးပါတယ်။',
    },
  },
  {
    type: 'note',
    text: {
      en: 'Current calculation uses demonstration rules: no income tax, no social security (SSB), no bank integration. In the demo build data is not stored, so it resets on reload; with the API it is saved.',
      my: 'လက်ရှိ တွက်ချက်မှုက Demo စည်းမျဉ်း ဖြစ်ပါတယ်။ Income Tax၊ SSB၊ ဘဏ်ချိတ်ဆက်မှု မပါသေးပါဘူး။ Demo Build မှာ Data မသိမ်းထားလို့ Reload လုပ်ရင် ပျောက်ပါတယ်၊ API နဲ့သုံးရင် သိမ်းထားပါတယ်။',
    },
  },
];
