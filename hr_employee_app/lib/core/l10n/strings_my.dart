/// English to Myanmar. A text that is not here is shown in English. The terms
/// follow the web portal's guides (Check-in, Shift, Approve stay in English
/// where the portal keeps them).
const Map<String, String> stringsMy = <String, String>{
  // Navigation and menu
  'Home': 'ပင်မ',
  'Attendance': 'တက်ရောက်မှု',
  'Leave': 'ခွင့်',
  'Payslip': 'လစာဖြတ်ပိုင်း',
  'Profile': 'ကိုယ်ရေး',
  'Apply leave': 'ခွင့်တင်ရန်',
  'My leave': 'ကျွန်ုပ်၏ခွင့်',
  'My KPIs': 'ကျွန်ုပ်၏ KPI',
  'My grievances': 'ကျွန်ုပ်၏တိုင်ကြားချက်',
  'My documents': 'ကျွန်ုပ်၏စာရွက်စာတမ်း',
  'My fines': 'ကျွန်ုပ်၏ဒဏ်ငွေ',
  'My team': 'ကျွန်ုပ်၏အဖွဲ့',
  'Requests': 'တောင်းဆိုချက်များ',
  'Schedule and holidays': 'အလုပ်ချိန်နှင့် အားလပ်ရက်',
  'Services': 'ဝန်ဆောင်မှုများ',
  'Pay and requests': 'လစာနှင့် တောင်းဆိုချက်များ',
  'My work': 'ကျွန်ုပ်၏အလုပ်',
  'Company': 'ကုမ္ပဏီ',
  'Documents': 'စာရွက်စာတမ်း',
  'Fines': 'ဒဏ်ငွေ',
  'KPIs': 'KPI',
  'Grievances': 'တိုင်ကြားချက်',
  'Requests, schedule, documents and more':
      'တောင်းဆိုချက်၊ အလုပ်ချိန်၊ စာရွက်စာတမ်း နှင့် အခြား',
  'Change password': 'စကားဝှက်ပြောင်းရန်',
  'Sign out': 'ထွက်ရန်',
  'Language': 'ဘာသာစကား',
  'App lock': 'App သော့ခတ်ရန်',
  'On': 'ဖွင့်',
  'Off': 'ပိတ်',
  'Appearance': 'အသွင်အပြင်',
  'Light': 'အလင်း',
  'Dark': 'အမှောင်',

  // Common
  'Cancel': 'မလုပ်တော့ပါ',
  'Submit': 'တင်ရန်',
  'Reason': 'အကြောင်းပြချက်',
  'Date': 'ရက်စွဲ',
  'Choose': 'ရွေးရန်',
  'Optional': 'မဖြစ်မနေမဟုတ်',
  'Try again': 'ထပ်စမ်းရန်',
  'Pending': 'စောင့်ဆိုင်းဆဲ',
  'Approved': 'ခွင့်ပြုပြီး',
  'Rejected': 'ပယ်ချပြီး',
  'Submitted': 'တင်ပြီး',
  'Close': 'ပိတ်ရန်',

  // Check-in
  'Not recorded': 'မမှတ်တမ်းတင်နိုင်ပါ',
  'Open settings': 'Settings ဖွင့်ရန်',
  'Turn on location': 'Location ဖွင့်ရန်',
  'Check in at your work site': 'သင့်အလုပ်နေရာတွင် Check-in လုပ်ပါ',
  'No attendance yet today': 'ယနေ့ တက်ရောက်မှု မှတ်တမ်း မရှိသေးပါ',
  'Check in when you reach your work site to start the day.':
      'အလုပ်နေရာ ရောက်လျှင် Check-in လုပ်၍ ယနေ့ကို စတင်ပါ။',
  'Your location is recorded when you check in or out':
      'Check-in / Check-out လုပ်သည့်အခါ သင့်တည်နေရာကို မှတ်တမ်းတင်ပါသည်',
  'Within {0} m of {1}': '{1} မှ {0} မီတာအတွင်း',

  // Requests
  'Corrections': 'တက်ရောက်မှုပြင်ရန်',
  'Overtime': 'အချိန်ပို (OT)',
  'Ask for a correction': 'ပြင်ဆင်ရန် တောင်းဆိုမည်',
  'Request overtime': 'OT တောင်းဆိုမည်',
  'Correct check-in': 'မှန်ကန်သော Check-in',
  'Correct check-out': 'မှန်ကန်သော Check-out',
  'Start time': 'စချိန်',
  'End time': 'ပြီးချိန်',
  'No requests yet': 'တောင်းဆိုချက် မရှိသေးပါ',
  'A correction needs an attendance record on that day.':
      'ထိုနေ့တွင် တက်ရောက်မှုမှတ်တမ်း ရှိရပါမည်။',
  'Choose a date.': 'ရက်စွဲရွေးပါ။',
  'Choose at least one time.': 'အချိန် အနည်းဆုံးတစ်ခု ရွေးပါ။',
  'Choose both times.': 'အချိန်နှစ်ခုလုံး ရွေးပါ။',
  'Give a reason.': 'အကြောင်းပြချက် ရေးပါ။',
  'Request sent.': 'တောင်းဆိုချက် ပို့ပြီးပါပြီ။',
  'Decided by {0}': '{0} က ဆုံးဖြတ်သည်',
  'In {0}': 'ဝင် {0}',
  'Out {0}': 'ထွက် {0}',

  // Schedule
  'Schedule': 'အလုပ်ချိန်',
  'Holidays': 'အားလပ်ရက်များ',
  'This week': 'ယခုအပတ်',
  'Previous week': 'ယခင်အပတ်',
  'Next week': 'နောက်အပတ်',
  'No schedule for this week': 'ဤအပတ်အတွက် အလုပ်ချိန် မရှိပါ',
  'No holidays this year': 'ယခုနှစ်တွင် အားလပ်ရက် မရှိပါ',

  // Documents
  'No documents': 'စာရွက်စာတမ်း မရှိပါ',
  'HR keeps the details here, not the files.':
      'HR က အချက်အလက်များကိုသာ ဤနေရာတွင် ထားရှိသည် (ဖိုင်မပါ)။',
  'Expires {0}': '{0} တွင် သက်တမ်းကုန်မည်',
  'Expired {0}': '{0} တွင် သက်တမ်းကုန်ပြီး',

  // Team
  'Waiting for you': 'သင့်ကို စောင့်နေသည်',
  'Leave requests': 'ခွင့်တောင်းဆိုချက်',
  'Attendance corrections': 'တက်ရောက်မှု ပြင်ဆင်ချက်',
  'Overtime requests': 'OT တောင်းဆိုချက်',
  'KPI reviews': 'KPI သုံးသပ်ရန်',
  'Team attendance': 'အဖွဲ့ တက်ရောက်မှု',
  'Team leave': 'အဖွဲ့ ခွင့်များ',
  'Nothing is waiting': 'စောင့်နေသည်များ မရှိပါ',
  'Approve': 'ခွင့်ပြုရန်',
  'Reject': 'ပယ်ချရန်',
  'Return': 'ပြန်ပို့ရန်',
  'Start review': 'သုံးသပ်မှု စရန်',
  'Approve this request?': 'ဤတောင်းဆိုချက်ကို ခွင့်ပြုမလား။',
  'Reject this request?': 'ဤတောင်းဆိုချက်ကို ပယ်ချမလား။',
  'Remarks': 'မှတ်ချက်',
  'A reason is required.': 'အကြောင်းပြချက် လိုအပ်ပါသည်။',
  'Approved.': 'ခွင့်ပြုပြီးပါပြီ။',
  'Rejected.': 'ပယ်ချပြီးပါပြီ။',
  'Done.': 'ပြီးပါပြီ။',
  'No direct reports': 'လက်အောက်ဝန်ထမ်း မရှိပါ',
  'No record': 'မှတ်တမ်းမရှိ',
  'On Leave': 'ခွင့်ယူ',
  'Present': 'တက်ရောက်',
  'Late': 'နောက်ကျ',
  'Absent': 'ပျက်ကွက်',
  'No leave in this month': 'ဤလတွင် ခွင့် မရှိပါ',
  'Your rating (1 to 5)': 'သင့်အဆင့်သတ်မှတ်ချက် (၁ မှ ၅)',
  'Your comment': 'သင့်မှတ်ချက်',
  'Enter a rating from 1 to 5.': '၁ မှ ၅ အတွင်း ထည့်ပါ။',

  // Grievance files
  'Add a file': 'ဖိုင်ထည့်ရန်',
  'Your file was added.': 'ဖိုင်ထည့်ပြီးပါပြီ။',

  // Announcements
  'Announcements': 'ကြေညာချက်များ',
  'Announcement': 'ကြေညာချက်',
  'What HR has told you': 'HR မှ အသိပေးချက်များ',
  'No announcements': 'ကြေညာချက် မရှိပါ',
  'Announcements from HR appear here.': 'HR ၏ ကြေညာချက်များ ဤနေရာတွင် ပေါ်မည်။',
  'New': 'အသစ်',
  'Pinned': 'ထိပ်တွင်ထားသည်',
  'Please confirm': 'အတည်ပြုပေးပါ',
  'HR asks you to confirm that you have read this.':
      'ဤကြေညာချက်ကို ဖတ်ပြီးကြောင်း အတည်ပြုရန် HR က တောင်းဆိုထားသည်။',
  'I have read it': 'ဖတ်ပြီးပါပြီ',
  'You confirmed it on {0}.': '{0} တွင် အတည်ပြုခဲ့သည်။',
  'Thank you. Your confirmation was recorded.':
      'ကျေးဇူးတင်ပါသည်။ အတည်ပြုချက်ကို မှတ်တမ်းတင်ပြီးပါပြီ။',
  'No app on this device can open this file.':
      'ဤဖိုင်ကို ဖွင့်နိုင်သော App မရှိပါ။',
  'Read announcement': 'ကြေညာချက် ဖတ်ရန်',
  'See all': 'အားလုံးကြည့်ရန်',
  'General': 'အထွေထွေ',
  'Policy': 'မူဝါဒ',
  'Event': 'ပွဲ',
  'Holiday': 'အားလပ်ရက်',
  'Safety': 'ဘေးကင်းရေး',
  'Important': 'အရေးကြီး',
  'Urgent': 'အရေးပေါ်',

  // Fines
  'Payroll deducts approved fines': 'ခွင့်ပြုပြီးသော ဒဏ်ငွေကို လစာမှ နုတ်သည်',
  'No fines': 'ဒဏ်ငွေ မရှိပါ',
  'Fines appear here when HR adds one.':
      'HR က ဒဏ်ငွေ ထည့်လျှင် ဤနေရာတွင် ပေါ်မည်။',
  'Waiting for approval': 'ခွင့်ပြုရန် စောင့်ဆိုင်းဆဲ',
  'Still to deduct': 'နုတ်ရန် ကျန်ငွေ',
  'Deducted so far': 'နုတ်ပြီးငွေ',
  'Is a late day wrong? Ask for a correction before the fine is approved.':
      'နောက်ကျသည့်ရက် မှားနေပါသလား။ ဒဏ်ငွေ ခွင့်မပြုမီ ပြင်ဆင်ရန် '
      'တောင်းဆိုပါ။',
  '{0} min late': '{0} မိနစ် နောက်ကျ',
  'Deducted {0}, still to deduct {1}': '{0} နုတ်ပြီး၊ {1} ကျန်',
  'In payroll': 'လစာစာရင်းတွင်',
  'Deducted': 'နုတ်ပြီး',
  'Waived': 'ကင်းလွတ်ခွင့်ပြု',

  // KPI
  'Score history': 'အမှတ် မှတ်တမ်း',

  // Settings
  'Ask for fingerprint, face or the device PIN when the app opens':
      'App ဖွင့်သည့်အခါ လက်ဗွေ၊ မျက်နှာ သို့ ဖုန်း PIN မေးမည်',
  'This device has no screen lock set up.':
      'ဤဖုန်းတွင် screen lock သတ်မှတ်မထားပါ။',
  'The app is locked': 'App ကို သော့ခတ်ထားသည်',
  'Unlock': 'ဖွင့်ရန်',
  'Offline. Showing what was saved earlier.':
      'အင်တာနက်မရှိပါ။ ယခင်သိမ်းထားသည်ကို ပြထားသည်။',
};
