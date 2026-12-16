import { Bilingual, GuideBlock } from './module-guide';

/** Same text in both languages (names, statuses, codes). */
const same = (text: string): Bilingual => ({ en: text, my: text });

/** Long-form Attendance walkthrough: setup, daily records, status rules, overtime and corrections. */
export const ATTENDANCE_GUIDE: readonly GuideBlock[] = [
  {
    type: 'heading',
    text: { en: 'How attendance works', my: 'Attendance အလုပ်လုပ်ပုံ' },
  },
  {
    type: 'paragraph',
    text: {
      en: 'Set up shifts once and assign them to employees. After that the system builds each day’s record from the punches, the shift rules, holidays and approved leave.',
      my: 'Shift ကို တစ်ကြိမ်သတ်မှတ်ပြီး ဝန်ထမ်းများကို ခွဲပေးပါ။ ပြီးရင် Punch၊ Shift စည်းမျဉ်း၊ အားလပ်ရက်နှင့် ခွင့်ပြုပြီးခွင့်တို့မှ နေ့စဉ်မှတ်တမ်းကို စနစ်က ဖန်တီးပေးပါတယ်။',
    },
  },
  {
    type: 'flow',
    steps: [
      { en: '① Shift Management', my: '① Shift Management' },
      { en: '② Shift Assignment', my: '② Shift Assignment' },
      { en: '③ Check In / Out', my: '③ Check In / Out' },
      { en: '④ Records & Late/Early', my: '④ Records နှင့် Late/Early' },
      { en: '⑤ Overtime / Adjustments', my: '⑤ Overtime / Adjustments' },
    ],
  },

  // ───────────── Setup ─────────────
  {
    type: 'heading',
    text: { en: 'Setup', my: 'Setup လုပ်ပုံ' },
  },
  {
    type: 'heading',
    text: { en: '① Shift Management', my: '① Shift Management (Shift သတ်မှတ်)' },
  },
  {
    type: 'list',
    items: [
      {
        en: 'Define each shift: start and end time, break minutes, grace minutes, work days and whether it is a night shift.',
        my: 'Shift တစ်ခုချင်းစီကို သတ်မှတ်ပါ — စ/ဆုံးချိန်၊ အနားယူမိနစ်၊ Grace မိနစ်၊ အလုပ်ရက်များနှင့် ညဆိုင်းဟုတ်/မဟုတ်။',
      },
      {
        en: 'These settings drive the Late, Half Day and overtime calculations.',
        my: 'ဤ Setting များက Late၊ Half Day နှင့် OT တွက်ချက်မှုကို ဆုံးဖြတ်ပါတယ်။',
      },
      {
        en: 'An inactive shift cannot be newly assigned.',
        my: 'Inactive Shift ကို အသစ်မခွဲပေးနိုင်ပါ။',
      },
      {
        en: 'For shift work that rotates, build a rotation pattern under Rotation Patterns: steps of a shift or Off, each 1 to 90 days. On a rotation the cycle decides the working days (an Off step shows as Weekend); holidays still apply. The steps of a pattern in use cannot change: copy it.',
        my: 'အလှည့်ကျ Shift အတွက် Rotation Patterns တွင် Rotation Pattern တည်ဆောက်ပါ — Shift သို့မဟုတ် Off အဆင့်များ၊ တစ်ခုလျှင် ၁ ရက်မှ ၉၀ ရက်။ Rotation တွင် အလုပ်ရက်ကို စက်ဝန်းက ဆုံးဖြတ်သည် (Off အဆင့်ကို Weekend ဟုပြ)၊ အားလပ်ရက်များ ဆက်လက်သက်ရောက်သည်။ အသုံးပြုနေသော Pattern ၏ အဆင့်များကို မပြောင်းနိုင် — Copy လုပ်ပါ။',
      },
    ],
  },
  {
    type: 'heading',
    text: { en: '② Shift Assignment', my: '② Shift Assignment (Shift ခွဲပေး)' },
  },
  {
    type: 'list',
    items: [
      {
        en: 'Assign a shift to employees, one at a time or in bulk.',
        my: 'ဝန်ထမ်းများကို Shift ခွဲပေးပါ (တစ်ဦးချင်း သို့ အစုလိုက်)။',
      },
      {
        en: 'A change applies to future punches only; existing records keep their old shift.',
        my: 'ပြောင်းလဲမှုသည် အနာဂတ် Punch များအတွက်သာ — ရှိပြီးသားမှတ်တမ်းများသည် Shift အဟောင်းအတိုင်း ကျန်ပါတယ်။',
      },
      {
        en: 'Choose Shift or Rotation. A rotation also has a cycle start (empty: the start date), so different teams can run the same pattern in different phases.',
        my: 'Shift သို့မဟုတ် Rotation ကို ရွေးပါ။ Rotation တွင် Cycle start လည်းရှိသည် (ဗလာဆိုလျှင် စမည့်ရက်) — အဖွဲ့များသည် Pattern တစ်ခုတည်းကို အဆင့်မတူဘဲ လည်ပတ်နိုင်သည်။',
      },
      {
        en: 'Pick the day the new shift starts: today changes it at once; a later date (up to a year ahead) schedules the move, shown as “Moves to … on …” until that day begins.',
        my: 'Shift အသစ် စမည့်ရက်ကို ရွေးပါ — ယနေ့ဆိုလျှင် ချက်ချင်းပြောင်းသည်။ နောက်ရက် (တစ်နှစ်အတွင်း) ဆိုလျှင် ထိုရက်ရောက်သည်အထိ “Moves to … on …” ဟု ပြပြီး ထိုရက်စတွင် ပြောင်းပါတယ်။',
      },
    ],
  },

  // ───────────── Daily ─────────────
  {
    type: 'heading',
    text: { en: 'Daily use', my: 'နေ့စဉ်အသုံးပြုပုံ' },
  },
  {
    type: 'heading',
    text: { en: '③ Check In / Out', my: '③ Check In / Out' },
  },
  {
    type: 'list',
    items: [
      {
        en: 'Clock in and out (simulated). The system creates the day’s record from the employee’s shift.',
        my: 'အလုပ်ဝင်/ထွက် မှတ်တမ်း (နမူနာ)။ ဝန်ထမ်း၏ Shift အလိုက် ထိုနေ့ မှတ်တမ်းကို စနစ်က ဖန်တီးသည်။',
      },
      {
        en: 'Blocked on a day of approved leave. No double check-in, and check-out needs a check-in first.',
        my: 'ခွင့်ပြုပြီးနေ့တွင် မရ။ Check-in နှစ်ကြိမ်မရ၊ Check-out ရန် Check-in အရင်လို။',
      },
      {
        en: 'A punch on a weekend or holiday counts as Present, with a remark.',
        my: 'စနေ/တနင်္ဂနွေ/အားလပ်ရက်တွင် Punch လုပ်လျှင် မှတ်ချက်နှင့်အတူ Present ဖြစ်သည်။',
      },
    ],
  },
  {
    type: 'heading',
    text: {
      en: '④ Records, Dashboard and Late & Early',
      my: '④ Records၊ Dashboard နှင့် Late & Early',
    },
  },
  {
    type: 'list',
    items: [
      {
        en: 'Attendance Records: daily check-in/out, worked time, late and early minutes, and status.',
        my: 'Attendance Records — နေ့စဉ် ဝင်/ထွက်အချိန်၊ အလုပ်လုပ်ချိန်၊ နောက်ကျ/စောပြန်မိနစ်နှင့် Status။',
      },
      {
        en: 'Each check-in and check-out keeps its own source: Fingerprint, Face, Card, Mobile, Web, Manual (set by an approved adjustment) or Import. The table shows them under the times (for example Fingerprint → Mobile), and the Source filter keeps the records with either time from that source. No device or import is connected yet.',
        my: 'Check-in နှင့် Check-out တစ်ခုချင်းစီတွင် ကိုယ်ပိုင် Source ရှိသည် — Fingerprint၊ Face၊ Card၊ Mobile၊ Web၊ Manual (ခွင့်ပြုပြီး Adjustment က သတ်မှတ်) သို့မဟုတ် Import။ ဇယားတွင် အချိန်အောက်၌ ပြပြီး (ဥပမာ Fingerprint → Mobile) Source filter က အချိန်တစ်ခုခု ထို Source ဖြင့်ဖြစ်သော မှတ်တမ်းများကို ပြသည်။ Device နှင့် Import ကို မချိတ်ရသေးပါ။',
      },
      {
        en: 'Records opens on today and Late & Early on the last 14 days. The Period dropdown offers Today, Last 7 / 14 / 30 days, This month, Last month and Custom range, which opens a From – To calendar.',
        my: 'Records သည် ယနေ့ဖြင့်၊ Late & Early သည် နောက်ဆုံး ၁၄ ရက်ဖြင့် ဖွင့်သည်။ Period dropdown တွင် Today၊ Last 7 / 14 / 30 days၊ This month၊ Last month နှင့် Custom range ရှိပြီး Custom range က From – To ပြက္ခဒိန်ကို ဖွင့်သည်။',
      },
      {
        en: 'Dashboard: today’s present, late, on leave and absent counts with a department chart. On a weekend or holiday it shows the last working day.',
        my: 'Dashboard — ယနေ့ ရောက်သူ၊ နောက်ကျသူ၊ ခွင့်ယူသူ၊ ပျက်ကွက်သူနှင့် ဌာနအလိုက် Chart။ ပိတ်ရက်ဖြစ်လျှင် နောက်ဆုံးအလုပ်လုပ်သည့်နေ့ကို ပြသည်။',
      },
      {
        en: 'Late & Early: a filtered list of late arrivals and early departures so supervisors can follow up.',
        my: 'Late & Early — နောက်ကျ/စောစောပြန် ချွင်းချက်များကိုသာ စစ်ထုတ်ပြသည့်စာရင်း၊ Supervisor များ ဆက်လက်ဆောင်ရွက်ရန်။',
      },
      {
        en: 'Work Schedules: a read-only weekly grid built from shifts, holidays and leave. Change those to change the schedule.',
        my: 'Work Schedules — Shift၊ အားလပ်ရက်၊ ခွင့်မှ တည်ဆောက်သော ကြည့်ရုံသာ အပတ်စဉ် Grid။ ပြောင်းလိုလျှင် ထိုအရာများကို ပြင်ပါ။',
      },
    ],
  },

  // ───────────── Status rules ─────────────
  {
    type: 'heading',
    text: { en: 'How the status is decided', my: 'Status သတ်မှတ်ပုံ' },
  },
  {
    type: 'table',
    head: [
      { en: 'Status', my: 'Status' },
      { en: 'When', my: 'ဖြစ်သည့်အခါ' },
    ],
    rows: [
      [
        same('Present'),
        {
          en: 'Checked in on time (within start + grace).',
          my: 'အချိန်မီ ဝင်ခြင်း (စချိန် + Grace အတွင်း)။',
        },
      ],
      [
        same('Late'),
        {
          en: 'Checked in after shift start + grace. Late minutes are counted from the shift start.',
          my: 'Shift စချိန် + Grace ကျော်၍ ဝင်ခြင်း။ နောက်ကျမိနစ်ကို Shift စချိန်မှ ရေတွက်သည်။',
        },
      ],
      [
        same('Half Day'),
        {
          en: 'Worked less than 4 hours after the break (with a check-out).',
          my: 'အနားယူချိန်နုတ်ပြီး ၄ နာရီမပြည့်ခြင်း (Check-out ပါလျှင်)။',
        },
      ],
      [
        same('On Leave'),
        {
          en: 'The day is covered by approved leave.',
          my: 'ထိုနေ့သည် ခွင့်ပြုပြီးခွင့်ဖြင့် ဖုံးလွှမ်းနေခြင်း။',
        },
      ],
      [
        same('Absent'),
        {
          en: 'A working day with no check-in and no leave.',
          my: 'အလုပ်ရက်ဖြစ်ပြီး Check-in မရှိ၊ ခွင့်လည်းမရှိခြင်း။',
        },
      ],
    ],
  },
  {
    type: 'code',
    lines: [
      'Worked      = (check-out − check-in) − break      (night shifts roll into the next day)',
      'Early leave = minutes before the scheduled end',
      'Overtime    = minutes after the scheduled end, only if more than the overtime policy allows (30 by default)',
    ],
  },
  {
    type: 'paragraph',
    text: {
      en: 'Late and absent days change pay only through rules HR turns on: late fines (Fines → Attendance Policy) and, in Payroll, the absence deduction and the attendance bonus. Approved unpaid leave is always deducted.',
      my: 'နောက်ကျ/ပျက်ကွက်ရက်များသည် HR ဖွင့်ထားသော စည်းမျဉ်းများမှတစ်ဆင့်သာ လစာကို ပြောင်းသည် — Late fine (Fines → Attendance Policy) နှင့် Payroll ရှိ Absence deduction၊ Attendance bonus။ ခွင့်ပြုပြီး လစာမဲ့ခွင့်ကို အမြဲနုတ်သည်။',
    },
  },

  // ───────────── Overtime ─────────────
  {
    type: 'heading',
    text: { en: '⑤ Overtime', my: '⑤ Overtime (အချိန်ပို)' },
  },
  {
    type: 'steps',
    items: [
      {
        en: 'Request overtime for a date with start and end time. The overtime policy of the employee sets how short or long it may be (15 minutes to 12 hours unless it is stricter). It cannot overlap the shift or be in the future.',
        my: 'ရက်စွဲတစ်ခုအတွက် စ/ဆုံးအချိန်ဖြင့် OT တောင်းခံပါ။ အနည်းဆုံး/အများဆုံး ကြာချိန်ကို ဝန်ထမ်း၏ Overtime Policy က သတ်မှတ်သည် (မတင်းကျပ်ထားလျှင် ၁၅ မိနစ်မှ ၁၂ နာရီ)။ Shift နှင့် မထပ်ရ၊ အနာဂတ်မရ။',
      },
      {
        en: 'One request per employee per date.',
        my: 'ဝန်ထမ်း၊ ရက်စွဲတစ်ခုလျှင် တောင်းခံမှု တစ်ခုသာ။',
      },
      { en: 'Approve or reject it.', my: 'ခွင့်ပြု သို့ ပယ်ချပါ။' },
      {
        en: 'Only approved requests are paid in Payroll, at the rates of the overtime policy (Payroll → Overtime Policies).',
        my: 'ခွင့်ပြုပြီး တောင်းခံမှုများကိုသာ Payroll တွင် Overtime Policy ၏ နှုန်းဖြင့် ပေးသည် (Payroll → Overtime Policies)။',
      },
    ],
  },
  {
    type: 'paragraph',
    text: {
      en: 'Approve overtime before processing payroll. Overtime approved later is left out with a warning, or paid in the next payroll, as the overtime policy says; or return the payroll period to Draft and process again.',
      my: 'Payroll Process မလုပ်မီ OT ကို ခွင့်ပြုပါ။ နောက်မှခွင့်ပြုသော OT ကို Overtime Policy အတိုင်း သတိပေးချက်နှင့်ချန်ထားသည် သို့မဟုတ် နောက် Payroll တွင် ပေးသည်။ သို့မဟုတ် Period ကို Draft သို့ပြန်ပြီး ပြန် Process လုပ်ပါ။',
    },
  },

  // ───────────── Adjustments ─────────────
  {
    type: 'heading',
    text: { en: 'Adjustments (correcting a record)', my: 'Adjustments (မှတ်တမ်းပြင်ခြင်း)' },
  },
  {
    type: 'list',
    items: [
      {
        en: 'Ask to correct a wrong record (new check-in/out times or status) with a reason. The date cannot be in the future and must be within the employment period.',
        my: 'မှားယွင်းသောမှတ်တမ်းကို အကြောင်းပြချက်ဖြင့် ပြင်ရန်တောင်းဆိုပါ (အချိန်အသစ် သို့ Status)။ အနာဂတ်ရက်မရ၊ အလုပ်ခန့်ထားသည့်ကာလအတွင်း ဖြစ်ရမည်။',
      },
      {
        en: 'A day with no record (no punch at all) can be requested too: enter both times (they start from the shift). Approval creates the record. Not on a day of approved full-day leave.',
        my: 'မှတ်တမ်းမရှိသောရက် (Punch လုံးဝမရှိ) ကိုလည်း တောင်းဆိုနိုင်သည်- အချိန်နှစ်ခုလုံး ထည့်ပါ (Shift အချိန်ဖြင့် ကြိုဖြည့်ထားသည်)။ ခွင့်ပြုလျှင် မှတ်တမ်းအသစ် ဖန်တီးသည်။ တစ်ရက်လုံးခွင့် ခွင့်ပြုထားသောရက်တွင် မရ။',
      },
      {
        en: 'Today only, the check-out may be left empty (someone who forgot to check in and is still at work): “Still at work? Leave it empty: your check-out punch completes the day once this request is approved.” If it is approved on a later day, add the check-out with another adjustment.',
        my: 'ယနေ့အတွက်သာ Check-out ကို အလွတ်ထားနိုင်သည် (Check in မေ့ပြီး အလုပ်ခွင်တွင် ရှိနေဆဲသူ) — “Still at work? Leave it empty: your check-out punch completes the day once this request is approved.”။ နောက်ရက်မှ ခွင့်ပြုလျှင် Check-out ကို နောက်ထပ် Adjustment ဖြင့် ထည့်ပါ။',
      },
      {
        en: 'One Pending request per employee per date.',
        my: 'ဝန်ထမ်း၊ ရက်စွဲတစ်ခုလျှင် Pending တစ်ခုသာ။',
      },
      {
        en: 'When approved, the record is recalculated and marked Manual.',
        my: 'ခွင့်ပြုလျှင် မှတ်တမ်းကို ပြန်တွက်ပြီး Manual အဖြစ်မှတ်သည်။',
      },
      {
        en: 'Bulk adjustment (HR and managers with attendance:Approve; managers: their direct reports): one date and one pair of times for up to 200 employees. Only missing times are filled; employees who already have both times, are on approved leave, were not employed on the date or already have a pending request are skipped with the reason. The requests are created as Pending and need a decision. The check-out may be left empty for today only; employees who already checked in are then skipped.',
        my: 'Bulk adjustment (attendance:Approve ရှိသော HR နှင့် Manager များ၊ Manager များမှာ မိမိလက်အောက်ဝန်ထမ်းများသာ)- ရက်တစ်ရက်နှင့် အချိန်တစ်စုံကို ဝန်ထမ်း ၂၀၀ အထိ တစ်ပြိုင်နက်။ မရှိသေးသောအချိန်ကိုသာ ဖြည့်သည်၊ အချိန်နှစ်ခုလုံးရှိပြီးသူ၊ ခွင့်ယူထားသူ၊ ထိုရက်တွင် အလုပ်မခန့်ထားသူ သို့ Pending ရှိပြီးသူကို အကြောင်းပြချက်ဖြင့် ကျော်သည်။ တောင်းဆိုမှုများကို Pending အဖြစ် ဖန်တီးပြီး ဆုံးဖြတ်ချက် လိုအပ်သည်။ Check-out ကို ယနေ့အတွက်သာ အလွတ်ထားနိုင်ပြီး ထိုအခါ Check in လုပ်ပြီးသူများကို ကျော်သည်။',
      },
      {
        en: 'Tick requests on the list to approve or reject many at once; rejecting needs remarks.',
        my: 'စာရင်းတွင် တောင်းဆိုမှုများကို ရွေးပြီး တစ်ပြိုင်နက် ခွင့်ပြု/ပယ်ချနိုင်သည်၊ ပယ်ချလျှင် မှတ်ချက် လိုအပ်သည်။',
      },
    ],
  },

  // ───────────── Example ─────────────
  {
    type: 'heading',
    text: { en: 'Example', my: 'ဥပမာ' },
  },
  {
    type: 'paragraph',
    text: {
      en: 'Shift 09:00–18:00, break 60 min, grace 10 min:',
      my: 'Shift 09:00–18:00၊ အနားယူ ၆၀ မိနစ်၊ Grace ၁၀ မိနစ်:',
    },
  },
  {
    type: 'code',
    lines: [
      'In 09:05, out 18:00  →  Present   (within grace)',
      'In 09:30, out 18:00  →  Late 30 min',
      'In 09:00, out 12:30  →  Half Day  (3 h 30 m − 60 m break = 2 h 30 m, under 4 h)',
      'In 09:00, out 19:00  →  Present, overtime 60 min  (more than 30 after the end, the default policy)',
    ],
  },
  {
    type: 'note',
    text: {
      en: 'Payroll reads attendance only through approved overtime requests, approved leave and the rules that are on (absence deduction, attendance bonus, late fines). Fix wrong records through Adjustments before processing payroll.',
      my: 'Payroll သည် Attendance ကို ခွင့်ပြုပြီး OT တောင်းခံမှု၊ ခွင့်ပြုပြီးခွင့်နှင့် ဖွင့်ထားသော စည်းမျဉ်းများ (Absence deduction၊ Attendance bonus၊ Late fine) မှတစ်ဆင့်သာ ဖတ်သည်။ အမှားများကို Payroll Process မလုပ်မီ Adjustments ဖြင့် ပြင်ပါ။',
    },
  },
];
