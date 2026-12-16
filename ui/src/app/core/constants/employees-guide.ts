import { Bilingual, GuideBlock } from './module-guide';

/** Same text in both languages (statuses, tab names). */
const same = (text: string): Bilingual => ({ en: text, my: text });

/** Long-form Employees walkthrough: registering, the profile, statuses and validation rules. */
export const EMPLOYEES_GUIDE: readonly GuideBlock[] = [
  {
    type: 'heading',
    text: { en: 'How employee records work', my: 'ဝန်ထမ်းမှတ်တမ်း အလုပ်လုပ်ပုံ' },
  },
  {
    type: 'paragraph',
    text: {
      en: 'Each employee has one profile. Register them once, then salary, attendance and leave link to that profile.',
      my: 'ဝန်ထမ်းတစ်ဦးလျှင် Profile တစ်ခု။ တစ်ကြိမ်စာရင်းသွင်းပြီးလျှင် လစာ၊ တက်ရောက်မှုနှင့် ခွင့်တို့ ထို Profile နှင့် ချိတ်ဆက်ပါတယ်။',
    },
  },
  {
    type: 'flow',
    steps: [
      { en: '① Organization ready', my: '① Organization အဆင်သင့်' },
      { en: '② Add Employee', my: '② Add Employee' },
      { en: '③ Documents', my: '③ Documents' },
      { en: '④ Salary / Shift (separate)', my: '④ လစာ / Shift (သီးခြား)' },
      { en: '⑤ Employee List & Profile', my: '⑤ Employee List နှင့် Profile' },
    ],
  },

  // ───────────── Add ─────────────
  {
    type: 'heading',
    text: { en: '① Add Employee', my: '① Add Employee (ဝန်ထမ်းစာရင်းသွင်းခြင်း)' },
  },
  {
    type: 'paragraph',
    text: {
      en: 'Before you start, the company, branch, department, position and job grade must already exist in Organization.',
      my: 'မစတင်မီ ကုမ္ပဏီ၊ ဘဏ်ခွဲ၊ ဌာန၊ ရာထူးနှင့် Job Grade တို့ Organization တွင် ရှိပြီးသားဖြစ်ရမည်။',
    },
  },
  {
    type: 'list',
    items: [
      {
        en: 'Fill in personal details, national ID, contact, emergency contact, salary payment, employment type, joining date and the chain company → branch → department → section → position, plus the job grade.',
        my: 'ကိုယ်ရေး၊ မှတ်ပုံတင်၊ ဆက်သွယ်ရန်၊ အရေးပေါ်ဆက်သွယ်ရန်၊ လစာပေးပုံ၊ အလုပ်အမျိုးအစား၊ ဝင်ရက်နှင့် ကုမ္ပဏီ→ဘဏ်ခွဲ→ဌာန→ဌာနခွဲ→ရာထူး၊ Job Grade တို့ကို ဖြည့်ပါ။',
      },
      {
        en: 'Salary payment: choose Bank transfer (the default; bank name, account holder and account number are required) or Cash (the bank fields may stay empty, or keep an account on file: all three or none).',
        my: 'Salary payment: Bank transfer (default; ဘဏ်အမည်၊ အကောင့်ပိုင်ရှင်၊ အကောင့်နံပါတ် လိုသည်) သို့မဟုတ် Cash (ဘဏ်အချက်အလက် အလွတ်ထားနိုင်သည်၊ သို့မဟုတ် အကောင့်ကို သိမ်းထားနိုင်သည် — သုံးခုလုံး သို့မဟုတ် ဘာမှမဖြည့်) ကို ရွေးပါ။',
      },
      {
        en: 'Editing an employee, only a role with the bank account permission (Edit bank in Settings → Permissions) can change the payment method; for others it is read-only. Adding an employee, any method can be chosen.',
        my: 'ဝန်ထမ်းကို ပြင်ရာတွင် ဘဏ်အကောင့်ပြင်ခွင့် (bank account permission၊ Settings → Permissions ရှိ Edit bank) ရှိသော Role သာ Payment method ကို ပြောင်းနိုင်သည်၊ အခြားသူများအတွက် ကြည့်ရုံသာ။ ဝန်ထမ်းအသစ်ထည့်ရာတွင် မည်သည့် Method မဆို ရွေးနိုင်သည်။',
      },
      {
        en: 'You cannot change your own payment method or bank account, whatever your role: on your own record they are read-only.',
        my: 'သင့် Role မည်သို့ပင်ဖြစ်စေ ကိုယ်ပိုင် Payment method နှင့် ဘဏ်အကောင့်ကို မပြင်နိုင်ပါ။ ကိုယ့်မှတ်တမ်းတွင် ကြည့်ရုံသာ ဖြစ်သည်။',
      },
      {
        en: 'The employee code is generated automatically (EMP + the next number).',
        my: 'ဝန်ထမ်းကုဒ်ကို အလိုအလျောက်ပေးသည် (EMP + နောက်နံပါတ်)။',
      },
      {
        en: 'New employees start as Probation.',
        my: 'ဝန်ထမ်းအသစ်သည် Probation ဖြင့် စသည်။',
      },
      {
        en: 'Family, Work experience and Qualifications are lists you add rows to (up to 20 each). They appear only if your role may see personal data, and can be changed only if it may edit it.',
        my: 'Family၊ Work experience၊ Qualifications တို့သည် အတန်းများ ထပ်ထည့်နိုင်သော စာရင်းများ ဖြစ်သည် (တစ်ခုလျှင် အများဆုံး ၂၀)။ သင့် Role က ကိုယ်ရေးအချက်အလက် မြင်ခွင့်ရှိမှသာ ပေါ်ပြီး ပြင်ခွင့်ရှိမှသာ ပြင်နိုင်သည်။',
      },
      {
        en: 'You cannot change your own family, work experience or qualifications, whatever your role: on your own record they are read-only.',
        my: 'သင့် Role မည်သို့ပင်ဖြစ်စေ ကိုယ်ပိုင် Family၊ Work experience၊ Qualifications ကို မပြင်နိုင်ပါ။ ကိုယ့်မှတ်တမ်းတွင် ကြည့်ရုံသာ ဖြစ်သည်။',
      },
      {
        en: 'Profile photo (optional): upload a PNG or JPG up to 1 MB, then Change or Remove it. Without a photo the initials show. With the API, uploading or removing it needs the employees Edit permission for that employee, and the server also refuses an image larger than 4096 × 4096 pixels. The demo build keeps the photo in the browser.',
        my: 'Profile photo (မဖြည့်လည်းရ) — PNG သို့မဟုတ် JPG (1 MB အထိ) ကို Upload လုပ်ပြီး Change သို့ Remove လုပ်နိုင်သည်။ ဓာတ်ပုံမရှိလျှင် အမည် Initials ကို ပြသည်။ API ဖြင့်သုံးလျှင် Upload/Remove လုပ်ရန် ထိုဝန်ထမ်းအတွက် employees Edit ခွင့် လိုပြီး Server က 4096 × 4096 pixel ထက်ကြီးသောပုံကို ငြင်းသည်။ Demo Build တွင် ဓာတ်ပုံကို Browser ထဲတွင်သာ သိမ်းသည်။',
      },
    ],
  },
  {
    type: 'heading',
    text: { en: 'Validation rules', my: 'စစ်ဆေးချက်များ' },
  },
  {
    type: 'table',
    head: [
      { en: 'Field', my: 'အကွက်' },
      { en: 'Rule', my: 'စည်းမျဉ်း' },
    ],
    rows: [
      [
        { en: 'Employee code, work email', my: 'ဝန်ထမ်းကုဒ်၊ Work Email' },
        { en: 'Must be unique.', my: 'မထပ်ရ။' },
      ],
      [
        { en: 'Date of birth', my: 'မွေးသက္ကရာဇ်' },
        {
          en: 'Not in the future; the employee must be at least 16.',
          my: 'အနာဂတ်မရ၊ အသက် ၁၆ နှစ်နှင့်အထက်ဖြစ်ရမည်။',
        },
      ],
      [
        { en: 'Profile photo', my: 'Profile photo' },
        {
          en: 'PNG or JPG, at most 1 MB (“Choose a PNG or JPG image.” / “The image is larger than 1 MB.”).',
          my: 'PNG သို့မဟုတ် JPG၊ 1 MB အထိ (“Choose a PNG or JPG image.” / “The image is larger than 1 MB.”)။',
        },
      ],
      [
        { en: 'Probation end, exit date', my: 'Probation ပြီးရက်၊ ထွက်ရက်' },
        {
          en: 'Cannot be before the joining date.',
          my: 'ဝင်ရက်မတိုင်မီ မဖြစ်ရ။',
        },
      ],
      [
        { en: 'Organization chain', my: 'ဖွဲ့စည်းပုံ ချိတ်ဆက်မှု' },
        {
          en: 'Branch must belong to the company, department to the branch, section to the department, position to the department.',
          my: 'ဘဏ်ခွဲသည် ကုမ္ပဏီနှင့်၊ ဌာနသည် ဘဏ်ခွဲနှင့်၊ ဌာနခွဲနှင့် ရာထူးသည် ဌာနနှင့် သက်ဆိုင်ရမည်။',
        },
      ],
      [
        { en: 'Manager', my: 'Manager' },
        {
          en: 'Must exist and cannot be the employee themselves.',
          my: 'ရှိပြီးသားဖြစ်ရမည်၊ ကိုယ်တိုင်ကို မရွေးရ။',
        },
      ],
      [
        { en: 'Shift, inactive units', my: 'Shift၊ Inactive ဖြစ်သောအရာများ' },
        {
          en: 'An inactive shift, company, branch, department or position cannot be newly assigned.',
          my: 'Inactive Shift၊ ကုမ္ပဏီ၊ ဘဏ်ခွဲ၊ ဌာန၊ ရာထူးကို အသစ်မခွဲပေးနိုင်။',
        },
      ],
    ],
  },
  {
    type: 'note',
    text: {
      en: 'Saving does not create a salary, a shift or a user account. Add those separately in Payroll → Employee Salaries, Attendance → Shift Assignment and Settings → Users.',
      my: 'သိမ်းလိုက်ခြင်းက လစာ၊ Shift၊ User Account မဖန်တီးပါ — Payroll → Employee Salaries၊ Attendance → Shift Assignment၊ Settings → Users တွင် သီးခြားထည့်ရမည်။',
    },
  },

  // ───────────── List ─────────────
  {
    type: 'heading',
    text: { en: '② Employee List', my: '② Employee List' },
  },
  {
    type: 'list',
    items: [
      {
        en: 'Search by name or code, filter, sort and page through employees.',
        my: 'အမည်/ကုဒ်ဖြင့် ရှာ၊ Filter၊ စီ၊ စာမျက်နှာခွဲကြည့်နိုင်သည်။',
      },
      {
        en: 'Export the current list to Excel. New employees can also be created or updated through Data Exchange → Import.',
        my: 'လက်ရှိစာရင်းကို Excel ထုတ်နိုင်သည်။ Data Exchange → Import ဖြင့်လည်း ဝန်ထမ်းအသစ်ဖန်တီး/Update လုပ်နိုင်သည်။',
      },
      {
        en: 'Open a profile to see its tabs.',
        my: 'Profile ကိုဖွင့်လျှင် Tab များကို ကြည့်နိုင်သည်။',
      },
    ],
  },

  // ───────────── Profile ─────────────
  {
    type: 'heading',
    text: { en: 'Employee Profile tabs', my: 'Employee Profile Tab များ' },
  },
  {
    type: 'table',
    head: [
      { en: 'Tab', my: 'Tab' },
      { en: 'What it shows', my: 'ပြသည်များ' },
    ],
    rows: [
      [
        same('Overview'),
        {
          en: 'Personal information, contact details, address, emergency contact, and salary payment (the payment method, and the bank account for roles that may see it; other roles are not told whether there is one).',
          my: 'ကိုယ်ရေးအချက်အလက်၊ ဆက်သွယ်ရန်၊ လိပ်စာ၊ အရေးပေါ်ဆက်သွယ်ရန်နှင့် လစာပေးပုံ (ငွေပေးချေမှုနည်းလမ်း၊ မြင်ခွင့်ရှိသော Role အတွက် ဘဏ်အကောင့်၊ အခြား Role များကို အကောင့်ရှိမရှိပင် မပြပါ)။',
        },
      ],
      [
        same('Employment'),
        {
          en: 'Employment details, the organization chain (company to position and grade) and direct reports.',
          my: 'အလုပ်အကိုင်အသေးစိတ်၊ ဖွဲ့စည်းပုံ (ကုမ္ပဏီမှ ရာထူးနှင့် Grade)၊ လက်အောက်ဝန်ထမ်းများ။',
        },
      ],
      [
        same('Background'),
        {
          en: 'Family members, work experience and qualifications (read only; Edit opens the employee form). Only for roles that may see personal data.',
          my: 'မိသားစုဝင်များ၊ လုပ်ငန်းအတွေ့အကြုံနှင့် ပညာအရည်အချင်းများ (ကြည့်ရုံသာ၊ Edit က ဝန်ထမ်းဖောင်ကို ဖွင့်သည်)။ ကိုယ်ရေးအချက်အလက် မြင်ခွင့်ရှိသော Role အတွက်သာ။',
        },
      ],
      [
        same('History'),
        { en: 'Employment history events.', my: 'အလုပ်အကိုင် ပြောင်းလဲမှု မှတ်တမ်းများ။' },
      ],
      [same('Documents'), { en: 'Documents of this employee.', my: 'ဤဝန်ထမ်း၏ စာရွက်စာတမ်းများ။' }],
      [
        same('Salary'),
        {
          en: 'Monthly salary (sample) and where the basic sits inside the job grade band.',
          my: 'လစဉ်လစာ (နမူနာ) နှင့် Basic သည် Job Grade Band အတွင်း ဘယ်နေရာရှိသည်ကို ပြသည်။',
        },
      ],
      [same('Attendance'), { en: 'Attendance records.', my: 'တက်ရောက်မှု မှတ်တမ်းများ။' }],
      [
        same('Leave'),
        { en: 'Leave balances and requests.', my: 'ခွင့်လက်ကျန်နှင့် လျှောက်လွှာများ။' },
      ],
    ],
  },

  // ───────────── Print and letters ─────────────
  {
    type: 'heading',
    text: { en: 'Printing and letters', my: 'ပရင့်ထုတ်ခြင်းနှင့် စာများ' },
  },
  {
    type: 'paragraph',
    text: {
      en: 'Printing uses the browser: choose Print, then print on paper or save as PDF. Nothing is generated on a server.',
      my: 'ပရင့်ထုတ်ရာတွင် Browser ကိုသုံးသည် — Print ကိုနှိပ်ပြီး စက္ကူပေါ်ထုတ်ပါ သို့မဟုတ် PDF အဖြစ်သိမ်းပါ။ Server ပေါ်တွင် ဖိုင်မထုတ်ပါ။',
    },
  },
  {
    type: 'list',
    items: [
      {
        en: 'Print profile (on the profile) prints employment details, including the salary payment method. Personal and bank sections and the document list appear only if your role may see them; the account number is always masked.',
        my: 'Print profile သည် အလုပ်အကိုင်အသေးစိတ်ကို ထုတ်ပေးသည်။ ကိုယ်ရေး၊ ဘဏ်နှင့် စာရွက်စာတမ်းစာရင်းကို သင့် Role မြင်ခွင့်ရှိမှသာ ပါသည်၊ ဘဏ်အကောင့်နံပါတ်ကို အမြဲဖုံးထားသည်။',
      },
      {
        en: 'Every list has a Print button: the current view, or all matching rows (up to 1,000).',
        my: 'စာရင်းတိုင်းတွင် Print ခလုတ်ရှိသည် — လက်ရှိမြင်ကွင်း သို့မဟုတ် ကိုက်ညီသည့် အတန်းအားလုံး (အများဆုံး ၁,၀၀၀)။',
      },
      {
        en: 'Letters (on the profile) makes an employment certificate, an experience letter (only for an employee with an exit date) or a leave approval letter (for an Approved leave application; needs leave access). Type the reference number and signatory, then print.',
        my: 'Letters (Profile တွင်) သည် အလုပ်အကိုင်လက်မှတ်၊ အတွေ့အကြုံစာ (ထွက်ရက်ရှိသူအတွက်သာ) သို့မဟုတ် ခွင့်ခွင့်ပြုစာ (Approved ခွင့်လျှောက်လွှာအတွက်၊ ခွင့်ကြည့်ခွင့်လို) ကို ဖန်တီးပေးသည်။ ရည်ညွှန်းနံပါတ်နှင့် လက်မှတ်ထိုးသူကို ရိုက်ထည့်ပြီး ပရင့်ထုတ်ပါ။',
      },
    ],
  },

  // ───────────── Do-not-rehire ─────────────
  {
    type: 'heading',
    text: { en: 'Do-not-rehire list', my: 'Do-not-rehire စာရင်း' },
  },
  {
    type: 'paragraph',
    text: {
      en: 'HR can keep a list of former employees who must not be hired again. Only roles with the “view” permission can see the list and the reason; only roles with the “edit” permission can add or lift entries (in the starting setup, the HR Administrator).',
      my: 'ပြန်လည်မခန့်အပ်ရန် ဝန်ထမ်းဟောင်းများကို HR က စာရင်းထားနိုင်သည်။ “view” ခွင့်ပြုချက်ရှိသော Role များသာ စာရင်းနှင့် အကြောင်းပြချက်ကို မြင်နိုင်ပြီး “edit” ခွင့်ပြုချက်ရှိသူများသာ ထည့်/ရုပ်သိမ်းနိုင်သည် (စတင်ချိန်တွင် HR Administrator)။',
    },
  },
  {
    type: 'list',
    items: [
      {
        en: 'Employees → Do-not-rehire list shows entries (Active or Lifted). Open the profile of a former employee to add them: “Add to do-not-rehire list” appears only for an employee with an exit date who is not already listed.',
        my: 'Employees → Do-not-rehire list တွင် မှတ်တမ်းများ (Active သို့မဟုတ် Lifted) ကိုမြင်ရသည်။ ထွက်ရက်ရှိပြီး မစာရင်းသွင်းရသေးသော ဝန်ထမ်းဟောင်း၏ Profile တွင် “Add to do-not-rehire list” ပေါ်သည်။',
      },
      {
        en: 'A reason is required (500 characters at most), also when lifting. A lifted entry stays as history and the person can be listed again later.',
        my: 'အကြောင်းပြချက် လိုသည် (စာလုံး ၅၀၀ အထိ)၊ ရုပ်သိမ်းချိန်တွင်လည်း။ ရုပ်သိမ်းပြီးသော မှတ်တမ်းသည် သမိုင်းအဖြစ်ကျန်ပြီး နောက်ပိုင်း ထပ်သွင်းနိုင်သည်။',
      },
      {
        en: 'Recruitment never sees who is listed or why: a matching candidate only gets a warning badge (matched by email, phone number or national ID).',
        my: 'Recruitment သည် မည်သူစာရင်းသွင်းထားသည်၊ အဘယ်ကြောင့်ဟု မမြင်ရ — ကိုက်ညီသော Candidate တွင် သတိပေးအလံသာပြသည် (Email၊ ဖုန်း သို့မဟုတ် မှတ်ပုံတင်နံပါတ်ဖြင့် ကိုက်ညီမှုစစ်သည်)။',
      },
    ],
  },

  // ───────────── Status ─────────────
  {
    type: 'heading',
    text: { en: 'Employment status', my: 'Employment Status' },
  },
  {
    type: 'paragraph',
    text: {
      en: 'Status values: Active, Probation, On Leave, Suspended, Resigned and Terminated.',
      my: 'Status များ — Active, Probation, On Leave, Suspended, Resigned, Terminated။',
    },
  },
  {
    type: 'list',
    items: [
      {
        en: 'Resigned and Terminated need an exit date, and it cannot be before the joining date.',
        my: 'Resigned/Terminated ဖြစ်လျှင် ထွက်ရက်လိုပြီး ဝင်ရက်မတိုင်မီ မဖြစ်ရ။',
      },
      {
        en: 'Payroll prorates the month of joining and leaving by calendar days, using the joining and exit dates, unless the company’s salary proration rule says otherwise (Payroll → Salary Proration).',
        my: 'Payroll က ဝင်ရက်နှင့် ထွက်ရက်အလိုက် ဝင်/ထွက်လကို ပြက္ခဒိန်ရက်ဖြင့် (သို့မဟုတ် ကုမ္ပဏီ၏ Salary Proration စည်းမျဉ်းအတိုင်း၊ Payroll → Salary Proration) အချိုးကျ တွက်ချက်သည်။',
      },
    ],
  },

  // ───────────── Documents ─────────────
  {
    type: 'heading',
    text: { en: '③ Employee Documents', my: '③ Employee Documents' },
  },
  {
    type: 'list',
    items: [
      {
        en: 'A library per employee: contract, ID copy, certificates and so on. Upload, filter and delete entries.',
        my: 'ဝန်ထမ်းအလိုက် စာကြည့်တိုက် — စာချုပ်၊ မှတ်ပုံတင်မိတ္တူ၊ လက်မှတ်များ။ Upload လုပ်၊ Filter စစ်၊ ဖျက်နိုင်သည်။',
      },
      {
        en: 'In this version only the file name and details are stored, not the file content.',
        my: 'ဤ Version တွင် ဖိုင်အမည်နှင့် အချက်အလက်သာ သိမ်းပြီး ဖိုင်အကြောင်းအရာကို မသိမ်းပါ။',
      },
    ],
  },

  // ───────────── Delete ─────────────
  {
    type: 'heading',
    text: { en: 'Deleting an employee', my: 'ဝန်ထမ်းကို ဖျက်ခြင်း' },
  },
  {
    type: 'paragraph',
    text: {
      en: 'An employee who is the manager of others cannot be deleted. Reassign their direct reports first.',
      my: 'တခြားသူများ၏ Manager ဖြစ်နေသော ဝန်ထမ်းကို ဖျက်၍မရ။ ၎င်း၏ လက်အောက်ဝန်ထမ်းများကို အရင် ပြောင်းပေးပါ။',
    },
  },
];
