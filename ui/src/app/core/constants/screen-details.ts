import { Bilingual } from './module-guide';

const b = (en: string, my: string): Bilingual => ({ en, my });

/**
 * Detailed “what can I do here” bullets for every sidebar screen, keyed by route.
 * Shown under each screen in the Module Guide. Rules mirror what the mock services enforce.
 */
export const SCREEN_DETAILS: Readonly<Record<string, readonly Bilingual[]>> = {
  '/dashboard': [
    b(
      'KPI cards: total employees, present / late today, on leave today, absent today and new joiners in the last 30 days.',
      'KPI Card များ — ဝန်ထမ်းစုစုပေါင်း၊ ယနေ့ရောက်သူ/နောက်ကျသူ၊ ခွင့်ယူသူ၊ ပျက်ကွက်သူ၊ ၃၀ ရက်အတွင်း အသစ်ဝင်သူ။',
    ),
    b(
      'Charts: attendance today, employee growth over 12 months, department split; lists of pending leave and upcoming events.',
      'Chart များ — ယနေ့တက်ရောက်မှု၊ ၁၂ လ ဝန်ထမ်းတိုးတက်မှု၊ ဌာနအလိုက်ခွဲခြမ်း၊ ခွင့်စောင့်ဆိုင်းမှုနှင့် လာမည့်ဖြစ်ရပ်များ။',
    ),
    b(
      'Buttons: Refresh, Download report, Add employee and quick-access shortcuts to common tasks.',
      'ခလုတ်များ — Refresh၊ Download report၊ Add employee နှင့် မကြာခဏလုပ်သော အလုပ်များသို့ Shortcut။',
    ),
  ],

  '/organization/companies': [
    b(
      'Add, edit and deactivate the companies (legal entities) in the group. Company name and code must be unique.',
      'အုပ်စုအတွင်းရှိ ကုမ္ပဏီများ (Legal Entity) ကို ထည့်/ပြင်/Deactivate လုပ်သည်။ ကုမ္ပဏီအမည်နှင့် ကုဒ် မထပ်ရ။',
    ),
    b(
      'A company that branches or employees refer to cannot be deleted; deactivate it instead.',
      'ဘဏ်ခွဲ သို့ ဝန်ထမ်းများ ကိုးကားထားသော ကုမ္ပဏီကို ဖျက်၍မရ၊ Deactivate လုပ်ပါ။',
    ),
    b(
      'Export to Excel and import from Excel (Data Exchange → Import) when your role allows it. Rows are matched by the code, parents are given by their codes and Status is Active or Inactive.',
      'သင့် Role ခွင့်ပြုပါက Excel ထုတ်ခြင်းနှင့် Excel မှ ထည့်သွင်းခြင်း (Data Exchange → Import) ပြုလုပ်နိုင်သည်။ အတန်းများကို ကုဒ်ဖြင့်ချိတ်ပြီး မိခင် Record များကို ကုဒ်ဖြင့်ပေးရသည်။ Status သည် Active သို့ Inactive ဖြစ်သည်။',
    ),
  ],
  '/organization/branches': [
    b(
      'Manage offices under a company. Every branch belongs to exactly one company.',
      'ကုမ္ပဏီအောက်ရှိ ရုံးခွဲများကို စီမံသည်။ ဘဏ်ခွဲတိုင်းသည် ကုမ္ပဏီတစ်ခုတည်းနှင့်သာ သက်ဆိုင်သည်။',
    ),
    b(
      'Departments, employees and payslips show the branch they sit in.',
      'ဌာန၊ ဝန်ထမ်းနှင့် Payslip များတွင် ၎င်းတို့ရှိသော ဘဏ်ခွဲကို ပြသည်။',
    ),
    b(
      'Attendance location: Location check Off, Monitor or Enforce, an allowed radius (30 to 5,000 metres) and the latitude and longitude (required for Monitor and Enforce). Set the point on the map: search a place or address, click the map, drag the pin or use “Use my location”. The check works with the API only.',
      'Attendance location — Location check Off၊ Monitor သို့မဟုတ် Enforce၊ Allowed radius (မီတာ ၃၀ မှ ၅,၀၀၀) နှင့် Latitude/Longitude (Monitor နှင့် Enforce အတွက် လို)။ Map ပေါ်တွင် နေရာအမည်/လိပ်စာရှာ၊ Map ကို Click နှိပ်၊ Pin ကို ဆွဲရွှေ့ သို့ “Use my location” ဖြင့် နေရာသတ်မှတ်ပါ။ စစ်ဆေးခြင်းကို API ဖြင့်သာ လုပ်သည်။',
    ),
    b(
      'Export to Excel and import from Excel (Data Exchange → Import) when your role allows it. Rows are matched by the code, parents are given by their codes and Status is Active or Inactive.',
      'သင့် Role ခွင့်ပြုပါက Excel ထုတ်ခြင်းနှင့် Excel မှ ထည့်သွင်းခြင်း (Data Exchange → Import) ပြုလုပ်နိုင်သည်။ အတန်းများကို ကုဒ်ဖြင့်ချိတ်ပြီး မိခင် Record များကို ကုဒ်ဖြင့်ပေးရသည်။ Status သည် Active သို့ Inactive ဖြစ်သည်။',
    ),
  ],
  '/organization/departments': [
    b(
      'Manage departments under a branch. The branch you choose must belong to the department’s company.',
      'ဘဏ်ခွဲအောက်ရှိ ဌာနများကို စီမံသည်။ ရွေးသော ဘဏ်ခွဲသည် ဌာန၏ ကုမ္ပဏီနှင့် သက်ဆိုင်ရမည်။',
    ),
    b(
      'Used as a filter in attendance and leave lists and in the dashboard department chart.',
      'တက်ရောက်မှုနှင့် ခွင့်စာရင်းများ၏ Filter နှင့် Dashboard ဌာနအလိုက် Chart တွင် သုံးသည်။',
    ),
    b(
      'Export to Excel and import from Excel (Data Exchange → Import) when your role allows it. Rows are matched by the code, parents are given by their codes and Status is Active or Inactive.',
      'သင့် Role ခွင့်ပြုပါက Excel ထုတ်ခြင်းနှင့် Excel မှ ထည့်သွင်းခြင်း (Data Exchange → Import) ပြုလုပ်နိုင်သည်။ အတန်းများကို ကုဒ်ဖြင့်ချိတ်ပြီး မိခင် Record များကို ကုဒ်ဖြင့်ပေးရသည်။ Status သည် Active သို့ Inactive ဖြစ်သည်။',
    ),
  ],
  '/organization/sections': [
    b(
      'Manage teams inside a department (the closest thing to a “team” in this system).',
      'ဌာနအတွင်းရှိ အဖွဲ့ငယ်များကို စီမံသည် (ဤစနစ်ရှိ “Team” နှင့် အနီးဆုံး)။',
    ),
    b(
      'A section must belong to a department of the same branch.',
      'ဌာနခွဲသည် ဌာနနှင့် ဘဏ်ခွဲ ကိုက်ညီရမည်။',
    ),
    b(
      'Export to Excel and import from Excel (Data Exchange → Import) when your role allows it. Rows are matched by the code, parents are given by their codes and Status is Active or Inactive.',
      'သင့် Role ခွင့်ပြုပါက Excel ထုတ်ခြင်းနှင့် Excel မှ ထည့်သွင်းခြင်း (Data Exchange → Import) ပြုလုပ်နိုင်သည်။ အတန်းများကို ကုဒ်ဖြင့်ချိတ်ပြီး မိခင် Record များကို ကုဒ်ဖြင့်ပေးရသည်။ Status သည် Active သို့ Inactive ဖြစ်သည်။',
    ),
  ],
  '/organization/positions': [
    b(
      'Define job titles. A position belongs to a department and can report to another position (but not to itself).',
      'ရာထူးအမည်များကို သတ်မှတ်သည်။ ရာထူးသည် ဌာနတစ်ခုနှင့်သက်ဆိုင်ပြီး အခြားရာထူးသို့ Report လုပ်နိုင်သည် (ကိုယ်တိုင်ကို မရ)။',
    ),
    b(
      'Because a position belongs to one department, moving an employee to another department also means choosing a new position.',
      'ရာထူးသည် ဌာနတစ်ခုနှင့်သာဆိုင်သဖြင့် ဝန်ထမ်းကို ဌာနပြောင်းလျှင် ရာထူးအသစ်လည်း ရွေးရမည်။',
    ),
    b(
      'Export to Excel and import from Excel (Data Exchange → Import) when your role allows it. Rows are matched by the code, parents are given by their codes and Status is Active or Inactive.',
      'သင့် Role ခွင့်ပြုပါက Excel ထုတ်ခြင်းနှင့် Excel မှ ထည့်သွင်းခြင်း (Data Exchange → Import) ပြုလုပ်နိုင်သည်။ အတန်းများကို ကုဒ်ဖြင့်ချိတ်ပြီး မိခင် Record များကို ကုဒ်ဖြင့်ပေးရသည်။ Status သည် Active သို့ Inactive ဖြစ်သည်။',
    ),
  ],
  '/organization/job-grades': [
    b(
      'Define seniority levels with a minimum and maximum salary (the salary band). Maximum must not be lower than minimum.',
      'ရာထူးအဆင့်များကို အနည်းဆုံး/အများဆုံး လစာ (Salary Band) ဖြင့် သတ်မှတ်သည်။ အများဆုံးသည် အနည်းဆုံးထက် မနိမ့်ရ။',
    ),
    b(
      'The band limits an employee’s basic salary in Payroll, and the grade selects the leave policy (for example managers get more annual leave).',
      'Band သည် Payroll တွင် Basic လစာကို ကန့်သတ်ပြီး Grade က ခွင့် Policy ကို ရွေးသည် (ဥပမာ Manager များ နှစ်ပတ်လည်ခွင့်ပိုရသည်)။',
    ),
    b(
      'Export to Excel and import from Excel (Data Exchange → Import) when your role allows it. Rows are matched by the code, parents are given by their codes and Status is Active or Inactive.',
      'သင့် Role ခွင့်ပြုပါက Excel ထုတ်ခြင်းနှင့် Excel မှ ထည့်သွင်းခြင်း (Data Exchange → Import) ပြုလုပ်နိုင်သည်။ အတန်းများကို ကုဒ်ဖြင့်ချိတ်ပြီး မိခင် Record များကို ကုဒ်ဖြင့်ပေးရသည်။ Status သည် Active သို့ Inactive ဖြစ်သည်။',
    ),
  ],
  '/organization/reporting-structure': [
    b(
      'A read-only view of who reports to whom, built from each employee’s manager.',
      'ဝန်ထမ်းတစ်ဦးစီ၏ Manager အပေါ်အခြေခံသော “ဘယ်သူက ဘယ်သူ့ကို Report လုပ်သည်” ကြည့်ရန် စာမျက်နှာ (ကြည့်ရုံသာ)။',
    ),
    b(
      'To change it, edit the employee’s manager on the employee form.',
      'ပြောင်းလိုလျှင် ဝန်ထမ်း Form တွင် Manager ကို ပြင်ပါ။',
    ),
    b(
      'Show it By employee, By department or By position, as a Chart or a List; search, Expand all / Collapse all, zoom and Full screen. Export image saves the chart, as it is open, as a PNG image.',
      'By employee၊ By department သို့မဟုတ် By position အလိုက် Chart သို့မဟုတ် List အဖြစ် ကြည့်နိုင်သည် — ရှာဖွေ၊ Expand all / Collapse all၊ Zoom နှင့် Full screen။ Export image က Chart ကို ဖွင့်ထားသည့်အတိုင်း PNG ပုံအဖြစ် သိမ်းသည်။',
    ),
  ],

  '/employees/list': [
    b(
      'Search by name or code, filter, sort and page through employees. Export the current list to Excel.',
      'အမည်/ကုဒ်ဖြင့် ရှာ၊ Filter၊ စီ၊ စာမျက်နှာခွဲကြည့်နိုင်သည်။ လက်ရှိစာရင်းကို Excel ထုတ်နိုင်သည်။',
    ),
    b(
      'Print the current view or all matching rows (up to 1,000) from the browser. On a profile: Print profile, and Letters for an employment certificate, experience letter or leave approval letter.',
      'လက်ရှိမြင်ကွင်း သို့မဟုတ် ကိုက်ညီသည့်အတန်းအားလုံး (အများဆုံး ၁,၀၀၀) ကို Browser မှ ပရင့်ထုတ်နိုင်သည်။ Profile တွင် Print profile နှင့် Letters (အလုပ်အကိုင်လက်မှတ်၊ အတွေ့အကြုံစာ၊ ခွင့်ခွင့်ပြုစာ) ရှိသည်။',
    ),
    b(
      'Open a profile for tabs: overview, employment, background, history, documents, salary, attendance and leave.',
      'Profile ကိုဖွင့်လျှင် Overview, Employment, Background, History, Documents, Salary, Attendance, Leave Tab များကြည့်နိုင်သည်။',
    ),
    b(
      'Status values: Active, Probation, On Leave, Suspended, Resigned, Terminated. A resigned or terminated employee needs an exit date.',
      'Status များ — Active, Probation, On Leave, Suspended, Resigned, Terminated။ Resigned/Terminated ဖြစ်လျှင် ထွက်ရက်လို။',
    ),
  ],
  '/employees/new': [
    b(
      'Register an employee: personal details, national ID, contact, emergency contact, salary payment (Bank or Cash), employment type, joining date and the full chain company → branch → department → section → position and grade.',
      'ဝန်ထမ်းစာရင်းသွင်းသည် — ကိုယ်ရေး၊ မှတ်ပုံတင်၊ ဆက်သွယ်ရန်၊ အရေးပေါ်ဆက်သွယ်ရန်၊ လစာပေးပုံ (Bank သို့ Cash)၊ အလုပ်အမျိုးအစား၊ ဝင်ရက်၊ ကုမ္ပဏီ→ဘဏ်ခွဲ→ဌာန→ဌာနခွဲ→ရာထူးနှင့် Grade။',
    ),
    b(
      'The employee code is generated (EMP + next number). Work email and code must be unique; age must be 16 or more.',
      'ဝန်ထမ်းကုဒ်ကို အလိုအလျောက်ပေးသည် (EMP + နောက်နံပါတ်)။ Email နှင့် ကုဒ် မထပ်ရ၊ အသက် ၁၆ နှစ်နှင့်အထက်။',
    ),
    b(
      'New employees start as Probation. Saving does not create a salary, shift or user account: add those separately.',
      'ဝန်ထမ်းအသစ်သည် Probation ဖြင့်စသည်။ သိမ်းလိုက်ခြင်းက လစာ၊ Shift၊ User Account မဖန်တီးပါ — သီးခြားထည့်ရမည်။',
    ),
    b(
      'When editing, changing the payment method needs Edit bank. Nobody changes their own payment method or bank account: on your own record they are read-only.',
      'ပြင်ရာတွင် Payment method ပြောင်းရန် Edit bank ခွင့်လိုသည်။ ကိုယ်ပိုင် Payment method နှင့် ဘဏ်အကောင့်ကို မည်သူမျှ မပြင်နိုင် — ကိုယ့်မှတ်တမ်းတွင် ကြည့်ရုံသာ။',
    ),
    b(
      'Profile photo (optional): PNG or JPG up to 1 MB, with Change and Remove; without a photo the initials show. With the API, uploading or removing it needs the employees Edit permission.',
      'Profile photo (မဖြည့်လည်းရ) — PNG သို့မဟုတ် JPG (1 MB အထိ)၊ Change နှင့် Remove ပါသည်။ ဓာတ်ပုံမရှိလျှင် Initials ကို ပြသည်။ API ဖြင့်သုံးလျှင် Upload/Remove လုပ်ရန် employees Edit ခွင့် လိုသည်။',
    ),
  ],
  '/employees/do-not-rehire': [
    b(
      'Former employees who must not be hired again. Filter Active (in force) or Lifted, and search by employee code or name. Open an entry to read its reason.',
      'ပြန်လည်မခန့်အပ်ရန် ဝန်ထမ်းဟောင်းများ။ Active (အသက်ဝင်) သို့မဟုတ် Lifted ဖြင့် Filter စစ်၍ ဝန်ထမ်းကုဒ်/အမည်ဖြင့်ရှာနိုင်သည်။ မှတ်တမ်းကိုဖွင့်၍ အကြောင်းပြချက်ဖတ်နိုင်သည်။',
    ),
    b(
      'Add entry: choose a former employee (one with an exit date) and give a reason (500 characters at most). One entry in force per person. Lift entry needs a reason; the entry stays as history.',
      'Add entry — ထွက်ရက်ရှိသော ဝန်ထမ်းဟောင်းကိုရွေး၍ အကြောင်းပြချက် (စာလုံး ၅၀၀ အထိ) ပေးပါ။ လူတစ်ဦးလျှင် အသက်ဝင်မှတ်တမ်း တစ်ခုသာ။ Lift entry တွင် အကြောင်းပြချက်လို၊ မှတ်တမ်းသည် သမိုင်းအဖြစ်ကျန်သည်။',
    ),
    b(
      'Needs the “view do-not-rehire” permission to open; adding or lifting needs the “edit” permission. The reason is shown here and on the former employee’s profile only.',
      'ဖွင့်ရန် “view do-not-rehire” ခွင့်ပြုချက်လိုပြီး ထည့်/ရုပ်သိမ်းရန် “edit” ခွင့်ပြုချက်လို။ အကြောင်းပြချက်ကို ဤနေရာနှင့် ဝန်ထမ်းဟောင်း Profile တွင်သာ ပြသည်။',
    ),
  ],
  '/employees/documents': [
    b(
      'A library of documents per employee (contract, ID copy, certificates…). You can upload, filter and delete entries.',
      'ဝန်ထမ်းအလိုက် စာရွက်စာတမ်းစာကြည့်တိုက် (စာချုပ်၊ မှတ်ပုံတင်မိတ္တူ၊ လက်မှတ်များ…)။ Upload လုပ်၊ Filter စစ်၊ ဖျက်နိုင်သည်။',
    ),
    b(
      'In this version only the file name and details are stored, not the file content.',
      'ဤ Version တွင် ဖိုင်အမည်နှင့် အချက်အလက်သာ သိမ်းပြီး ဖိုင်အကြောင်းအရာကို မသိမ်းပါ။',
    ),
  ],

  '/attendance/dashboard': [
    b(
      'Any day at a glance: scheduled, checked in, late, absent, on leave and half day, the attendance rate (checked in ÷ scheduled people not on leave), a department breakdown and the last 14 days.',
      'မည်သည့်နေ့မဆို အကျဉ်းချုပ် — အလုပ်ဆင်းရမည့်သူ၊ ရောက်သူ၊ နောက်ကျသူ၊ ပျက်ကွက်သူ၊ ခွင့်ယူသူ၊ နေ့တစ်ဝက်၊ Attendance rate (ခွင့်မယူသူထဲမှ ရောက်သူ %)၊ ဌာနအလိုက်နှင့် နောက်ဆုံး ၁၄ ရက်။',
    ),
    b(
      'On a day nobody was scheduled (weekend or holiday) a banner says so and offers the latest earlier working day. Select a bar of the 14-day chart to open that day.',
      'မည်သူမျှ အလုပ်ဆင်းရန်မရှိသည့်နေ့ (စနေ၊ တနင်္ဂနွေ သို့ အားလပ်ရက်) တွင် သတိပေးချက်ပြပြီး နောက်ဆုံးအလုပ်လုပ်သည့်နေ့သို့ သွားနိုင်သည်။ ၁၄ ရက် Chart ၏ Bar ကိုရွေး၍ ထိုနေ့ကို ဖွင့်နိုင်သည်။',
    ),
  ],
  '/attendance/check-in': [
    b(
      'Clock in and out (simulated). The system creates the day’s record from the employee’s shift.',
      'အလုပ်ဝင်/ထွက် မှတ်တမ်း (နမူနာ)။ ဝန်ထမ်း၏ Shift အလိုက် ထိုနေ့ မှတ်တမ်းကို စနစ်က ဖန်တီးသည်။',
    ),
    b(
      'Blocked on a day of approved leave; no double check-in; check-out needs a check-in. A punch on a weekend or holiday counts as Present with a remark.',
      'ခွင့်ပြုပြီးနေ့တွင် မရ၊ Check-in နှစ်ကြိမ်မရ၊ Check-out ရန် Check-in လို။ စနေ/တနင်္ဂနွေ/အားလပ်ရက် Punch သည် မှတ်ချက်နှင့် Present ဖြစ်သည်။',
    ),
  ],
  '/attendance/punch-locations': [
    b(
      'The location check of each punch at branches whose location check is Monitor or Enforce. HR staff only; rows are removed after 90 days by default.',
      'Location check ကို Monitor သို့ Enforce ထားသော Branch များ၏ Punch တစ်ခုစီ တည်နေရာစစ်ဆေးချက်။ HR သာကြည့်နိုင်ပြီး ၉၀ ရက်ကျော်လျှင် ဖျက်သည်။',
    ),
    b(
      'Enforce refuses a check-in outside the radius, with a simulated or imprecise position, or from the web. A check-out is never refused.',
      'Enforce သည် Radius အပြင်၊ Fake GPS၊ မတိကျသောတည်နေရာ သို့ Web မှ Check-in ကို ပယ်သည်။ Check-out ကို မပယ်ပါ။',
    ),
  ],
  '/attendance/records': [
    b(
      'Daily records with check-in/out, worked time, late and early minutes and status (Present, Late, Half Day, Absent, On Leave).',
      'နေ့စဉ်မှတ်တမ်း — ဝင်/ထွက်အချိန်၊ အလုပ်လုပ်ချိန်၊ နောက်ကျ/စောပြန်မိနစ်နှင့် Status။',
    ),
    b(
      'Late = check-in after shift start plus grace time. Half Day = under 4 hours worked after the break.',
      'Late = Shift စချိန် + Grace ကျော်၍ ဝင်ခြင်း။ Half Day = အနားယူချိန်နုတ်ပြီး ၄ နာရီမပြည့်ခြင်း။',
    ),
    b(
      'Payroll reads records only through the rules that are on (absence deduction, attendance bonus, late fines); wrong ones are fixed through Adjustments.',
      'Payroll သည် မှတ်တမ်းများကို ဖွင့်ထားသော စည်းမျဉ်းများ (Absence deduction၊ Attendance bonus၊ Late fine) မှတစ်ဆင့်သာ ဖတ်သည်။ အမှားများကို Adjustments ဖြင့် ပြင်ရသည်။',
    ),
    b(
      'Opens on today, with days off and holidays hidden. The Period dropdown offers Today, Last 7 / 14 / 30 days, This month, Last month and Custom range, which opens a From – To calendar.',
      'ယနေ့ဖြင့် ဖွင့်ပြီး ပိတ်ရက်နှင့် အားလပ်ရက်များကို ဖျောက်ထားသည်။ Period dropdown တွင် Today၊ Last 7 / 14 / 30 days၊ This month၊ Last month နှင့် Custom range ရှိပြီး Custom range က From – To ပြက္ခဒိန်ကို ဖွင့်သည်။',
    ),
    b(
      'Each check-in and check-out has its own source (Fingerprint, Face, Card, Mobile, Web, Manual from an approved adjustment, or Import), shown under the times. The Source filter keeps the records with either time from that source; the Excel export has a Check In Source and a Check Out Source column.',
      'Check-in နှင့် Check-out တစ်ခုချင်းစီတွင် ကိုယ်ပိုင် Source (Fingerprint၊ Face၊ Card၊ Mobile၊ Web၊ ခွင့်ပြုပြီး Adjustment မှ Manual သို့မဟုတ် Import) ရှိပြီး အချိန်အောက်တွင် ပြသည်။ Source filter က အချိန်တစ်ခုခု ထို Source ဖြင့်ဖြစ်သော မှတ်တမ်းများကို ပြသည်။ Excel ဖိုင်တွင် Check In Source နှင့် Check Out Source ကော်လံ ပါသည်။',
    ),
    b(
      'Export the records to Excel (export only: records come from punches and approved adjustments, so there is no import). The filters and date range apply to the file.',
      'မှတ်တမ်းများကို Excel ထုတ်နိုင်သည် (ထုတ်ရန်သာ — မှတ်တမ်းများသည် Punch နှင့် ခွင့်ပြုပြီး Adjustment မှလာသဖြင့် Import မရှိ)။ Filter နှင့် ရက်စွဲအပိုင်းအခြားက ဖိုင်ကို သက်ရောက်သည်။',
    ),
  ],
  '/attendance/exceptions': [
    b(
      'A filtered list of late arrivals and early departures so supervisors can follow up.',
      'နောက်ကျ/စောစောပြန် ချွင်းချက်များကိုသာ စစ်ထုတ်ပြသော စာရင်း — Supervisor များ ဆက်လက်ဆောင်ရွက်ရန်။',
    ),
    b(
      'Late and absent days change pay only through rules HR turns on: late fines (Fines → Fine Policy) and, in Payroll, the absence deduction and the attendance bonus. Approved unpaid leave is always deducted.',
      'နောက်ကျ/ပျက်ကွက်ရက်များသည် HR ဖွင့်ထားသော စည်းမျဉ်းများမှတစ်ဆင့်သာ လစာကို ပြောင်းသည် — Late fine (Fines → Fine Policy) နှင့် Payroll ရှိ Absence deduction၊ Attendance bonus။ ခွင့်ပြုပြီး လစာမဲ့ခွင့်ကို အမြဲနုတ်သည်။',
    ),
    b(
      'Opens on the last 14 days. The Period dropdown (Today, Last 7 / 14 / 30 days, This month, Last month, Custom range) and the Source filter work as on Attendance Records.',
      'နောက်ဆုံး ၁၄ ရက်ဖြင့် ဖွင့်သည်။ Period dropdown (Today၊ Last 7 / 14 / 30 days၊ This month၊ Last month၊ Custom range) နှင့် Source filter သည် Attendance Records တွင်ကဲ့သို့ပင် ဖြစ်သည်။',
    ),
  ],
  '/attendance/shifts': [
    b(
      'Define shifts: start and end time, break, grace minutes, work days and night shift.',
      'Shift သတ်မှတ်သည် — စ/ဆုံးချိန်၊ အနားယူချိန်၊ Grace မိနစ်၊ အလုပ်ရက်များနှင့် ညဆိုင်း။',
    ),
    b(
      'These settings drive Late, Half Day and overtime calculations. An inactive shift cannot be newly assigned.',
      'ဤ Setting များက Late၊ Half Day နှင့် OT တွက်ချက်မှုကို ဆုံးဖြတ်သည်။ Inactive Shift ကို အသစ်မခွဲပေးနိုင်။',
    ),
  ],
  '/attendance/rotation-patterns': [
    b(
      'Define rotation patterns: a cycle of steps, each a shift or Off for 1 to 90 days (at most 366 days per cycle). The preview shows four weeks of the cycle.',
      'Rotation Pattern သတ်မှတ်သည် — အဆင့်တစ်ခုစီသည် Shift သို့မဟုတ် Off ဖြစ်ပြီး ၁ ရက်မှ ၉၀ ရက်အထိ (စက်ဝန်းတစ်ခု အများဆုံး ၃၆၆ ရက်)။ Preview တွင် စက်ဝန်း၏ လေးပတ်စာကို ပြသည်။',
    ),
    b(
      'On a rotation the cycle decides the working days: a working step counts on any weekday and an Off step is a day off (shown as Weekend); the shift’s own working days are ignored. Holidays still apply.',
      'Rotation တွင် အလုပ်ရက်ကို စက်ဝန်းက ဆုံးဖြတ်သည် — အလုပ်အဆင့်သည် မည်သည့်နေ့မဆို အလုပ်ရက်ဖြစ်ပြီး Off အဆင့်သည် နားရက် (Weekend ဟုပြ) ဖြစ်သည်။ Shift ၏ ကိုယ်ပိုင်အလုပ်ရက်များကို မသုံးပါ။ အားလပ်ရက်များ ဆက်လက်သက်ရောက်သည်။',
    ),
    b(
      'Once a shift assignment uses a pattern its steps cannot change: copy it to make a changed version. A pattern in use cannot be deleted; deactivate it instead.',
      'Shift Assignment က အသုံးပြုပြီးသော Pattern ၏ အဆင့်များကို မပြောင်းနိုင်ပါ — ပြောင်းလိုလျှင် Copy လုပ်ပါ။ အသုံးပြုနေသော Pattern ကို မဖျက်နိုင်ပါ — Deactivate လုပ်ပါ။',
    ),
  ],
  '/attendance/holidays': [
    b(
      'Add, edit or delete public and company holidays. A company holiday is for all companies or one company. A date holds one holiday for all companies, or one per company.',
      'အများပြည်သူနှင့် ကုမ္ပဏီအားလပ်ရက်များကို ထည့်၊ ပြင်၊ ဖျက်နိုင်သည်။ ကုမ္ပဏီအားလပ်ရက်ကို ကုမ္ပဏီအားလုံး သို့မဟုတ် ကုမ္ပဏီတစ်ခုအတွက် သတ်မှတ်နိုင်သည်။ တစ်ရက်တွင် ကုမ္ပဏီအားလုံးအတွက် အားလပ်ရက်တစ်ခု သို့မဟုတ် ကုမ္ပဏီတစ်ခုလျှင် တစ်ခု ရှိနိုင်သည်။',
    ),
    b(
      "Holidays affect leave day counts and working days of the employees they apply to (a company holiday only to that company's staff): they are not counted as leave days, and payroll excludes them from working days. Punches on a holiday count as Present.",
      'အားလပ်ရက်များသည် သက်ဆိုင်သော ဝန်ထမ်းများ၏ ခွင့်ရက်ရေနှင့် အလုပ်ရက်ရေကို သက်ရောက်သည် (ကုမ္ပဏီအားလပ်ရက်သည် ထိုကုမ္ပဏီဝန်ထမ်းများကိုသာ) — ခွင့်ရက်အဖြစ် မရေတွက်ပါ၊ လစာတွက်ချက်ရာတွင်လည်း အလုပ်ရက်မှ နုတ်သည်။ အားလပ်ရက်တွင် Punch လုပ်လျှင် Present ဟု သတ်မှတ်သည်။',
    ),
  ],
  '/attendance/shift-assignment': [
    b(
      'Assign a shift to employees (one at a time or in bulk).',
      'ဝန်ထမ်းများကို Shift ခွဲပေးသည် (တစ်ဦးချင်း သို့ အစုလိုက်)။',
    ),
    b(
      'Or choose Rotation and a rotation pattern. The cycle start is the day the first step falls on: empty means the start date; an earlier date (up to 366 days before) lets two teams run the same pattern in different phases. The Current shift column shows the rotation in force today.',
      'သို့မဟုတ် Rotation နှင့် Rotation Pattern ကို ရွေးပါ။ Cycle start သည် ပထမအဆင့် စသည့်ရက်ဖြစ်သည် — ဗလာဆိုလျှင် စမည့်ရက်ကို သုံးသည်။ စောသောရက် (၃၆၆ ရက်အတွင်း) ကို ရွေးလျှင် အဖွဲ့နှစ်ဖွဲ့သည် Pattern တစ်ခုတည်းကို အဆင့်မတူဘဲ လည်ပတ်နိုင်သည်။ Current shift ကော်လံတွင် ယနေ့ သက်ရောက်နေသော Rotation ကို ပြသည်။',
    ),
    b(
      'Choose when the new shift starts. Today applies at once; a later date (up to a year ahead) schedules the move: the Since column then shows “Moves to … on …”, and the shift changes when that day begins. Several moves can wait for one employee: each lasts until the next one starts, and a new assignment replaces only a move that starts on the same date. Use the × beside a move to cancel just that one. An employee who leaves keeps their shift and every scheduled move is cancelled.',
      'Shift အသစ် စမည့်ရက်ကို ရွေးပါ။ ယနေ့ဆိုလျှင် ချက်ချင်းသက်ရောက်သည်။ နောက်ရက် (တစ်နှစ်အတွင်း) ဆိုလျှင် Since ကော်လံတွင် “Moves to … on …” ဟုပြပြီး ထိုရက်စတွင် ပြောင်းသည်။ ဝန်ထမ်းတစ်ဦးအတွက် ပြောင်းရွှေ့မှု အများအပြားကို ကြိုတင်စီစဉ်ထားနိုင်သည် — တစ်ခုစီသည် နောက်တစ်ခု မစမချင်း သက်ရောက်သည်။ ခွဲပေးမှုအသစ်သည် စမည့်ရက်တူသော ပြောင်းရွှေ့မှုကိုသာ အစားထိုးသည်။ ပြောင်းရွှေ့မှုဘေးရှိ × ကိုနှိပ်၍ ထိုတစ်ခုတည်းကို ပယ်ဖျက်နိုင်သည်။ နုတ်ထွက်သွားသော ဝန်ထမ်းသည် လက်ရှိ Shift အတိုင်းကျန်ပြီး စီစဉ်ထားသမျှ ပြောင်းရွှေ့မှုအားလုံးကို ပယ်ဖျက်သည်။',
    ),
    b(
      'A change applies to punches from its start date; existing records keep their old shift.',
      'ပြောင်းလဲမှုသည် စမည့်ရက်မှစ၍ Punch များအတွက်သာ — ရှိပြီးသားမှတ်တမ်းများသည် Shift အဟောင်းအတိုင်းကျန်သည်။',
    ),
    b(
      'The “No shift yet” card lists employees without a shift. Employees who are already on the chosen shift on that date are skipped.',
      '“No shift yet” ကတ်သည် Shift မရှိသေးသော ဝန်ထမ်းများကို ပြသည်။ ရွေးထားသော Shift ပေါ်ရှိပြီးသူ (သို့ ထိုရက်တွင် ပြောင်းရန်စီစဉ်ပြီးသူ) များကို ကျော်သည်။',
    ),
    b(
      'Export every employee with the current shift to Excel, or import a file with Employee Code and Shift Code to assign shifts in bulk (Data Exchange → Import).',
      'ဝန်ထမ်းတိုင်း၏ လက်ရှိ Shift ကို Excel ထုတ်နိုင်သည်။ Employee Code နှင့် Shift Code ပါသော ဖိုင်ကို Import လုပ်၍ Shift များကို အစုလိုက်ခွဲပေးနိုင်သည် (Data Exchange → Import)။',
    ),
  ],
  '/attendance/schedules': [
    b(
      'A weekly grid showing, for each employee, working days, holidays and approved leave.',
      'ဝန်ထမ်းတစ်ဦးစီ၏ အလုပ်ရက်၊ အားလပ်ရက်နှင့် ခွင့်ပြုပြီးခွင့်ကို အပတ်စဉ် Grid ဖြင့်ပြသည်။',
    ),
    b(
      'It is a read-only view built from shifts, holidays and leave: change those to change the schedule.',
      'Shift၊ အားလပ်ရက်နှင့် ခွင့်မှ တည်ဆောက်သော ကြည့်ရုံသာစာမျက်နှာ — ပြောင်းလိုလျှင် ထိုအရာများကို ပြင်ပါ။',
    ),
  ],
  '/attendance/overtime': [
    b(
      'Request overtime for a date with start and end time, then approve or reject. The overtime policy of the employee sets how short or long it may be; it cannot overlap the shift or be in the future. If the policy does not pay the employee, the form says so.',
      'ရက်စွဲတစ်ခုအတွက် စ/ဆုံးအချိန်ဖြင့် OT တောင်းခံပြီး ခွင့်ပြု/ပယ်ချသည်။ အနည်းဆုံး/အများဆုံး ကြာချိန်ကို ဝန်ထမ်း၏ Overtime Policy က သတ်မှတ်သည်။ Shift နှင့် မထပ်ရ၊ အနာဂတ်မရ။ Policy အရ OT မပေးသော ဝန်ထမ်းဖြစ်လျှင် Form တွင် ပြသည်။',
    ),
    b(
      'Opens on Pending. Approve or reject from the row; an approval can be undone from the toast for a few seconds. Rejecting needs remarks, shown to the employee.',
      'Pending ကို အရင်ပြသည်။ Row မှာပဲ ခွင့်ပြု/ပယ်ချနိုင်ပြီး ခွင့်ပြုပြီးနောက် toast ထဲက Undo ဖြင့် စက္ကန့်အနည်းငယ်အတွင်း ပြန်ဖျက်နိုင်သည်။ ပယ်ချရန် Remarks လိုသည် (ဝန်ထမ်းမြင်ရသည်)။',
    ),
    b(
      'Each request shows its effect: a missing check-in or check-out filled, a late mark removed (from the shift start plus grace), the change in time at work, or a half day.',
      'Request တစ်ခုချင်းစီ၏ အကျိုးသက်ရောက်မှုကို ပြသည်: ပျောက်နေသော Check-in/Check-out ဖြည့်ခြင်း၊ Late ဖယ်ခြင်း (Shift စချိန် + Grace မှ)၊ အလုပ်ချိန် အပြောင်းအလဲ သို့ Half day။',
    ),
    b(
      'Only approved requests are paid in Payroll, at the rates of the overtime policy (Payroll → Overtime Policies). One request per employee per date.',
      'ခွင့်ပြုပြီးတောင်းခံမှုများကိုသာ Payroll တွင် Overtime Policy ၏ နှုန်းဖြင့် ပေးသည် (Payroll → Overtime Policies)။ ဝန်ထမ်း၊ ရက်စွဲတစ်ခုလျှင် တစ်ခုသာ။',
    ),
    b(
      'Approve before processing payroll. Overtime approved later is left out with a warning or paid in the next payroll, as the policy says.',
      'Payroll Process မလုပ်မီ ခွင့်ပြုပါ။ နောက်မှခွင့်ပြုလျှင် Policy အတိုင်း သတိပေးချက်နှင့်ချန်ထားသည် သို့မဟုတ် နောက် Payroll တွင် ပေးသည်။',
    ),
  ],
  '/attendance/adjustments': [
    b(
      'Ask to correct a wrong record (new check-in/out times or status) with a reason; the date cannot be in the future.',
      'မှားယွင်းသောမှတ်တမ်းကို ပြင်ရန် အကြောင်းပြချက်ဖြင့် တောင်းဆိုသည် (အချိန်အသစ် သို့ Status)။ အနာဂတ်ရက်မရ။',
    ),
    b(
      'A day without a record (“No record: one is created on approval”) needs both times and may not fall on approved full-day leave. Today only, the check-out may be left empty: “Still at work? Leave it empty: your check-out punch completes the day once this request is approved.”',
      'မှတ်တမ်းမရှိသောရက် (“No record: one is created on approval”) တွင် အချိန်နှစ်ခုလုံး လိုပြီး တစ်ရက်လုံးခွင့် ခွင့်ပြုထားသောရက် မဖြစ်ရ။ ယနေ့အတွက်သာ Check-out ကို အလွတ်ထားနိုင်သည် — “Still at work? Leave it empty: your check-out punch completes the day once this request is approved.”။',
    ),
    b(
      'Bulk adjustment (attendance:Approve; managers: their direct reports): one date and the same times for up to 200 employees. It creates one Pending request each, fills only missing times and lists the employees it skipped and why. The check-out may be left empty for today only.',
      'Bulk adjustment (attendance:Approve၊ Manager များမှာ မိမိလက်အောက်ဝန်ထမ်းများသာ) — ရက်တစ်ရက်နှင့် အချိန်တူကို ဝန်ထမ်း ၂၀၀ အထိ။ တစ်ဦးလျှင် Pending တောင်းဆိုမှု တစ်ခုစီ ဖန်တီးပြီး မရှိသေးသောအချိန်ကိုသာ ဖြည့်ကာ ကျော်ခဲ့သော ဝန်ထမ်းများနှင့် အကြောင်းရင်းကို ပြသည်။ Check-out ကို ယနေ့အတွက်သာ အလွတ်ထားနိုင်သည်။',
    ),
    b(
      'Tick pending requests and use Approve selected or Reject selected to decide many at once; rejecting needs remarks.',
      'Pending တောင်းဆိုမှုများကို ရွေးပြီး Approve selected သို့ Reject selected ဖြင့် တစ်ပြိုင်နက် ဆုံးဖြတ်နိုင်သည်၊ ပယ်ချလျှင် Remarks လိုသည်။',
    ),
    b(
      'One Pending request per employee per date. When approved, the record is recalculated and marked Manual.',
      'ဝန်ထမ်း၊ ရက်စွဲတစ်ခုလျှင် Pending တစ်ခုသာ။ ခွင့်ပြုလျှင် မှတ်တမ်းကို ပြန်တွက်ပြီး Manual အဖြစ်မှတ်သည်။',
    ),
    b(
      'Opens on Pending. Approve or reject from the row; an approval can be undone from the toast for a few seconds. Rejecting needs remarks, shown to the employee.',
      'Pending ကို အရင်ပြသည်။ Row မှာပဲ ခွင့်ပြု/ပယ်ချနိုင်ပြီး ခွင့်ပြုပြီးနောက် toast ထဲက Undo ဖြင့် စက္ကန့်အနည်းငယ်အတွင်း ပြန်ဖျက်နိုင်သည်။ ပယ်ချရန် Remarks လိုသည် (ဝန်ထမ်းမြင်ရသည်)။',
    ),
  ],

  '/leave/types': [
    b(
      'Define leave types (annual, casual, sick, maternity, unpaid…): default days, whether paid, maximum consecutive days, whether a document is required and any gender restriction.',
      'ခွင့်အမျိုးအစားများ သတ်မှတ်သည် (နှစ်ပတ်လည်၊ ရံဖန်ရံခါ၊ နာမကျန်း၊ မီးဖွား၊ လစာမဲ့…) — ပုံသေရက်၊ လစာရ/မရ၊ ဆက်တိုက်ယူနိုင်ရက်၊ စာရွက်လို/မလို၊ ကျား/မ ကန့်သတ်ချက်။',
    ),
    b(
      'Maternity leave is for female employees and paternity leave for male employees.',
      'မီးဖွားခွင့်သည် အမျိုးသမီးများအတွက်၊ Paternity ခွင့်သည် အမျိုးသားများအတွက်။',
    ),
  ],
  '/leave/policies': [
    b(
      'Decide how many days an employee gets, by leave type, job grade, employment type and minimum months of service.',
      'ခွင့်အမျိုးအစား၊ Job Grade၊ အလုပ်အမျိုးအစားနှင့် အနည်းဆုံးအလုပ်သက်လအလိုက် ရက်အရေအတွက် သတ်မှတ်သည်။',
    ),
    b(
      'The most specific eligible policy wins (a grade match beats a general one). A policy can accrue monthly (days × month ÷ 12).',
      'အတိကျဆုံး သင့်တော်သော Policy ကို အသုံးပြုသည် (Grade ကိုက်လျှင် ယေဘုယျထက်သာ)။ လစဉ်စုဆောင်းနိုင်သည် (ရက် × လ ÷ ၁၂)။',
    ),
  ],
  '/leave/sandwich': [
    b(
      'When an employee takes leave on the last working day before a holiday or weekend and on the first working day after it, those two days become unpaid. Holidays and weekends have their own switch; both are off at first.',
      'ပိတ်ရက် သို့မဟုတ် စနေ/တနင်္ဂနွေ မတိုင်မီ နောက်ဆုံးအလုပ်ရက်နှင့် ပြီးနောက် ပထမအလုပ်ရက် နှစ်ရက်လုံး ခွင့်ယူလျှင် ထိုနှစ်ရက်သည် လစာမဲ့ ဖြစ်သည်။ ပိတ်ရက်နှင့် စနေ/တနင်္ဂနွေအတွက် ခလုတ်သီးခြားစီရှိပြီး အစတွင် နှစ်ခုလုံး ပိတ်ထားသည်။',
    ),
    b(
      'Only leave types with “Sandwich rule” on are affected (Leave Types). Long leave stays paid from the number of working days you set. Two separate requests count together; a half day does not count as a side.',
      'Leave Types တွင် “Sandwich rule” ဖွင့်ထားသော ခွင့်အမျိုးအစားများသာ သက်ဆိုင်သည်။ သတ်မှတ်ထားသော အလုပ်ရက်အရေအတွက်နှင့်အထက် ခွင့်ရှည်သည် လစာရသည်။ သီးခြားတင်ထားသော ခွင့်နှစ်ခုကို ပေါင်း၍ တွက်သည်။ တစ်ဝက်ခွင့်ကို မရေတွက်ပါ။',
    ),
    b(
      'The request form and the approval screen show the days before they become unpaid. An approver can keep a day paid with a reason, in the details of the approved leave, but never for their own leave.',
      'လစာမဲ့ဖြစ်မည့်ရက်များကို ခွင့်တင်သည့် Form နှင့် Approval မျက်နှာပြင်တွင် ကြိုပြသည်။ ခွင့်ပြုပြီးသော ခွင့်၏ Details တွင် Approver က အကြောင်းပြချက်ဖြင့် လစာပေးနိုင်သည် (မိမိကိုယ်ပိုင်ခွင့် မရပါ)။',
    ),
    b(
      'Payroll deducts the unpaid days and they do not use the leave balance. Sample rule, not legal advice: check the law on paid leave before turning it on.',
      'လစာမဲ့ရက်များကို Payroll က နုတ်ပြီး ခွင့်လက်ကျန်မှ မနုတ်ပါ။ နမူနာစည်းမျဉ်းသာဖြစ်ပြီး ဥပဒေအကြံဉာဏ် မဟုတ်ပါ — မဖွင့်မီ ခွင့်ဆိုင်ရာဥပဒေကို စစ်ပါ။',
    ),
  ],
  '/leave/balances': [
    b(
      'Shows each employee’s entitled, used, pending and available days per leave type for the year.',
      'ခွင့်အမျိုးအစားအလိုက် ဝန်ထမ်းတစ်ဦးစီ၏ ရထိုက်သည့်ရက်၊ သုံးပြီးရက်၊ စောင့်ဆိုင်းရက်နှင့် လက်ကျန်ရက်ကို ပြသည်။',
    ),
    b(
      'Balances are calculated, not typed in: available = entitled − approved − submitted days.',
      'လက်ကျန်ကို လက်ဖြင့်မထည့်ရ၊ တွက်ချက်ထားသည် — ရနိုင်ရက် = ရထိုက်ရက် − ခွင့်ပြုပြီး − Submit လုပ်ပြီးရက်။',
    ),
    b(
      'Export the balances to Excel for the selected year: one row per employee and leave type (export only: balances are worked out, not stored).',
      'ရွေးထားသောနှစ်အတွက် လက်ကျန်များကို Excel ထုတ်နိုင်သည် — ဝန်ထမ်းနှင့် ခွင့်အမျိုးအစားတစ်ခုလျှင် တစ်တန်း (ထုတ်ရန်သာ — လက်ကျန်များကို တွက်ထုတ်ထားခြင်းဖြစ်ပြီး သိမ်းမထားပါ)။',
    ),
  ],
  '/leave/applications': [
    b(
      'Create a leave request with dates (or a half day), reason and a document if required, save as Draft, then Submit.',
      'ရက်စွဲ (သို့ တစ်ဝက်ခွင့်)၊ အကြောင်းပြချက်နှင့် လိုအပ်လျှင် စာရွက်ဖြင့် ခွင့်လျှောက်လွှာဖန်တီးပြီး Draft သိမ်း၊ ထို့နောက် Submit လုပ်သည်။',
    ),
    b(
      'Days count working days only. It is refused if it overlaps another request, exceeds the balance or the maximum consecutive days, or starts before the joining date.',
      'အလုပ်ရက်သာ ရေတွက်သည်။ အခြားလျှောက်လွှာနှင့်ထပ်ခြင်း၊ လက်ကျန်/ဆက်တိုက်ရက်ကျော်ခြင်း၊ ဝင်ရက်မတိုင်မီစခြင်းတို့ကို ပယ်သည်။',
    ),
    b('You can cancel a request until it starts.', 'မစမီအထိ လျှောက်လွှာကို Cancel လုပ်နိုင်သည်။'),
    b(
      'Leave dates filter: All dates, Today, This week, This month, Next month, Last month or Custom range on a calendar; an application shows when its dates overlap the range. Approvers open on today’s leave, everyone else on All dates.',
      'Leave dates filter — All dates၊ Today၊ This week၊ This month၊ Next month၊ Last month သို့မဟုတ် ပြက္ခဒိန်ပေါ်ရှိ Custom range။ ခွင့်ရက်များသည် ရွေးထားသောကာလနှင့် ထပ်လျှင် လျှောက်လွှာကို ပြသည်။ ခွင့်ပြုသူများသည် ယနေ့ခွင့်ဖြင့်၊ ကျန်သူများသည် All dates ဖြင့် ဖွင့်သည်။',
    ),
    b(
      'Export the applications to Excel (export only: importing would bypass the submit and approve steps). The filters and the leave date range apply to the file.',
      'ခွင့်လျှောက်လွှာများကို Excel ထုတ်နိုင်သည် (ထုတ်ရန်သာ — Import လုပ်လျှင် တင်သွင်း/ခွင့်ပြုအဆင့်များကို ကျော်သွားမည်)။ Filter နှင့် ခွင့်ရက်အပိုင်းအခြားက ဖိုင်ကို သက်ရောက်သည်။',
    ),
  ],
  '/leave/approvals': [
    b(
      'Queue of submitted requests waiting for a decision: approve, or reject with a reason.',
      'ဆုံးဖြတ်ချက်စောင့်နေသော Submit လုပ်ပြီး လျှောက်လွှာများ — ခွင့်ပြု သို့ အကြောင်းပြချက်ဖြင့် ပယ်ချသည်။',
    ),
    b(
      'You cannot decide your own request. Approval turns past attendance days into On Leave and, for unpaid leave, creates a payroll deduction.',
      'ကိုယ့်လျှောက်လွှာကို ကိုယ်မဆုံးဖြတ်နိုင်။ ခွင့်ပြုလျှင် ယခင်တက်ရောက်မှုရက်များ On Leave ဖြစ်ပြီး လစာမဲ့ခွင့်ဆိုလျှင် Payroll တွင် နုတ်ငွေဖြစ်သည်။',
    ),
  ],
  '/leave/calendar': [
    b(
      'A monthly team calendar showing who is on leave, with holidays marked.',
      'ဘယ်သူ ခွင့်ယူထားသည်ကို အားလပ်ရက်များနှင့်တကွ ပြသော လစဉ်အဖွဲ့ပြက္ခဒိန်။',
    ),
    b(
      'Useful for planning cover before approving requests.',
      'ခွင့်မပြုမီ အစားထိုးစီစဉ်ရန် အသုံးဝင်သည်။',
    ),
  ],

  '/performance/dashboard': [
    b(
      'Choose an evaluation period; the dashboard opens on the default one (the most recent Active period, else the most recent). The tabs are the views your role may open: My performance, My team (reviewers) and HR overview (HR). With one view there are no tabs.',
      'Evaluation Period ကိုရွေးပါ — Dashboard သည် ပုံသေ Period (နောက်ဆုံး Active Period၊ မရှိလျှင် နောက်ဆုံး Period) ဖြင့် ဖွင့်သည်။ Tab များသည် သင့် Role ကြည့်ခွင့်ရှိသော မြင်ကွင်းများ ဖြစ်သည် — My performance၊ My team (Reviewer များ) နှင့် HR overview (HR)။ မြင်ကွင်း တစ်ခုတည်းဆိုလျှင် Tab မပြပါ။',
    ),
    b(
      'My performance: a banner while your results are still to be submitted (Overdue after the due date), your overall score and rating, your KPIs with target, actual, achievement and weight, your manager’s feedback, and your earlier periods as a chart and a list.',
      'My performance — ရလဒ် Submit မလုပ်ရသေးလျှင် သတိပေးစာ (Due date ကျော်လျှင် Overdue)၊ သင့်စုစုပေါင်းရမှတ်နှင့် Rating၊ Target၊ Actual၊ Achievement၊ Weight ပါသော KPI များ၊ Manager ၏ Feedback နှင့် ယခင် Period များကို Chart နှင့် စာရင်းအဖြစ် ပြသည်။',
    ),
    b(
      'My team: team size, reviews waiting for you, approved or finalized scorecards, the team average, the status breakdown and a comparison of your team’s scores. HR overview: employees with KPIs, assignments, completed evaluations, pending submissions and approvals, the average score, the completion rate, department performance, top performers, employees requiring attention (with the threshold used) and the rating distribution.',
      'My team — အဖွဲ့အရွယ်အစား၊ သင့်ကိုစောင့်နေသော Review များ၊ Approved သို့ Finalized Scorecard များ၊ အဖွဲ့ပျမ်းမျှ၊ Status အလိုက်ခွဲခြမ်းမှုနှင့် အဖွဲ့ဝင်ရမှတ် နှိုင်းယှဉ်ချက်။ HR overview — KPI ရှိသော ဝန်ထမ်း၊ Assignment၊ ပြီးဆုံးသော Evaluation၊ Submit/Approve စောင့်ဆိုင်းမှု၊ ပျမ်းမျှရမှတ်၊ Completion rate၊ ဌာနအလိုက်စွမ်းဆောင်ရည်၊ ထိပ်တန်းဝန်ထမ်း၊ အာရုံစိုက်ရန်လိုသော ဝန်ထမ်း (သုံးထားသော Threshold နှင့်) နှင့် Rating ဖြန့်ဝေမှု။',
    ),
    b(
      'Every chart has a Table view with the exact values. All figures come from the server and count only the scorecards you may see; averages count Finalized scorecards only.',
      'Chart တိုင်းတွင် တန်ဖိုးအတိအကျပါသော Table view ရှိသည်။ ကိန်းဂဏန်းအားလုံး Server မှလာပြီး သင်ကြည့်ခွင့်ရှိသော Scorecard များကိုသာ ရေတွက်သည် — ပျမ်းမျှများသည် Finalized Scorecard များကိုသာ ရေတွက်သည်။',
    ),
  ],
  '/performance/reports': [
    b(
      'Choose a report: Summary by period (also Monthly, Quarterly and Annual), Employee performance history, Department performance, Ranking, KPI achievement or Target vs actual. You see your own rows, your team’s, or everyone’s for HR.',
      'Report ကိုရွေးပါ — Summary by period (Monthly၊ Quarterly နှင့် Annual လည်းပါ)၊ Employee performance history၊ Department performance၊ Ranking၊ KPI achievement သို့ Target vs actual။ ကိုယ့်အတန်း၊ အဖွဲ့၏အတန်း သို့ HR ဆိုလျှင် အားလုံးကို မြင်ရသည်။',
    ),
    b(
      'Filter by company, branch, department, position, employee, category, period, status, period type and year where the report uses them; search by employee code or name; page and sort on the server. The ranking keeps its fixed order: equal scores share a rank (1, 1, 3).',
      'Report က သုံးသည့်နေရာတွင် Company၊ Branch၊ ဌာန၊ Position၊ ဝန်ထမ်း၊ Category၊ Period၊ Status၊ Period type နှင့် နှစ်ဖြင့် စစ်ထုတ်ပါ — ဝန်ထမ်း Code သို့ အမည်ဖြင့် ရှာပြီး Server တွင် Page ခွဲ၍ စီပါ။ Ranking သည် ပုံသေအစီအစဉ်ဖြစ်ပြီး ရမှတ်တူလျှင် အဆင့်တူရသည် (1, 1, 3)။',
    ),
    b(
      'Export to Excel (Ranking, Target vs actual, and the scorecard list from the summary, employee and department reports) writes the rows of the current filters; it needs the Excel export permission. Comments and evidence files are never exported.',
      'Export to Excel (Ranking၊ Target vs actual နှင့် Summary၊ Employee၊ Department Report များမှ Scorecard စာရင်း) သည် လက်ရှိ Filter ၏ အတန်းများကို ရေးသည် — Excel export ခွင့်လိုသည်။ Comment နှင့် Evidence ဖိုင်များကို ဘယ်တော့မှ Export မလုပ်ပါ။',
    ),
    b(
      'Print lays out the page shown for paper; choose “Save as PDF” in the browser’s print dialog for a PDF.',
      'Print သည် ပြထားသော စာမျက်နှာကို စက္ကူအတွက် စီစဉ်ပေးသည် — PDF လိုလျှင် Browser ၏ Print dialog တွင် “Save as PDF” ကို ရွေးပါ။',
    ),
  ],
  '/performance/my-kpis': [
    b(
      'Your scorecards, newest period first: status, number of KPIs, the overall score and rating once the server has scored it, and the submission date. A Late chip marks a submission after the period’s due date. Without a linked employee record the page says so.',
      'သင့် Scorecard များ (နောက်ဆုံး Period အရင်) — Status၊ KPI အရေအတွက်၊ Server က တွက်ပြီးနောက် စုစုပေါင်းရမှတ်နှင့် Rating၊ Submit လုပ်သည့်ရက်။ Period ၏ Due date ကျော်ပြီး Submit လုပ်လျှင် Late ဟု ပြသည်။ ဝန်ထမ်းမှတ်တမ်းနှင့် မချိတ်ထားလျှင် ထိုသို့ ပြောပြသည်။',
    ),
    b(
      'Open a scorecard to work on it: each KPI shows its target, weight and scoring. Enter the actual (Yes/No for a yes-or-no KPI, a rating on its scale, otherwise a number) and a comment, then Save draft. The achievement and weighted score shown are the server’s; the line under an input while typing is only a preview.',
      'Scorecard ကိုဖွင့်ပြီး လုပ်ဆောင်ပါ — KPI တစ်ခုစီတွင် Target၊ Weight နှင့် တွက်နည်း ပြသည်။ Actual ကို ထည့်ပါ (Yes/No KPI အတွက် Yes/No၊ Rating KPI အတွက် ၎င်း၏ Scale အတွင်း Rating၊ ကျန်သည် ဂဏန်း) နှင့် Comment ရေးပြီး Save draft လုပ်ပါ။ ပြသော Achievement နှင့် Weighted score သည် Server ၏ ရလဒ်ဖြစ်ပြီး ရိုက်နေစဉ် Input အောက်ရှိ စာကြောင်းသည် Preview သာ ဖြစ်သည်။',
    ),
    b(
      'Evidence: add up to 5 files per KPI (PDF, PNG, JPEG, Word .docx or Excel .xlsx, up to 10 MB each), download or remove them. Files are always downloaded, never opened in the page.',
      'Evidence — KPI တစ်ခုလျှင် ဖိုင် ၅ ခုအထိ (PDF၊ PNG၊ JPEG၊ Word .docx သို့ Excel .xlsx၊ တစ်ခုလျှင် 10 MB အထိ) ထည့်၊ Download သို့ ဖယ်ရှားနိုင်သည်။ ဖိုင်များကို အမြဲ Download လုပ်ပြီး စာမျက်နှာထဲတွင် မဖွင့်ပါ။',
    ),
    b(
      'Submit when every KPI has a result (a missing one is pointed out on its KPI). After submitting the results are read-only. A returned scorecard shows the reviewer’s reason at the top; correct it and submit again. Once finalized or rejected the page shows the reviewer’s and HR’s feedback.',
      'KPI အားလုံးတွင် ရလဒ်ရှိမှ Submit လုပ်ပါ (မထည့်ရသေးသော KPI ကို ၎င်းနေရာတွင် ပြသည်)။ Submit ပြီးနောက် ရလဒ်များ ဖတ်ရန်သာ ဖြစ်သည်။ ပြန်ပို့ခံရသော Scorecard တွင် Reviewer ၏ အကြောင်းပြချက်ကို အပေါ်ဆုံးတွင် ပြသည် — ပြင်ပြီး ထပ် Submit လုပ်ပါ။ Finalized သို့ Rejected ဖြစ်ပြီးနောက် Reviewer နှင့် HR ၏ Feedback ကို ပြသည်။',
    ),
  ],
  '/performance/reviews': [
    b(
      'Two tabs. Waiting for me: scorecards waiting for you, oldest submission first (how long each has waited, in orange after a week); as a manager the ones that name you reviewer, as HR every manager-stage scorecard and the Approved ones waiting for the final review (not those you approved). Reviewed: the ones you approved, returned, rejected or finalized, latest first. Never your own. Filter by period and department (and status while waiting), and search by employee.',
      'Tab ၂ ခု။ Waiting for me — သင့်ကို စောင့်နေသော Scorecard များ (အစောဆုံး Submit အရင်၊ စောင့်ရသည့်ရက်ကို ပြပြီး ၇ ရက်ကျော်လျှင် လိမ္မော်ရောင်)၊ Manager အဖြစ် သင့်ကို Reviewer အဖြစ် သတ်မှတ်ထားသည်များ၊ HR အဖြစ် Manager အဆင့်ရှိ Scorecard အားလုံးနှင့် Final review စောင့်နေသော Approved များ (ကိုယ်တိုင် Approve လုပ်ထားသည်များ မပါ)။ Reviewed — သင် Approve၊ Return၊ Reject သို့ Finalize လုပ်ခဲ့သည်များ (နောက်ဆုံးအရင်)။ ကိုယ့် Scorecard ကို ဘယ်တော့မှ မပြ။ Period၊ ဌာန (စောင့်နေစဉ် Status ပါ) ဖြင့် စစ်ထုတ်ပြီး ဝန်ထမ်းဖြင့် ရှာနိုင်သည်။',
    ),
    b(
      'Open one to review it: each KPI shows its rule, target and weight, the employee’s result, comment and evidence (read-only), and the achievement and points. Start review, rate each KPI and the whole scorecard with the 1 to 5 buttons (hover for Well below … Far above expectations) with feedback, and Save review notes (no status change). Ratings are feedback: they don’t change the calculated score.',
      'ဖွင့်ပြီး Review လုပ်ပါ — KPI တစ်ခုချင်းစီတွင် Rule၊ Target၊ Weight၊ ဝန်ထမ်း၏ ရလဒ်၊ Comment နှင့် Evidence (ဖတ်ရန်သာ)၊ Achievement နှင့် Points ကို ပြသည်။ Start review လုပ်၊ KPI တစ်ခုချင်းနှင့် Scorecard တစ်ခုလုံးကို 1–5 ခလုတ်ဖြင့် Rating နှင့် Feedback ပေးပြီး Save review notes လုပ်ပါ (Status မပြောင်း)။ Rating များသည် Feedback သာဖြစ်ပြီး တွက်ထားသော Score ကို မပြောင်းပါ။',
    ),
    b(
      'Approve (the confirmation says whether it finalizes at once or goes to HR), Return for revision (quick reasons can be added with a click) or Reject; each confirmation says what the decision does, and return and reject need a reason. In the HR final review HR can Finalize, Return or Reject, but not the person who approved it. Nobody reviews their own scorecard.',
      'Approve (အတည်ပြုချက်တွင် ချက်ချင်း Finalize ဖြစ်မလား HR ထံ သွားမလား ပြောပြသည်)၊ Return for revision သို့ Reject — Return နှင့် Reject တွင် အကြောင်းပြချက် လိုသည်။ HR Final review တွင် HR က Finalize၊ Return သို့ Reject လုပ်နိုင်သော်လည်း Approve လုပ်ခဲ့သူ မလုပ်ရ။ ကိုယ့် Scorecard ကို ကိုယ်တိုင် Review မလုပ်ရ။',
    ),
    b(
      'If someone else changed the scorecard meanwhile, you see the server’s message and a Reload button. The buttons are a convenience: the server decides who may act.',
      'အခြားသူက ကြားထဲတွင် ပြောင်းထားလျှင် Server ၏ စာနှင့် Reload ခလုတ်ကို ပြသည်။ ခလုတ်များသည် အဆင်ပြေစေရန်သာ ဖြစ်ပြီး မည်သူ လုပ်ဆောင်ခွင့်ရှိသည်ကို Server က ဆုံးဖြတ်သည်။',
    ),
  ],
  '/performance/assignments': [
    b(
      'One period at a time (the Active one first; switch at the top). Cards count the scorecards per status and say whose turn it is; a card filters the table. Each row shows the KPIs and their total weight (orange below 100%), the reviewer, the score in its rating band’s colour (faded until finalized) and the next step. Filter by department and search by employee code or name.',
      'Period တစ်ခုချင်း ပြသည် (Active Period ကို ဦးစွာ ပြပြီး အပေါ်တွင် ပြောင်းနိုင်သည်)။ Status ကတ်များသည် Status တစ်ခုစီရှိ Scorecard အရေအတွက်နှင့် မည်သူ့အလှည့်ဖြစ်ကြောင်း ပြပြီး ကတ်ကိုနှိပ်လျှင် ဇယားကို စစ်ထုတ်သည်။ အတန်းတစ်ခုစီတွင် KPI နှင့် Weight စုစုပေါင်း (၁၀၀% မပြည့်လျှင် လိမ္မော်ရောင်)၊ Reviewer၊ Rating band အရောင်ဖြင့် ရမှတ် (Finalize မဖြစ်သေးလျှင် မှိန်ပြ) နှင့် နောက်တစ်ဆင့်ကို ပြသည်။ ဌာနဖြင့် စစ်ထုတ်ပြီး ဝန်ထမ်း Code သို့ အမည်ဖြင့် ရှာနိုင်သည်။',
    ),
    b(
      'Assign KPIs: choose a Draft or Active period, then one employee or everyone in a department. In a department, people who already have a scorecard for the period are struck through and skipped; the others each get their own scorecard. Add KPIs from the active templates (department-specific ones only for that department) and set each weight; the total cannot exceed 100%. At exactly 100% the plans can be finalized straight away.',
      'Assign KPIs — Draft သို့ Active Period ကိုရွေးပြီး ဝန်ထမ်းတစ်ယောက် သို့ ဌာနတစ်ခုလုံးကို ရွေးပါ။ ဌာနရွေးလျှင် ဤ Period အတွက် Scorecard ရှိပြီးသူများကို ပယ်ဖျက်မျဉ်းဖြင့် ပြပြီး ကျော်သွားမည်၊ ကျန်သူများ တစ်ယောက်ချင်း Scorecard ရမည်။ Active Template များမှ KPI ထည့်ပြီး Weight တစ်ခုချင်း သတ်မှတ်ပါ (ဌာနအလိုက် Template များသည် ထိုဌာနအတွက်သာ)။ စုစုပေါင်း ၁၀၀% မကျော်ရ။ ၁၀၀% အတိအကျဖြစ်လျှင် Plan များကို ချက်ချင်း Finalize လုပ်နိုင်သည်။',
    ),
    b(
      'Open a row to see the plan: the workflow steps, a banner that explains the status, the KPIs (how each is scored, and once results are in the achievement and points), the overall score on the rating scale and the history. In Planning change weights in the table, add KPIs from the chips, edit a target or dates with the pencil, remove a KPI, delete the scorecard or Finalize plan (only at exactly 100%; the confirmation names the reviewer, the current manager). Past Planning the plan is read-only. If someone else changed it meanwhile, you see the server’s message and a Reload button.',
      'အတန်းတစ်ခုကိုဖွင့်ပြီး Plan ကိုကြည့်ပါ — Workflow အဆင့်များ၊ Status ကို ရှင်းပြသော Banner၊ KPI များ (အမှတ်ပေးပုံ၊ ရလဒ်ရောက်လျှင် Achievement နှင့် Points)၊ Rating scale ပေါ်ရှိ စုစုပေါင်းရမှတ်နှင့် History ကို ပြသည်။ Planning တွင် ဇယားထဲ Weight ပြင်၊ Chip ဖြင့် KPI ထည့်၊ ခဲတံဖြင့် Target သို့ ရက်စွဲ ပြင်၊ KPI ဖယ်ရှား၊ Scorecard ဖျက် သို့ Finalize plan (၁၀၀% အတိအကျတွင်သာ၊ အတည်ပြုချက်တွင် Reviewer ဖြစ်မည့် လက်ရှိ Manager အမည်ပါသည်) လုပ်နိုင်သည်။ Planning ကျော်လျှင် Plan သည် ဖတ်ရန်သာ။ အခြားသူက ကြားထဲတွင် ပြောင်းထားလျှင် Server ၏ စာနှင့် Reload ခလုတ်ကို ပြသည်။',
    ),
  ],
  '/performance/templates': [
    b(
      'Each row shows the KPI and its code, its category and who it is for, how it is scored (e.g. "Higher is better · Capped at 105%") and the target with its unit. Filter by scoring method with the chips, by category, or search the code or name. Click a row for the rule in one sentence and a table of results turned into points; the pencil opens the form.',
      'အတန်းတိုင်းတွင် KPI နှင့် Code၊ Category နှင့် မည်သူ့အတွက်လဲ၊ အမှတ်ပေးပုံ (ဥပမာ "Higher is better · Capped at 105%") နှင့် ယူနစ်ပါ Target ကို ပြသည်။ Chip များဖြင့် Scoring method အလိုက်၊ Category အလိုက် စစ်ထုတ်နိုင်ပြီး Code သို့ အမည်ဖြင့် ရှာနိုင်သည်။ အတန်းကိုနှိပ်လျှင် စည်းမျဉ်းကို စာကြောင်းတစ်ကြောင်းဖြင့်နှင့် ရလဒ်မှ အမှတ်သို့ ပြောင်းပုံဇယားကို ပြပြီး ခဲတံက Form ကို ဖွင့်သည်။',
    ),
    b(
      'The form has three steps. Pick the scoring method first: it decides the rest. Rating and yes / no fix the result type and do not use a direction; a range fixes the direction and asks for its from and to; percent of target has no cap, so choosing lower is better switches it to percent, capped (a result of 0 scores the cap). Try a result on the right to see its achievement and points with the working.',
      'Form တွင် အဆင့် ၃ ဆင့်ရှိသည်။ Scoring method ကို အရင်ရွေးပါ — ကျန်သည်များကို ၎င်းက ဆုံးဖြတ်သည်။ Rating နှင့် Yes / no တွင် ရလဒ်အမျိုးအစား သတ်မှတ်ပြီးဖြစ်ကာ Direction မသုံးပါ။ Range တွင် Direction သတ်မှတ်ပြီး From နှင့် To တောင်းသည်။ Percent of target တွင် Cap မရှိသဖြင့် Lower is better ရွေးလျှင် Percent, capped သို့ ပြောင်းပေးသည် (ရလဒ် 0 သည် Cap ရမှတ်ရသည်)။ ညာဘက် Try a result တွင် Achievement နှင့် Points ကို တွက်နည်းနှင့်တကွ ကြည့်နိုင်သည်။',
    ),
    b(
      'Errors show after Save, beside each field and in a "Fix before saving" list; the server has the final say. The code cannot change once saved. A template with assigned KPIs cannot be deleted: deactivate it instead. Editing a template never changes KPIs already assigned.',
      'Save နှိပ်ပြီးမှ အမှားများကို Field တစ်ခုစီဘေးနှင့် "Fix before saving" စာရင်းတွင် ပြပြီး နောက်ဆုံးဆုံးဖြတ်သူမှာ Server ဖြစ်သည်။ သိမ်းပြီးနောက် Code ပြောင်း၍မရ။ Assign ပြီးသော KPI ရှိသည့် Template ကို ဖျက်၍မရ — Deactivate လုပ်ပါ။ Template ကိုပြင်လည်း Assign ပြီးသော KPI များ မပြောင်းပါ။',
    ),
  ],
  '/performance/categories': [
    b(
      'Each row shows how many KPI templates belong to the category. Click a row for its description and KPIs; the pencil opens the form.',
      'Row တစ်ခုစီတွင် Category ထဲရှိ KPI Template အရေအတွက်ကို ပြသည်။ Row ကိုနှိပ်လျှင် ဖော်ပြချက်နှင့် KPI များကို ပြပြီး ✏️ ခလုတ်က Form ကို ဖွင့်သည်။',
    ),
    b(
      'The code is made from the name until you type one, and cannot be changed after creation. The code and the name must be unique; errors show after Save.',
      'Code ကို အမည်မှ အလိုအလျောက် ထုတ်ပေးပြီး (ကိုယ်တိုင်ရိုက်နိုင်) ဖန်တီးပြီးနောက် ပြင်၍မရ။ Code နှင့် အမည် မထပ်ရ — Error ကို Save နှိပ်ပြီးမှ ပြသည်။',
    ),
    b(
      'Use the Active switch to deactivate a category; its KPIs keep working but new ones cannot be added. A category that templates use cannot be deleted.',
      'Active switch ဖြင့် Deactivate လုပ်ပါ — ရှိပြီးသား KPI များ ဆက်အလုပ်လုပ်သော်လည်း အသစ်ထည့်၍မရ။ Template များ သုံးနေသော Category ကို ဖျက်၍မရ။',
    ),
  ],
  '/performance/periods': [
    b(
      'Running now shows the Active period: the day it is on, the days left and how many scorecards are assigned, submitted, manager approved and finalized. The timeline shows each period type on its own row, with today as a red line and Draft periods dashed.',
      'Running now တွင် Active Period ကို ပြသည် — ယနေ့ ဘယ်နှရက်မြောက်၊ ကျန်ရက်နှင့် Assigned၊ Submitted၊ Manager approved၊ Finalized Scorecard အရေအတွက်။ Timeline တွင် Period အမျိုးအစားတစ်ခုစီကို တန်းခွဲပြပြီး ယနေ့ကို အနီမျဉ်း၊ Draft ကို မျဉ်းပြတ်ဖြင့် ပြသည်။',
    ),
    b(
      'Click a row (or a timeline bar) for its details. A period moves Draft → Active → Completed → Closed: the details offer the next step, each confirmed; closing makes it final. Draft: every field can change and it can be deleted from its form. Active: only the name and due date. Completed and Closed: read-only.',
      'Row (သို့ Timeline bar) ကိုနှိပ်လျှင် အသေးစိတ်ကို ပြသည်။ Period သည် Draft → Active → Completed → Closed ပြောင်းပြီး အသေးစိတ်တွင် နောက်အဆင့်ခလုတ်ကို ပြကာ တစ်ဆင့်ချင်း အတည်ပြုရသည်။ Close လုပ်လျှင် အပြီးသတ်ဖြစ်သည်။ Draft — အကွက်အားလုံးပြင်နိုင်ပြီး Form မှ ဖျက်နိုင်သည်။ Active — အမည်နှင့် Due date သာ။ Completed နှင့် Closed — ဖတ်ရန်သာ။',
    ),
    b(
      'In the form, Quick fill sets the name, dates and a due date 14 days after the end; periods that already exist are off. The Check panel shows, as you type, an overlap with a period of the same type, a name already used and a due date before the start. Different types (a Monthly period inside a Quarterly one) are allowed.',
      'Form တွင် Quick fill က အမည်၊ ရက်စွဲနှင့် ပြီးဆုံးရက်နောက် ၁၄ ရက်ကို Due date အဖြစ် ဖြည့်ပေးပြီး ရှိပြီးသား Period များကို ပိတ်ထားသည်။ Check panel က အမျိုးအစားတူ Period နှင့် ရက်ထပ်ခြင်း၊ အမည်ထပ်ခြင်းနှင့် Due date စတင်ရက်ထက်စောခြင်းကို ရိုက်နေစဉ် ပြသည်။ အမျိုးအစားမတူလျှင် (Quarterly အတွင်း Monthly) ရသည်။',
    ),
  ],
  '/performance/rating-bands': [
    b(
      'Bands turn an overall score into a label: a score gets the band with the highest minimum score it reaches. Labels and minimum scores must be unique.',
      'Band များသည် စုစုပေါင်းရမှတ်ကို Label အဖြစ် ပြောင်းပေးသည် — ရမှတ်သည် ၎င်းရောက်သော အနည်းဆုံးရမှတ် အမြင့်ဆုံး Band ကို ရသည်။ Label နှင့် အနည်းဆုံးရမှတ် မထပ်ရ။',
    ),
    b(
      'The scale shows the active bands as one bar from 0 up; a score above 100 is possible. Type a score under Try a score (or pick an example) to see the label it earns and why. How people landed counts the last scored period’s scorecards per band, using the bands as they are now.',
      'Scale တွင် Active Band များကို 0 မှစသော Bar တစ်ခုအဖြစ် ပြသည် — 100 ကျော်ရမှတ်လည်း ရနိုင်သည်။ Try a score တွင် ရမှတ်ရိုက်ထည့်လျှင် (သို့ ဥပမာကိုနှိပ်လျှင်) ရမည့် Label နှင့် အကြောင်းရင်းကို ပြသည်။ How people landed က နောက်ဆုံးရမှတ်ရှိသော Period ၏ Scorecard များကို ယခု Band များအတိုင်း Band အလိုက် ရေတွက်ပြသည်။',
    ),
    b(
      'The list is sorted by minimum score, highest first, with each band’s range and its count last period. Click a row for its details. In the form, the scale after saving shows the new ranges, scores left without a label and how many of last period’s scorecards would earn another label; labels already given don’t change. A band’s colour follows its place on the scale. Deactivate a band to stop using it: its scores get the band below.',
      'စာရင်းကို အနည်းဆုံးရမှတ် မြင့်ရာမှ နိမ့်ရာသို့ စီထားပြီး Band တစ်ခုစီ၏ ရမှတ်အပိုင်းအခြားနှင့် ယခင် Period အရေအတွက်ကို ပြသည်။ Row ကိုနှိပ်လျှင် အသေးစိတ်ကို ပြသည်။ Form တွင် Save ပြီးနောက် Scale က အပိုင်းအခြားအသစ်၊ Label မရတော့သော ရမှတ်နှင့် ယခင် Period ၏ Scorecard ဘယ်နှခု Label ပြောင်းမည်ကို ပြသည် — ပေးပြီးသား Label များ မပြောင်းပါ။ Band ၏ အရောင်သည် Scale ပေါ်ရှိ နေရာအလိုက် ဖြစ်သည်။ မသုံးလိုတော့သော Band ကို Deactivate လုပ်ပါ — ၎င်း၏ ရမှတ်များသည် အောက် Band ကို ရမည်။',
    ),
  ],

  '/grievances/overview': [
    b(
      'Counts of your own grievances: updates you have not read, questions from HR waiting for your answer, open, drafts, resolved, closed or rejected.',
      'ကိုယ့် Grievance များ၏ အရေအတွက် — မဖတ်ရသေးသော Update၊ သင့်အဖြေစောင့်နေသော HR မေးခွန်း၊ ဖွင့်လျက်ရှိသည်၊ Draft၊ Resolved၊ Closed သို့ Rejected။',
    ),
    b(
      'The recently updated cases (a dot marks a new update) and the New grievance button.',
      'မကြာမီ Update ဖြစ်သော Case များ (Update အသစ်ကို အစက်ဖြင့်ပြ) နှင့် New grievance ခလုတ်။',
    ),
  ],
  '/grievances/my': [
    b(
      'Search by subject or case number, filter by status. Drafts have no case number yet.',
      'Subject သို့ Case နံပါတ်ဖြင့် ရှာ၊ Status ဖြင့် Filter လုပ်ပါ။ Draft များတွင် Case နံပါတ် မရှိသေး။',
    ),
    b(
      'A new grievance: category (some do not accept anonymous reports), subject, description, incident date (not after today), location, people and department involved, files (PDF, PNG, JPEG, Word, Excel; up to 10 MB each, 10 per grievance), the anonymous switch with what HR will and will not see, and the declaration.',
      'Grievance အသစ် — Category (အချို့က အမည်မဖော်သော တင်ပြချက် လက်မခံ)၊ Subject၊ ဖော်ပြချက်၊ ဖြစ်ရပ်ရက် (ယနေ့ထက် မကျော်)၊ နေရာ၊ ပါဝင်သူနှင့် ဌာန၊ ဖိုင်များ (PDF၊ PNG၊ JPEG၊ Word၊ Excel — တစ်ခုလျှင် 10 MB၊ Grievance တစ်ခုလျှင် ၁၀ ခု)၊ HR မြင်ရ/မမြင်ရသည်ကို ပြသော အမည်မဖော်ခလုတ်နှင့် Declaration။',
    ),
    b(
      'Save draft keeps it to yourself; Submit (after a confirmation) sends it to HR and gives it a case number. Opening a grievance shows its timeline, HR’s messages and shared files; when HR asks a question the reply box becomes “Respond to HR’s request”.',
      'Save draft က ကိုယ့်ထံတွင်သာ သိမ်းထားသည် — Submit (အတည်ပြုပြီးနောက်) က HR ထံ ပို့ပြီး Case နံပါတ် ပေးသည်။ Grievance ကိုဖွင့်လျှင် Timeline၊ HR ၏ Message များနှင့် မျှဝေထားသော ဖိုင်များ ပြသည် — HR က မေးလျှင် ပြန်ဖြေရန်အကွက်သည် “Respond to HR’s request” ဖြစ်လာသည်။',
    ),
  ],
  '/grievances/dashboard': [
    b(
      'Cards: total, new, under review, under investigation, awaiting the employee, pending resolution, resolved, closed, overdue, escalated, resolution rate and average resolution days.',
      'Card များ — စုစုပေါင်း၊ အသစ်၊ Review လုပ်ဆဲ၊ Investigate လုပ်ဆဲ၊ ဝန်ထမ်းကိုစောင့်ဆဲ၊ Resolution စောင့်ဆဲ၊ Resolved၊ Closed၊ Overdue၊ Escalated၊ Resolution rate နှင့် ပျမ်းမျှ Resolve ရက်။',
    ),
    b(
      'Charts with a table view: monthly trend (submitted and resolved), by category, by department (“Not disclosed” for anonymous cases, groups under 3 merged into “Other / suppressed”), by priority and by status; recent activity by case number only.',
      'Table view ပါ Chart များ — လစဉ် Trend (Submit နှင့် Resolve)၊ Category အလိုက်၊ ဌာနအလိုက် (အမည်မဖော်လျှင် “Not disclosed”၊ ၃ ခုအောက်အုပ်စုများကို “Other / suppressed” အဖြစ်ပေါင်း)၊ Priority နှင့် Status အလိုက် — မကြာမီလုပ်ဆောင်ချက်များကို Case နံပါတ်ဖြင့်သာ။',
    ),
  ],
  '/grievances/cases': [
    b(
      'Every submitted case with search, sorting and filters (status, priority, category, department, anonymous, escalated, overdue, archived, investigator, submission dates). Archived cases appear only with the Archived filter.',
      'Search၊ Sort နှင့် Filter (Status၊ Priority၊ Category၊ ဌာန၊ အမည်မဖော်၊ Escalated၊ Overdue၊ Archived၊ Investigator၊ Submit ရက်) ပါသော Submit လုပ်ပြီး Case အားလုံး။ Archive လုပ်ထားသည်များကို Archived filter ဖြင့်သာ ပြသည်။',
    ),
    b(
      'A case: the commands its status allows (acknowledge with priority and target date, review, assign, request information, propose, reject, close, reopen, escalate, archive), triage, investigators, messages, notes, files with who may see them, corrective actions, the proposal and escalations, and the history. Administrators also see the access log.',
      'Case တစ်ခု — ၎င်း၏ Status ခွင့်ပြုသော Command များ (Priority နှင့် Target date ဖြင့် Acknowledge၊ Review၊ Assign၊ အချက်အလက်တောင်း၊ Propose၊ Reject၊ Close၊ Reopen၊ Escalate၊ Archive)၊ Triage၊ Investigator၊ Message၊ Note၊ မြင်ခွင့်ရှိသူပါ ဖိုင်များ၊ Corrective action၊ Proposal နှင့် Escalation နှင့် History။ Administrator များက Access log ကိုလည်း မြင်ရသည်။',
    ),
    b(
      'Record grievance (Create permission): HR files a grievance an employee raised in person, by phone, email or letter. It is submitted at once in that employee’s name, never anonymously, and appears under their My Grievances.',
      'Record grievance (Create ခွင့်ပြုချက်) — ဝန်ထမ်းက လူကိုယ်တိုင်၊ ဖုန်း၊ Email သို့ စာဖြင့် တင်ပြသော Grievance ကို HR က မှတ်တမ်းတင်သည်။ ထိုဝန်ထမ်း၏ အမည်ဖြင့် ချက်ချင်း Submit ဖြစ်ပြီး (အမည်မဖော်ဘဲ ဘယ်တော့မှ မဟုတ်) ၎င်း၏ My Grievances တွင် ပေါ်သည်။',
    ),
  ],
  '/grievances/investigations': [
    b(
      'The cases you are assigned to. Add notes, interviews, follow-ups, findings and recommendations (they cannot be edited later), upload files for the case team or to share with the employee, start the investigation, ask the employee for information and escalate.',
      'သင့်ကို Assign လုပ်ထားသော Case များ။ Note၊ Interview၊ Follow-up၊ Finding နှင့် Recommendation ထည့်ပါ (နောက်မှ ပြင်၍မရ)၊ Case team အတွက် သို့ ဝန်ထမ်းနှင့် မျှဝေရန် ဖိုင်တင်၊ Investigation စတင်၊ ဝန်ထမ်းထံ အချက်အလက်တောင်းပြီး Escalate လုပ်ပါ။',
    ),
    b(
      'Only the Lead investigator proposes a resolution. Corrective actions and restricted files stay with HR management.',
      'Lead investigator ကသာ Resolution အဆိုပြုသည်။ Corrective action နှင့် Restricted ဖိုင်များကို HR Management ကသာ ကိုင်တွယ်သည်။',
    ),
  ],
  '/grievances/reviews': [
    b(
      'Escalated open cases and proposed resolutions, oldest first. A review shows the findings, recommendations and the proposal.',
      'Escalated ဖြစ်ပြီး ဖွင့်လျက်ရှိသော Case များနှင့် အဆိုပြုထားသော Resolution များ — အဟောင်းဆုံးမှ စ။ Review တွင် Finding၊ Recommendation နှင့် Proposal ကို ပြသည်။',
    ),
    b(
      'Approve (and choose whether the employee sees the resolution summary) or send the proposal back with a reason. You cannot decide a proposal you made.',
      'Approve လုပ်ပါ (ဝန်ထမ်းက Resolution summary မြင်မမြင် ရွေးပါ) သို့ အကြောင်းပြချက်ဖြင့် Proposal ကို ပြန်ပို့ပါ။ ကိုယ်တိုင် အဆိုပြုခဲ့သော Proposal ကို မဆုံးဖြတ်နိုင်။',
    ),
  ],
  '/grievances/review-summary': [
    b(
      'The review queue in figures: proposals to decide, escalations, overdue, the oldest proposal and your own decisions; charts by priority and category.',
      'Review queue ကို ကိန်းဂဏန်းဖြင့် — ဆုံးဖြတ်ရမည့် Proposal၊ Escalation၊ Overdue၊ အဟောင်းဆုံး Proposal နှင့် ကိုယ့်ဆုံးဖြတ်ချက်များ — Priority နှင့် Category အလိုက် Chart များ။',
    ),
    b(
      'The grievance summary by submission dates, category and priority. There is no department filter, so no one can be singled out.',
      'Submit ရက်၊ Category နှင့် Priority အလိုက် Grievance summary။ မည်သူ့ကိုမျှ ခွဲထုတ်မပြနိုင်ရန် ဌာန Filter မပါ။',
    ),
  ],
  '/grievances/reports': [
    b(
      'Filters: submission dates, department, category, status, priority, investigator, days to resolve (from, to) and overdue; the summary follows the dates, category and priority.',
      'Filter များ — Submit ရက်၊ ဌာန၊ Category၊ Status၊ Priority၊ Investigator၊ Resolve ရက် (မှ၊ ထိ) နှင့် Overdue — Summary သည် ရက်၊ Category နှင့် Priority ကို လိုက်သည်။',
    ),
    b(
      'Excel export (when your role allows it) and Print (Save as PDF in the browser). Case numbers only: never the subject, description, notes or submitter; anonymous cases show the department as “Not disclosed”. Every export is logged.',
      'Excel export (Role ခွင့်ပြုလျှင်) နှင့် Print (Browser တွင် Save as PDF)။ Case နံပါတ်သာ — Subject၊ ဖော်ပြချက်၊ Note သို့ Submit လုပ်သူ ဘယ်တော့မှ မပါ — အမည်မဖော်သော Case များ၏ ဌာနကို “Not disclosed” ဟု ပြသည်။ Export တိုင်းကို မှတ်တမ်းတင်သည်။',
    ),
  ],
  '/grievances/categories': [
    b(
      'Add, edit, activate and deactivate categories: code, name, description, whether anonymous reports are allowed, the default target days and the order.',
      'Category များကို ထည့်/ပြင်/Activate/Deactivate — Code၊ အမည်၊ ဖော်ပြချက်၊ အမည်မဖော်ခွင့်ရှိမရှိ၊ ပုံသေ Target ရက်နှင့် အစီအစဉ်။',
    ),
    b(
      'A category that a case uses cannot be deleted; deactivate it instead.',
      'Case တစ်ခု သုံးနေသော Category ကို ဖျက်၍မရ — Deactivate လုပ်ပါ။',
    ),
  ],

  '/payroll/salary-components': [
    b(
      'Define earnings (housing, transport…) and deductions (tax, social…). Each has a unique code and a method: fixed amount, % of basic or % of gross.',
      'ဝင်ငွေ (အိမ်ငှား၊ ယာဉ်…) နှင့် နုတ်ငွေ (အခွန်၊ လူမှု…) သတ်မှတ်သည်။ ကုဒ်မထပ်ရ၊ နည်းလမ်း — ပုံသေ၊ Basic ၏ %၊ Gross ၏ %။',
    ),
    b(
      'Value must be above 0 and a percentage cannot exceed 100. A component used by a structure cannot be deleted.',
      'တန်ဖိုး ၀ ထက်ကြီးရမည်၊ % သည် ၁၀၀ မကျော်ရ။ Structure တွင်သုံးထားသော Component ကို ဖျက်၍မရ။',
    ),
    b(
      '“Try it on a salary” works every component out on a sample basic salary and shows the gross, deductions and net. % of gross is for deductions; gross is basic plus active earnings. Inactive components are shown faded and skipped in payroll.',
      '“Try it on a salary” တွင် နမူနာ Basic လစာတစ်ခုအပေါ် Component တစ်ခုချင်း ငွေပမာဏနှင့် Gross / Deductions / Net ကို ပြသည်။ Gross ၏ % သည် နုတ်ငွေအတွက်သာ (Gross = Basic + Active ဝင်ငွေများ)။ Inactive Component ကို မှိန်ပြပြီး Payroll တွင် ထည့်မတွက်။',
    ),
    b(
      'The Used in column counts the salary structures a component is in (“Not used” for none). A component in no structure shows “Pay items only”: it is paid only through pay items and is not counted in Try it. Click a row for its details; an inactive component still in a structure is flagged “Payroll runs skip it until it is turned on again.”',
      'Used in ကော်လံက Component ပါဝင်သော Salary Structure အရေအတွက်ကို ပြသည် (မပါလျှင် “Not used”)။ Structure တစ်ခုမှ မပါသော Component သည် “Pay items only” ဟုပြပြီး Pay Item အဖြစ်သာ ပေးသည်၊ Try it တွင် မတွက်ပါ။ အတန်းကိုနှိပ်လျှင် အသေးစိတ်ပြသည်၊ Structure ထဲတွင် ကျန်နေသေးသော Inactive Component ကို “Payroll runs skip it until it is turned on again.” ဟု သတိပေးသည်။',
    ),
  ],
  '/payroll/salary-structures': [
    b(
      'Group components into a reusable package (for example “Officer package”).',
      'Component များကို ပြန်သုံးနိုင်သော အစုအဝေး (ဥပမာ “Officer package”) အဖြစ် စုစည်းသည်။',
    ),
    b(
      'A structure needs at least one component and at least one earning.',
      'Structure တစ်ခုတွင် Component အနည်းဆုံးတစ်ခုနှင့် ဝင်ငွေ (Earning) အနည်းဆုံးတစ်ခု ပါရမည်။',
    ),
    b(
      'Inactive components are greyed out unless already chosen, and a component used by pay items is marked “used in N pay items”. Adding one asks “Add pay item components?”: in a structure its own value is paid every month to everyone on it, on top of the pay items.',
      'မရွေးရသေးသော Inactive Component များကို မှိန်ပြပြီး Pay Item တွင် သုံးထားသော Component ကို “used in N pay items” ဟု မှတ်ပြသည်။ ၎င်းကို ထည့်လျှင် “Add pay item components?” ဟု မေးသည် — Structure ထဲတွင် Component ၏ ကိုယ်ပိုင်တန်ဖိုးကို Pay Item အပြင် ထို Structure သုံးသူအားလုံးကို လစဉ် ပေးမည်ဖြစ်သောကြောင့်။',
    ),
  ],
  '/payroll/employee-salaries': [
    b(
      'Give each employee a basic salary and a structure from an effective date. A raise is a new row; old rows stay as history.',
      'ဝန်ထမ်းတစ်ဦးစီအား Effective Date မှစ၍ Basic လစာနှင့် Structure ပေးသည်။ လစာတိုးလျှင် အတန်းအသစ်ထည့်ပြီး အဟောင်းများ မှတ်တမ်းအဖြစ်ကျန်သည်။',
    ),
    b(
      'Current shows one row per employee; Scheduled shows rows that start later; All history shows every row. Open a row for its band, pay and history. Edit this row fixes a mistake; Revise salary adds a new dated row. The reason (Starting salary, Annual revision, Promotion, Correction) is kept at the start of the remarks.',
      'Current တွင် ဝန်ထမ်းတစ်ဦး တစ်ကြောင်းသာ ပြသည်၊ Scheduled တွင် နောက်မှ စမည့် အတန်းများ၊ All history တွင် အတန်းအားလုံး ပြသည်။ အတန်းကိုဖွင့်လျှင် Band၊ လစာနှင့် မှတ်တမ်းကို မြင်ရသည်။ Edit this row သည် အမှားပြင်ရန်၊ Revise salary သည် ရက်အသစ်ဖြင့် အတန်းအသစ်ထည့်ရန် ဖြစ်သည်။ အကြောင်းရင်း (Starting salary၊ Annual revision၊ Promotion၊ Correction) ကို Remarks ၏ အစတွင် သိမ်းသည်။',
    ),
    b(
      'Basic must be inside the job grade’s band and the date cannot be before joining. Employees with no salary are skipped in payroll with a warning.',
      'Basic သည် Job Grade Band အတွင်းဖြစ်ရမည်၊ ဝင်ရက်မတိုင်မီ မရ။ လစာမသတ်မှတ်သူကို Payroll တွင် သတိပေးချက်နှင့်ကျော်သည်။',
    ),
    b(
      'Export the salary assignments to Excel, or import a file with Employee Code, Effective From, Salary Structure Code and Basic Salary (Data Exchange → Import). Basic salary is hidden in the import preview. Sample figures only.',
      'လစာသတ်မှတ်ချက်များကို Excel ထုတ်နိုင်သည်၊ သို့မဟုတ် Employee Code၊ Effective From၊ Salary Structure Code နှင့် Basic Salary ပါသော ဖိုင်ကို Import လုပ်နိုင်သည် (Data Exchange → Import)။ Import Preview တွင် Basic Salary ကို ဖျောက်ထားသည်။ နမူနာ ကိန်းဂဏန်းများသာ။',
    ),
  ],
  '/payroll/overtime-policies': [
    b(
      'Set how overtime is paid, without changing the program: times the hourly rate, a fixed amount per hour (for example 1,700) or per day, by kind of day (normal, rest day, public or company holiday) and by length.',
      'OT ပေးပုံကို Program မပြင်ဘဲ သတ်မှတ်သည် — နာရီစားနှုန်း၏ အဆ၊ တစ်နာရီ (ဥပမာ ၁,၇၀၀) သို့မဟုတ် တစ်ရက် ပုံသေငွေ၊ ရက်အမျိုးအစား (ပုံမှန်၊ နားရက်၊ အများပြည်သူ/ကုမ္ပဏီ အားလပ်ရက်) နှင့် ကြာချိန်အလိုက်။',
    ),
    b(
      'A policy is for a company, a job grade, an employment type or everyone, from a date. The most specific one in force on the overtime date wins (company, then grade, then type). The policy for everyone is always in force.',
      'Policy တစ်ခုသည် ကုမ္ပဏီ၊ Job Grade၊ Employment Type သို့မဟုတ် အားလုံးအတွက် ရက်စွဲတစ်ခုမှစ၍ ဖြစ်သည်။ OT ရက်တွင် အသက်ဝင်သော အတိကျဆုံး Policy ကို သုံးသည် (ကုမ္ပဏီ၊ Grade၊ Type အစဉ်)။ အားလုံးအတွက် Policy သည် အမြဲအသက်ဝင်သည်။',
    ),
    b(
      'Also here: the hourly rate, rounding, caps, the shortest and longest request, night premium, late approvals and punches. “What it pays” works an example out while you type; nothing is saved.',
      'နာရီစားနှုန်း၊ အလုံးချခြင်း၊ ကန့်သတ်ချက်၊ အတိုဆုံး/အရှည်ဆုံးတောင်းခံချိန်၊ ညဘက်ထပ်ဆောင်း၊ နောက်ကျခွင့်ပြုခြင်းနှင့် Punch များကိုလည်း သတ်မှတ်နိုင်သည်။ “What it pays” တွင် ရိုက်နေစဉ် ဥပမာကို ချက်ချင်းတွက်ပြသည်၊ သိမ်းဆည်းခြင်းမရှိပါ။',
    ),
    b(
      'A policy that a payslip used cannot be edited or deleted: Revise it from a later date (a new version), or End it. Sample rules only, not statutory calculations.',
      'Payslip တွင် သုံးပြီးသော Policy ကို ပြင်/ဖျက်၍မရ — နောက်ရက်စွဲမှ Revise (Version အသစ်) လုပ်ပါ သို့မဟုတ် End လုပ်ပါ။ နမူနာစည်းမျဉ်းများသာ၊ ဥပဒေအရ တွက်ချက်မှုမဟုတ်ပါ။',
    ),
  ],
  '/payroll/pay-items': [
    b(
      'Enter one-off amounts of a month per employee: a difference, an extra allowance or a recovery. Each item uses a salary component; an Earning is added to gross pay and a Deduction is taken off. The component’s own fixed or percent value is not used.',
      'ဝန်ထမ်းတစ်ဦးချင်း လအလိုက် တစ်ကြိမ်သာ ပမာဏများ (ကွာခြားငွေ၊ ထပ်ဆောင်းခံစားခွင့်၊ ပြန်ဖြတ်ငွေ) ကို ထည့်သည်။ Item တိုင်းသည် Salary Component တစ်ခုကို သုံးသည် — Earning ကို Gross ထဲ ပေါင်းပြီး Deduction ကို နုတ်သည်။ Component ၏ ပုံသေ/ရာခိုင်နှုန်း တန်ဖိုးကို မသုံးပါ။',
    ),
    b(
      'One item per employee, month and component: enter the sum when there are two. Amounts are always positive; use an earning and a deduction component for a difference up or down. The note is internal and never printed on the payslip.',
      'ဝန်ထမ်း၊ လ နှင့် Component တစ်ခုလျှင် Item တစ်ခုသာ — နှစ်ခုရှိလျှင် ပေါင်းလဒ်ကို ထည့်ပါ။ ပမာဏသည် အပေါင်းကိန်းသာ — အတိုး/အလျော့ ကွာခြားငွေအတွက် Earning နှင့် Deduction Component နှစ်ခု သုံးပါ။ Note သည် အတွင်းသုံးသာဖြစ်ပြီး Payslip တွင် မပါပါ။',
    ),
    b(
      'Items are not prorated or capped; payroll warns when deductions pass half of gross pay or net pay is below zero. Once the month’s payroll period is past Draft its items are locked: return the period to draft first. Nobody changes their own items.',
      'Item များကို ရက်အချိုးမချ၊ ကန့်သတ်မထားပါ — နုတ်ငွေက Gross ၏ တစ်ဝက်ကျော်လျှင် သို့မဟုတ် Net သုညအောက်ရောက်လျှင် Payroll က သတိပေးသည်။ ထိုလ၏ Payroll Period သည် Draft မဟုတ်တော့လျှင် Item များ Lock ဖြစ်သည် — Period ကို Draft ပြန်ချပါ။ ကိုယ့် Item ကို ကိုယ်တိုင် မပြင်ရပါ။',
    ),
    b(
      'Export the items to Excel, or import a file with Employee Code, Year, Month, Component Code, Amount and Note (Data Exchange → Import). The amount is hidden in the import preview. Sample figures only.',
      'Item များကို Excel ထုတ်နိုင်သည်၊ သို့မဟုတ် Employee Code၊ Year၊ Month၊ Component Code၊ Amount နှင့် Note ပါသော ဖိုင်ကို Import လုပ်နိုင်သည် (Data Exchange → Import)။ Import Preview တွင် Amount ကို ဖျောက်ထားသည်။ နမူနာ ကိန်းဂဏန်းများသာ။',
    ),
    b(
      '“Generate attendance bonus” (needs payroll Create and Approve) previews the bonus of the month by the attendance bonus rule, then saves it as items marked Generated. Generating again updates or removes them; once HR edits a generated item it becomes a manual one and is kept. A deleted generated item comes back on the next save.',
      '“Generate attendance bonus” (payroll Create နှင့် Approve လိုသည်) သည် Attendance Bonus စည်းမျဉ်းအတိုင်း လ၏ ဆုကြေးကို Preview ပြပြီး Generated အမှတ်ပါ Item များအဖြစ် သိမ်းသည်။ ထပ် Generate လုပ်လျှင် ပြင်/ဖျက်သည် — HR က Generated Item ကို ပြင်လိုက်လျှင် Manual ဖြစ်သွားပြီး ထိန်းထားသည်။ ဖျက်ထားသော Generated Item သည် နောက်တစ်ကြိမ် သိမ်းလျှင် ပြန်ပေါ်လာသည်။',
    ),
  ],
  '/payroll/attendance-bonus': [
    b(
      'Set the monthly attendance bonus: one rule for every company, and one for each company that differs. A month’s days counted are approved leave of any type (a half day 0.5, a whole day 1), absence, and working days before joining or after leaving. Holidays and days off never count; lateness has no effect.',
      'လစဉ် တက်ရောက်မှုဆုကြေးကို သတ်မှတ်သည် — ကုမ္ပဏီအားလုံးအတွက် စည်းမျဉ်းတစ်ခုနှင့် ကွဲပြားသော ကုမ္ပဏီတစ်ခုချင်းအတွက် စည်းမျဉ်း။ လတစ်လ၏ ရေတွက်ရက်သည် ခွင့်ပြုပြီး ခွင့် (မည်သည့်အမျိုးအစားမဆို — နေ့တစ်ဝက် 0.5၊ တစ်နေ့လုံး 1)၊ ပျက်ကွက်ရက်နှင့် အလုပ်မဝင်မီ/ထွက်ပြီးနောက် အလုပ်ရက်များ ဖြစ်သည်။ အားလပ်ရက်နှင့် နားရက်များ မရေတွက်ပါ၊ နောက်ကျခြင်း သက်ရောက်မှုမရှိပါ။',
    ),
    b(
      'Tiers give the bonus by the days counted, in steps of 0.5 (for example 0 days the full amount, 0.5–1 day half, 1.5 or more nothing). The bonus is paid as a pay item of the chosen earning component; employees of an excluded job grade get none. “Try it” shows the bonus of a count.',
      'Tier များက ရေတွက်ရက်အလိုက် ဆုကြေးကို 0.5 အဆင့်ဖြင့် သတ်မှတ်သည် (ဥပမာ 0 ရက် အပြည့်၊ 0.5–1 ရက် တစ်ဝက်၊ 1.5 နှင့်အထက် မရ)။ ဆုကြေးကို ရွေးထားသော Earning Component ၏ Pay Item အဖြစ် ပေးသည်၊ ဖယ်ထားသော Job Grade ဝန်ထမ်းများ မရပါ။ “Try it” တွင် ရက်အရေအတွက်၏ ဆုကြေးကို ပြသည်။',
    ),
    b(
      'Generate it on Pay Items: the preview shows each employee’s leave, absence and days not employed before anything is saved. The current month is provisional. Items HR entered or changed are never touched again, nor is your own. Sample rules only.',
      'Pay Items တွင် Generate လုပ်ပါ — မသိမ်းမီ Preview တွင် ဝန်ထမ်းတစ်ဦးချင်း၏ ခွင့်၊ ပျက်ကွက်ရက်နှင့် အလုပ်မရှိသောရက်များကို ပြသည်။ လက်ရှိလသည် Provisional ဖြစ်သည်။ HR ထည့်/ပြင်ထားသော Item များနှင့် ကိုယ်ပိုင် Item ကို ထပ်မပြောင်းပါ။ နမူနာ စည်းမျဉ်းများသာ။',
    ),
    b(
      'Every saved rule shows in the Rules table above the form (the number of tiers and the highest amount); Open shows it in the form. While the form has unsaved changes, save or reset it first.',
      'သိမ်းထားသော စည်းမျဉ်းတိုင်းကို Form အပေါ်ရှိ Rules ဇယားတွင် ပြသည် (Tier အရေအတွက်နှင့် အမြင့်ဆုံးပမာဏ)၊ Open က ၎င်းကို Form တွင် ဖွင့်ပြသည်။ Form တွင် မသိမ်းရသေးသော ပြောင်းလဲမှုရှိလျှင် အရင် Save သို့ Reset လုပ်ပါ။',
    ),
  ],
  '/payroll/salary-proration': [
    b(
      'Set how a part month (joining or leaving during the month) is prorated: one rule for every company, and one for each company that differs. Without an active rule, and in months before “From month”, payroll prorates by calendar days.',
      'လမပြည့်သော (လအတွင်း အလုပ်ဝင်/ထွက်) လစာ အချိုးချပုံ သတ်မှတ်သည် — ကုမ္ပဏီအားလုံးအတွက် စည်းမျဉ်းတစ်ခုနှင့် ကွဲပြားသော ကုမ္ပဏီတစ်ခုချင်းအတွက် စည်းမျဉ်း။ Active စည်းမျဉ်းမရှိလျှင်နှင့် “From month” မတိုင်မီ လများတွင် ပြက္ခဒိန်ရက်ဖြင့် အချိုးချသည်။',
    ),
    b(
      'Calendar days: amount × days employed ÷ days of the month. Fixed month: amount × (fixed days − calendar days not employed) ÷ fixed days, never below 0; a full month is always the full amount, also in 31-day months and February. Example: 330,000, employed 5 of 31 days (26 not employed) on 30 days → 330,000 × 4 ÷ 30 = 44,000.',
      'ပြက္ခဒိန်ရက် — ပမာဏ × အလုပ်လုပ်ရက် ÷ လ၏ ရက်။ သတ်မှတ်ရက် — ပမာဏ × (သတ်မှတ်ရက် − အလုပ်မလုပ်သော ပြက္ခဒိန်ရက်) ÷ သတ်မှတ်ရက်၊ 0 အောက် မရောက်ပါ။ လပြည့် အလုပ်လုပ်လျှင် ရက် 31 ရှိသောလနှင့် ဖေဖော်ဝါရီတွင်ပါ လစာအပြည့် ရသည်။ ဥပမာ — 330,000၊ ရက် 31 ထဲမှ 5 ရက် လုပ် (26 ရက် မလုပ်)၊ 30 ရက်ဖြင့် → 330,000 × 4 ÷ 30 = 44,000။',
    ),
    b(
      'Only the basic salary and Fixed components follow the rule (their payslip lines say “26 of 30 days not employed”); percentages follow the prorated basic. Unpaid leave, absence deduction and overtime keep their own daily rates. Sample rules only.',
      'အခြေခံလစာနှင့် Fixed Component များသာ ဤစည်းမျဉ်းအတိုင်း တွက်သည် (Payslip လိုင်းတွင် “26 of 30 days not employed” ဟု ပြသည်)၊ ရာခိုင်နှုန်းများသည် အချိုးချပြီး အခြေခံလစာအပေါ် တွက်သည်။ လစာမဲ့ခွင့်၊ ပျက်ကွက်ရက် နုတ်ငွေနှင့် OT တို့သည် ကိုယ်ပိုင် နေ့စားနှုန်းအတိုင်း ဆက်တွက်သည်။ နမူနာ စည်းမျဉ်းများသာ။',
    ),
    b(
      'Days employed ÷ fixed days (also 28 to 31 days): amount × days employed ÷ fixed days, at most the full amount, where only the days employed from the 1st to the fixed-days-th of the month count (on 30 days the 31st never counts); a full month is always the full amount. Example: joined on the 3rd of a 31-day month, on 30 days → 28 ÷ 30.',
      'Days employed ÷ fixed days (၂၈ မှ ၃၁ ရက်) — ပမာဏ × အလုပ်လုပ်ရက် ÷ သတ်မှတ်ရက်၊ ပမာဏအပြည့်ထက် မပို။ လ၏ ၁ ရက်နေ့မှ သတ်မှတ်ရက်မြောက်နေ့အထိ အလုပ်လုပ်ရက်များကိုသာ ရေတွက်သည် (30 ရက်ဖြင့်ဆိုလျှင် 31 ရက်နေ့ကို ဘယ်တော့မှ မရေတွက်)၊ လပြည့် အလုပ်လုပ်လျှင် အမြဲ အပြည့်ရသည်။ ဥပမာ — ရက် 31 ရှိသောလ၏ 3 ရက်နေ့တွင် ဝင်၊ 30 ရက်ဖြင့် → 28 ÷ 30။',
    ),
    b(
      'Try it works an example out; with Days employed ÷ fixed days it also asks for the Part month, Joined in the month or Left in the month, because days after the fixed days are not paid. Every saved rule shows in the Rules table above the form (for example “Part months: days employed ÷ 30”); Open shows it in the form.',
      'Try it တွင် ဥပမာ တွက်ပြသည်။ Days employed ÷ fixed days ဆိုလျှင် Part month (Joined in the month သို့မဟုတ် Left in the month) ကိုပါ ရွေးရသည် — သတ်မှတ်ရက်ကျော်သော ရက်များကို မပေးသောကြောင့်။ သိမ်းထားသော စည်းမျဉ်းတိုင်းကို Form အပေါ်ရှိ Rules ဇယားတွင် ပြပြီး (ဥပမာ “Part months: days employed ÷ 30”) Open က ၎င်းကို Form တွင် ဖွင့်ပြသည်။',
    ),
  ],
  '/payroll/absence-deduction': [
    b(
      'Set how absent days are deducted: one rule for every company, and one for each company that differs. Without an active rule nothing is deducted, and months before “From month” are never deducted.',
      'ပျက်ကွက်ရက်များကို နုတ်ပုံ သတ်မှတ်သည် — ကုမ္ပဏီအားလုံးအတွက် စည်းမျဉ်းတစ်ခုနှင့် ကွဲပြားသော ကုမ္ပဏီတစ်ခုချင်းအတွက် စည်းမျဉ်း။ Active စည်းမျဉ်းမရှိလျှင် မနုတ်ပါ၊ “From month” မတိုင်မီ လများကို ဘယ်တော့မှ မနုတ်ပါ။',
    ),
    b(
      'An absent day is a scheduled working day without approved leave and without a check-in (half a day for a half-day leave without a check-in) — the same days the attendance bonus counts as absence. Paid and unpaid leave, holidays, days off, days before joining or after leaving and lateness never count. Unpaid leave keeps its own line (UL).',
      'ပျက်ကွက်ရက်ဆိုသည်မှာ ခွင့်ပြုပြီး ခွင့်မရှိ၊ Check-in မရှိသော အလုပ်ရက် ဖြစ်သည် (Check-in မရှိသော နေ့တစ်ဝက်ခွင့်အတွက် တစ်ဝက်) — Attendance Bonus က ပျက်ကွက်ဟု ရေတွက်သည့် ရက်များနှင့် တူသည်။ လစာပါ/မပါ ခွင့်၊ အားလပ်ရက်၊ နားရက်၊ အလုပ်မဝင်မီ/ထွက်ပြီးနောက် ရက်များနှင့် နောက်ကျခြင်း မရေတွက်ပါ။ လစာမဲ့ခွင့်သည် ကိုယ်ပိုင် UL လိုင်းဖြင့် ဆက်နုတ်သည်။',
    ),
    b(
      'Payroll processing adds the line “Absence” (ABS): absent days × basic ÷ the divisor (fixed days, the month’s working days or its calendar days), never more than the basic. An absence with a pending leave request or attendance adjustment is still deducted, with a warning to fix it before approving. Sample rules only.',
      'Payroll Processing က “Absence” (ABS) လိုင်းကို ထည့်သည် — ပျက်ကွက်ရက် × အခြေခံလစာ ÷ စားကိန်း (သတ်မှတ်ရက်၊ လ၏ အလုပ်ရက် သို့မဟုတ် ပြက္ခဒိန်ရက်)၊ အခြေခံလစာထက် မပိုပါ။ စောင့်ဆိုင်းဆဲ ခွင့်တောင်းခံချက် သို့မဟုတ် Attendance Adjustment ရှိသော ပျက်ကွက်ရက်ကိုလည်း နုတ်ပြီး Approve မလုပ်မီ ပြင်ရန် သတိပေးချက် ပြသည်။ နမူနာ စည်းမျဉ်းများသာ။',
    ),
    b(
      'Every saved rule shows in the Rules table above the form (for example “basic ÷ 30 a day”); Open shows it in the form. While the form has unsaved changes, save or reset it first.',
      'သိမ်းထားသော စည်းမျဉ်းတိုင်းကို Form အပေါ်ရှိ Rules ဇယားတွင် ပြသည် (ဥပမာ “basic ÷ 30 a day”)၊ Open က ၎င်းကို Form တွင် ဖွင့်ပြသည်။ Form တွင် မသိမ်းရသေးသော ပြောင်းလဲမှုရှိလျှင် အရင် Save သို့ Reset လုပ်ပါ။',
    ),
  ],
  '/payroll/processing': [
    b(
      'Create a monthly period (not in the future, one per month), then Process → Approve → Mark as paid.',
      'လစဉ် Period ဖန်တီးပြီး (အနာဂတ်မရ၊ တစ်လတစ်ခု) Process → Approve → Mark as paid လုပ်သည်။',
    ),
    b(
      'Process builds a payslip for each employee from salary, joining/exit dates, unpaid leave, approved overtime and holidays. Earlier draft or pending periods block it.',
      'Process သည် လစာ၊ ဝင်/ထွက်ရက်၊ လစာမဲ့ခွင့်၊ ခွင့်ပြုပြီး OT နှင့် အားလပ်ရက်မှ ဝန်ထမ်းတစ်ဦးစီအတွက် Payslip ဖန်တီးသည်။ အရင် Draft/Pending Period ရှိလျှင် မရ။',
    ),
    b(
      'A processed or approved period can be returned to draft (payslips are deleted). Paid is final. Mark as paid records status only.',
      'Process/Approve ပြီး Period ကို Draft သို့ပြန်နိုင်သည် (Payslip ဖျက်)။ Paid ပြီးလျှင် အပြီးအပိုင်။ Mark as paid သည် Status မှတ်ရုံသာ။',
    ),
  ],
  '/payroll/payslips': [
    b(
      'List payslips by period; open one to see basic, each earning, overtime, each deduction, unpaid leave, gross and net, then print it. Overtime details show how each approved entry was paid and why some time was not.',
      'Period အလိုက် Payslip စာရင်း — ဖွင့်လျှင် Basic၊ ဝင်ငွေတစ်ခုချင်း၊ OT၊ နုတ်ငွေတစ်ခုချင်း၊ လစာမဲ့ခွင့်၊ Gross၊ Net ကိုမြင်ရပြီး ပရင့်ထုတ်နိုင်သည်။ Overtime details တွင် ခွင့်ပြုပြီး OT တစ်ခုချင်း ပေးပုံနှင့် မပေးသည့်အကြောင်းကို ပြသည်။',
    ),
    b(
      'Print payslip prints one payslip on an A4 page; on Payroll Review, Print all payslips prints the whole period, one payslip per page. Only the masked account is printed.',
      'Print payslip သည် စလစ်တစ်စောင်ကို A4 တစ်မျက်နှာထုတ်သည်၊ Payroll Review ရှိ Print all payslips သည် Period တစ်ခုလုံးကို တစ်မျက်နှာလျှင်တစ်စောင်ထုတ်သည်။ ဖုံးထားသော အကောင့်နံပါတ်သာ ပါသည်။',
    ),
    b(
      'A payslip is a snapshot: later changes to salary setup do not alter it.',
      'Payslip သည် Snapshot — နောက်ပိုင်း လစာ Setup ပြောင်းလည်း မပြောင်းပါ။',
    ),
    b(
      'The list opens as a Sheet like the payroll spreadsheet (one column per earning and deduction, frozen first columns and a totals row); Export Excel saves the sheet as shown, filters included. Switch to Table for the paged list; the choice is remembered.',
      'စာရင်းကို Payroll spreadsheet ကဲ့သို့ Sheet အဖြစ် ဖွင့်သည် (Earning နှင့် Deduction တစ်ခုလျှင် ကော်လံတစ်ခု၊ ရှေ့ကော်လံများ ပုံသေ၊ စုစုပေါင်းအတန်း)။ Export Excel က Sheet ကို Filter အပါအဝင် ပြထားသည့်အတိုင်း သိမ်းသည်။ စာမျက်နှာခွဲစာရင်းအတွက် Table သို့ ပြောင်းပါ၊ ရွေးထားသည်ကို မှတ်ထားသည်။',
    ),
  ],
  '/announcements': [
    b(
      'Only a draft can be changed or deleted. Publish now, or schedule it: it goes out at that time and everybody it is for gets a notification.',
      'Draft ကိုသာ ပြင်/ဖျက်နိုင်သည်။ ယခု Publish လုပ် သို့ အချိန်သတ်မှတ်ပါ — ထိုအချိန်တွင် သက်ဆိုင်သူအားလုံး Notification ရသည်။',
    ),
    b(
      'Who it is for is worked out when people read it: someone who moves into the department later sees it too. Withdraw hides it from everybody.',
      'ဖတ်ချိန်တွင် သက်ဆိုင်သူကို တွက်သည် — နောက်မှ Department ထဲရောက်လာသူလည်း မြင်ရသည်။ Withdraw လုပ်လျှင် မည်သူမျှ မမြင်တော့ပါ။',
    ),
  ],
  '/my/announcements': [
    b(
      'The announcements for you: for everybody, your company, branch, department, or you. Opening one counts as read.',
      'သင့်အတွက် ကြေညာချက်များ — အားလုံး၊ သင့် Company၊ Branch၊ Department သို့ သင့်ကိုယ်တိုင်။ ဖွင့်ကြည့်လျှင် ဖတ်ပြီးဟု မှတ်သည်။',
    ),
  ],
  '/my/fines': [
    b(
      'Only your own fines, read only: date, type, why, amount, state and what payroll deducted. Rejected fines are not listed.',
      'မိမိ၏ Fine များသာ (ကြည့်ရန်သာ) — ရက်စွဲ၊ အမျိုးအစား၊ အကြောင်းရင်း၊ ပမာဏ၊ အခြေအနေနှင့် နုတ်ပြီးငွေ။ Rejected ကို မပြပါ။',
    ),
    b(
      'What a payroll period takes appears once the period is approved. If a late day is wrong, ask for an attendance adjustment.',
      'Payroll period က နုတ်သည်ကို Approved ဖြစ်မှ ပြသည်။ Late ရက် မှားနေလျှင် Attendance adjustment တောင်းပါ။',
    ),
  ],
  '/my/payslips': [
    b(
      'Your own payslips, newest period first (12 per page). Only periods that are approved or paid appear; nothing from a draft or pending period.',
      'သင့်ကိုယ်ပိုင် စလစ်များ၊ Period အသစ်ဆုံးအရင် (တစ်မျက်နှာလျှင် ၁၂)။ Approved သို့မဟုတ် Paid Period သာပေါ်ပြီး Draft/Pending Period မှ မပါပါ။',
    ),
    b(
      'Open one to see it as a sheet and use Print payslip. Only the masked account number is shown. Every signed-in user has this page; if your account is not linked to an employee it is empty.',
      'ဖွင့်၍ စလစ်စာရွက်အဖြစ်ကြည့်ပြီး Print payslip သုံးနိုင်သည်။ ဖုံးထားသော အကောင့်နံပါတ်သာပြသည်။ ဝင်ရောက်သူတိုင်းတွင် ဤစာမျက်နှာရှိပြီး ဝန်ထမ်းနှင့် မချိတ်ထားလျှင် အလွတ်ဖြစ်သည်။',
    ),
  ],
  '/payroll/history': [
    b(
      'Compares gross and net pay month by month, as a chart with a table alternative.',
      'လအလိုက် Gross နှင့် Net လစာကို Chart (နှင့် Table) ဖြင့် နှိုင်းယှဉ်ပြသည်။',
    ),
    b('Use it to spot trends in payroll cost.', 'လစာကုန်ကျစရိတ် Trend ကိုကြည့်ရန် သုံးပါ။'),
  ],

  '/recruitment/job-openings': [
    b(
      'The hiring manager is chosen from current employees (name, code only). A manager sees only the openings they manage.',
      'Hiring manager ကို လက်ရှိဝန်ထမ်းများမှ (အမည်၊ ကုဒ်သာ) ရွေးသည်။ Manager သည် မိမိစီမံသော Opening များကိုသာမြင်ရသည်။',
    ),
    b(
      'Create a vacancy as Draft, then Publish, Put on hold, Resume, Close or Reopen it.',
      'လစ်လပ်ချက်ကို Draft ဖြင့်ဖန်တီးပြီး Publish၊ Hold၊ Resume၊ Close၊ Reopen လုပ်သည်။',
    ),
    b(
      'Closed and Filled openings cannot be edited; one with applications cannot be deleted. It becomes Filled automatically when enough candidates are selected.',
      'Closed/Filled Opening ကို မပြင်နိုင်၊ လျှောက်လွှာပါလျှင် မဖျက်နိုင်။ လူလုံလောက်စွာရွေးပြီးလျှင် Filled ဖြစ်သွားသည်။',
    ),
  ],
  '/recruitment/candidates': [
    b(
      'Applicant database: add people, attach a resume (file name only) and apply them to an opening.',
      'လျှောက်ထားသူ ဒေတာ — လူထည့်၊ Resume (ဖိုင်အမည်သာ) တွဲ၊ Opening တစ်ခုသို့ လျှောက်ထားပေးသည်။',
    ),
    b(
      'A candidate matching the do-not-rehire list (by email, phone or national ID) shows the badge “Matches do-not-rehire list — contact HR”. National ID is optional, write-only and never shown again; when editing, a blank field keeps the stored value.',
      'Do-not-rehire စာရင်းနှင့် ကိုက်ညီသော Candidate (Email၊ ဖုန်း သို့မဟုတ် မှတ်ပုံတင်) တွင် “Matches do-not-rehire list — contact HR” Badge ပေါ်သည်။ မှတ်ပုံတင်နံပါတ်သည် မဖြည့်လည်းရ၊ ရေးသွင်းရုံသာ၊ ပြန်မပြပါ — ပြင်ချိန်တွင် အလွတ်ထားလျှင် သိမ်းထားသောတန်ဖိုးကို ဖယ်ရှားသည်။',
    ),
    b(
      'Email must be unique. Applications only open for Open openings, one per candidate per opening. A candidate with applications cannot be deleted.',
      'Email မထပ်ရ။ Open ဖြစ်သော Opening တွင်သာ လျှောက်နိုင်၊ Candidate တစ်ဦးလျှင် Opening တစ်ခုအတွက် တစ်ခု။ လျှောက်လွှာပါသော Candidate ကို မဖျက်နိုင်။',
    ),
  ],
  '/recruitment/interviews': [
    b(
      'Schedule an interview (date, time, interviewer). Scheduling moves a screened candidate to the Interview stage.',
      'အင်တာဗျူးချိန်းသည် (ရက်၊ အချိန်၊ Interviewer)။ ချိန်းလိုက်သည်နှင့် Screening ပြီး Candidate သည် Interview အဆင့်သို့ရောက်သည်။',
    ),
    b(
      'An interviewer cannot be double-booked. Complete an interview with a score (1–5) and a recommendation; completed ones cannot be deleted.',
      'Interviewer ကို နှစ်နေရာမချိန်းနိုင်။ ရမှတ် (၁–၅) နှင့် အကြံပြုချက်ဖြင့် ပြီးဆုံးစေသည်၊ ပြီးသည်ကို မဖျက်နိုင်။',
    ),
  ],
  '/recruitment/pipeline': [
    b(
      'A board of columns: Applied → Screening → Interview → Selected / Rejected. Move candidates between stages.',
      'Column ပုံစံ Board — Applied → Screening → Interview → Selected / Rejected။ Candidate များကို အဆင့်ပြောင်းနိုင်သည်။',
    ),
    b(
      'Rejecting needs a reason and cancels scheduled interviews. Selected needs a completed interview with “Hire” or “Strong hire” and a free vacancy.',
      'ပယ်ချလျှင် အကြောင်းပြချက်လိုပြီး ချိန်းထားသော အင်တာဗျူးများကို ပယ်ဖျက်သည်။ Selected ရန် “Hire/Strong hire” ပါသောအင်တာဗျူးပြီးခြင်းနှင့် လစ်လပ်နေသောနေရာလို။',
    ),
    b(
      'A card with the do-not-rehire badge cannot be moved to Selected until an HR Administrator approves with a reason (a dialog appears for that role; others see the refusal message).',
      'Do-not-rehire Badge ပါသော Card ကို HR Administrator က အကြောင်းပြချက်ဖြင့် မခွင့်ပြုမချင်း Selected သို့ မရွှေ့နိုင် (ထို Role အတွက် Dialog ပေါ်ပြီး အခြားသူများတွင် ငြင်းပယ်ချက်မက်ဆေ့ချ်ပေါ်သည်)။',
    ),
    b(
      'Selecting does not create the employee: HR registers them in Employees by hand.',
      'Selected ဖြစ်ခြင်းက ဝန်ထမ်းကို မဖန်တီးပါ — HR က Employees တွင် လက်ဖြင့်စာရင်းသွင်းရသည်။',
    ),
  ],

  '/data-exchange/import': [
    b(
      'Wizard: download the template → upload your Excel → map columns → review problems → confirm → see the result.',
      'Wizard — Template ဒေါင်းလုဒ် → Excel Upload → Column ချိတ် → ပြဿနာစစ် → Confirm → ရလဒ်ကြည့်။',
    ),
    b(
      'You can create new employees, update existing ones, or both. Wrong headers, wrong file types and unsafe formulas are rejected before saving.',
      'ဝန်ထမ်းအသစ်ဖန်တီး၊ ရှိပြီးသားကို Update၊ သို့ နှစ်မျိုးလုံးလုပ်နိုင်သည်။ Header မှား၊ ဖိုင်အမျိုးအစားမှားနှင့် အန္တရာယ်ရှိ Formula များကို မသိမ်းမီ ပယ်သည်။',
    ),
    b(
      'Importable: Employees, Companies, Branches, Departments, Sections, Positions, Job grades, Shift assignments, Salary assignments and Pay items. Leave applications, leave balances, attendance records, grievance cases and the KPI lists are export only.',
      'Import လုပ်နိုင်သည် — Employees၊ Companies၊ Branches၊ Departments၊ Sections၊ Positions၊ Job grades၊ Shift assignments၊ Salary assignments နှင့် Pay items။ Leave applications၊ Leave balances၊ Attendance records၊ Grievance cases နှင့် KPI စာရင်းများကို ထုတ်ရန်သာ။',
    ),
  ],
  '/data-exchange/history': [
    b(
      'A log of every import: who, when, how many rows succeeded or failed.',
      'Import တိုင်း၏ မှတ်တမ်း — ဘယ်သူ၊ ဘယ်အချိန်၊ အတန်းဘယ်လောက် အောင်မြင်/မအောင်မြင်။',
    ),
    b(
      'Open one to see each problem and download a validation report to fix the Excel file.',
      'ဖွင့်လျှင် ပြဿနာတစ်ခုချင်းကိုကြည့်ပြီး Validation Report ဒေါင်းလုဒ်ဆွဲကာ Excel ကိုပြင်နိုင်သည်။',
    ),
  ],

  '/settings/general': [
    b(
      'Organization name, contact email, time zone, date format, currency, fiscal year start and notification switches.',
      'ကုမ္ပဏီအမည်၊ ဆက်သွယ်ရန် Email၊ Time Zone၊ ရက်စွဲပုံစံ၊ ငွေကြေး၊ ဘဏ္ဍာနှစ်စတင်ရက်နှင့် Notification ခလုတ်များ။',
    ),
    b(
      'Saved in memory; other screens do not read these values yet.',
      'Memory ထဲတွင်သာသိမ်းသည် — အခြားစာမျက်နှာများက ဤတန်ဖိုးများကို မဖတ်သေးပါ။',
    ),
  ],
  '/fines/types': [
    b(
      'The attendance type is built in; add others (for example Uniform). Code and name appear on the payslip.',
      'Attendance type သည် ပါပြီးသား၊ အခြားအမျိုးအစား (ဥပမာ Uniform) ထည့်နိုင်သည်။ Code နှင့် အမည်သည် Payslip တွင် ပေါ်သည်။',
    ),
    b(
      'Without an approval number and date a type is never deducted. Above the monthly limit, the rest is dropped or carried over, by type.',
      'ခွင့်ပြုချက်နံပါတ်နှင့် ရက်စွဲမရှိလျှင် မနုတ်ပါ။ တစ်လအများဆုံးကျော်သောအပိုင်းကို အမျိုးအစားအလိုက် ဖြတ်ချ သို့ နောက်လသယ်သည်။',
    ),
  ],
  '/fines/attendance-policy': [
    b(
      'Off makes no fines, Preview only shows them, On makes pending fines. A company can have its own rule.',
      'Off ဆိုလျှင် မထုတ်၊ Preview ဆိုလျှင် ပြရုံသာ၊ On ဆိုလျှင် Pending fine ထုတ်သည်။ Company အလိုက် သီးသန့် သတ်မှတ်နိုင်သည်။',
    ),
    b(
      'The monthly limit (up to 100% of basic, set by the rule) counts for staff fines only; late fines do not count toward it. Fines never take more than what is left of the pay, so net pay never goes negative.',
      'တစ်လအများဆုံး (Basic ၏ 100% အထိ၊ စည်းမျဉ်းက သတ်မှတ်) သည် Staff fine များအတွက်သာ ဖြစ်ပြီး Late fine များ မပါပါ။ Fine များသည် လစာ၏ ကျန်ငွေထက် ပိုမနုတ်သဖြင့် Net လစာ အနုတ် မဖြစ်ပါ။',
    ),
    b(
      'Every saved rule shows in the Rules table above the form (free late days and the staff fine limit); Open shows it in the form. While the form has unsaved changes, save or reset it first.',
      'သိမ်းထားသော စည်းမျဉ်းတိုင်းကို Form အပေါ်ရှိ Rules ဇယားတွင် ပြသည် (ခွင့်လွှတ် Late ရက်နှင့် Staff fine limit)၊ Open က ၎င်းကို Form တွင် ဖွင့်ပြသည်။ Form တွင် မသိမ်းရသေးသော ပြောင်းလဲမှုရှိလျှင် အရင် Save သို့ Reset လုပ်ပါ။',
    ),
  ],
  '/fines/staff': [
    b(
      'Generate attendance fines for a month (shown first, saved when confirmed). Running it again updates pending fines and never doubles them.',
      'လတစ်လအတွက် Attendance fine ထုတ်သည် (အရင်ပြ၊ အတည်ပြုမှ သိမ်း)။ ထပ်ထုတ်လျှင် Pending ကို update လုပ်ပြီး မပွားပါ။',
    ),
    b(
      'Approve one, the selected ones or all pending. Not fined: approved leave, days off, days approved as Present. Nobody decides their own fines.',
      'တစ်ခုချင်း၊ ရွေးထားသည်များ သို့ Pending အားလုံးကို Approve လုပ်နိုင်သည်။ ခွင့်ရက်၊ နားရက်၊ Present ဟုခွင့်ပြုပြီးရက် မပါ။ ကိုယ့် Fine ကို ကိုယ်တိုင် မဆုံးဖြတ်နိုင်ပါ။',
    ),
    b(
      'A fine in a payroll period cannot be waived: return the period to draft first.',
      'Payroll period ထဲရောက်ပြီး Fine ကို Waive မရပါ၊ Period ကို Draft ပြန်ချပါ။',
    ),
  ],
  '/settings/users': [
    b(
      'Create user accounts, each linked to one current employee (name and email are copied from the employee). Statuses: Active, Inactive, Locked (use Unlock account).',
      'ဝန်ထမ်းတစ်ဦးနှင့် ချိတ်ထားသော User Account ဖန်တီးသည် (အမည်/Email ကို ဝန်ထမ်းမှကူးသည်)။ Status — Active၊ Inactive၊ Locked (Unlock account ဖြင့်ဖွင့်)။',
    ),
    b(
      'You cannot delete, deactivate or change the role of your own account, and there must always be one active administrator.',
      'ကိုယ့် Account ကို ဖျက်/Deactivate/Role ပြောင်း၍မရ၊ Active Administrator တစ်ဦးအမြဲရှိရမည်။',
    ),
    b(
      'An account with no employee shows "Not linked". Use Link to employee: it links the current employee whose work email is the account email (once only); the user then signs in again.',
      'ဝန်ထမ်းနှင့် မချိတ်ရသေးသော Account တွင် "Not linked" ပြသည်။ Link to employee ဖြင့် Account Email နှင့် Work Email တူသော လက်ရှိဝန်ထမ်းနှင့် ချိတ်သည် (တစ်ကြိမ်သာ)၊ ထို့နောက် ပြန် Sign in ဝင်ရသည်။',
    ),
  ],
  '/settings/roles': [
    b(
      'Create and manage roles (HR Administrator, HR Officer, Department Manager, Payroll Officer, Recruiter, Employee, Auditor…).',
      'Role များ (HR Administrator, HR Officer, Department Manager, Payroll Officer, Recruiter, Employee, Auditor…) ကို ဖန်တီးစီမံသည်။',
    ),
    b(
      'Built-in roles cannot be renamed or deleted; a role with users cannot be deleted, and one with active users cannot be deactivated.',
      'Built-in Role ကို အမည်ပြောင်း/ဖျက်မရ၊ အသုံးပြုသူရှိသော Role ကို မဖျက်နိုင်၊ Active User ရှိသော Role ကို Deactivate မလုပ်နိုင်။',
    ),
  ],
  '/settings/permissions': [
    b(
      'A matrix of modules × actions (View, Create, Edit, Delete, Approve…) for each role.',
      'Role တစ်ခုစီအတွက် Module × Action (View, Create, Edit, Delete, Approve…) Matrix။',
    ),
    b(
      'Granting any action also grants View; removing View clears the module. HR Administrator is read-only.',
      'Action တစ်ခုပေးလျှင် View ပါပေးသည်၊ View ဖယ်လျှင် Module တစ်ခုလုံးရှင်းသည်။ HR Administrator ကို ပြင်၍မရ။',
    ),
    b(
      'The Employees row also has View sensitive / Edit sensitive (personal data: date of birth, NRC, address, documents, family, work experience, qualifications), View bank / Edit bank (the salary bank account; Edit bank also allows changing the payment method, Bank or Cash) and View blacklist / Edit blacklist (the do-not-rehire list). Each Edit needs its View: ticking an Edit ticks its View, and removing a View removes its Edit.',
      'Employees အတန်းတွင် View sensitive / Edit sensitive (ကိုယ်ရေးအချက်အလက် — မွေးသက္ကရာဇ်၊ NRC၊ လိပ်စာ၊ စာရွက်စာတမ်း၊ Family၊ Work experience၊ Qualifications)၊ View bank / Edit bank (လစာဘဏ်အကောင့်၊ Edit bank ဖြင့် Payment method (Bank သို့ Cash) ကိုလည်း ပြောင်းနိုင်သည်) နှင့် View blacklist / Edit blacklist (Do-not-rehire စာရင်း) လည်း ရှိသည်။ Edit တိုင်းသည် ၎င်း၏ View လိုသည် — Edit ကို ရွေးလျှင် View ပါ ရွေးပြီး View ဖယ်လျှင် Edit ပါ ဖယ်သည်။',
    ),
    b(
      'In the demo build permissions are simulated. With the API the server enforces them, and the screens hide what your role cannot use.',
      'Demo Build တွင် Permission သည် နမူနာသာ။ API ဖြင့်သုံးလျှင် Server က အမှန်တကယ်ကန့်သတ်ပြီး သင့် Role မသုံးနိုင်သည့်အရာများကို Screen များက ဖျောက်ထားသည်။',
    ),
  ],
};
