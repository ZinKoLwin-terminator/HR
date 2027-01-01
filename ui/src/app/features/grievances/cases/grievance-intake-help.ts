import { HelpItem } from '../../../shared/components/help-drawer/help-drawer.component';

/** Help drawer of the Record grievance screen (English and Burmese), one entry per field. */
export const GRIEVANCE_INTAKE_HELP_INTRO =
  'Use this screen when an employee raised a grievance with HR in person, by phone, email or letter and HR files it for them. The grievance is submitted at once, always under the employee’s name (never anonymous), with that employee as its submitter. The employee sees it under My Grievances with a note that HR recorded it and how it was received, and is notified. Files are added from the case after it is recorded.';

export const GRIEVANCE_INTAKE_HELP_INTRO_MY =
  'ဝန်ထမ်းတစ်ယောက်က HR ကို ကိုယ်တိုင်၊ ဖုန်း၊ အီးမေးလ် သို့မဟုတ် စာနဲ့ တိုင်ကြားထားပြီး HR က သူ့ကိုယ်စား မှတ်တမ်းတင်ရတဲ့အခါ ဒီစာမျက်နှာကို သုံးပါတယ်။ Grievance ကို ချက်ချင်း Submit လုပ်ပြီးသားဖြစ်စေပြီး ဝန်ထမ်းရဲ့ အမည်နဲ့ပဲ (Anonymous မဖြစ်စေရ) ဝန်ထမ်းကို တိုင်ကြားသူအဖြစ် မှတ်ပါတယ်။ ဝန်ထမ်းက သူ့ရဲ့ My Grievances မှာ "HR က မှတ်တမ်းတင်ပေးတယ်၊ ဘယ်လိုလက်ခံရရှိတယ်" ဆိုတဲ့ မှတ်ချက်နဲ့အတူ မြင်ရပြီး အကြောင်းကြားစာလည်း ရပါတယ်။ ဖိုင်တွေကို Case မှတ်တမ်းတင်ပြီးမှ Case ထဲကနေ ထည့်ရပါတယ်။';

export const GRIEVANCE_INTAKE_HELP_ITEMS: HelpItem[] = [
  {
    label: 'Employee',
    required: true,
    text: 'The employee who raised the grievance. Type at least 2 characters of their name or employee code and choose them from the list (typed text alone is not accepted). It must be a current employee, and not yourself. Their company, branch, department and position are copied from their employee record onto the case when it is recorded.',
    textMy:
      'တိုင်ကြားတဲ့ ဝန်ထမ်းပါ။ အမည် သို့မဟုတ် ဝန်ထမ်းကုဒ် အနည်းဆုံး စာလုံး ၂ လုံးရိုက်ပြီး စာရင်းထဲက ရွေးပါ (စာရိုက်ရုံနဲ့ လက်မခံပါ)။ လက်ရှိ ဝန်ထမ်းဖြစ်ရမယ်၊ ကိုယ်တိုင်ကိုယ်ကို မရွေးရပါ။ မှတ်တမ်းတင်ချိန်မှာ သူ့ရဲ့ ကုမ္ပဏီ၊ ဌာနခွဲ၊ ဌာန၊ ရာထူးကို ဝန်ထမ်း record ကနေ Case ပေါ် ကူးယူပါတယ်။',
  },
  {
    label: 'How it was received',
    required: true,
    text: 'How the employee gave HR the grievance: In person, Phone, Email, Letter or Other. It is kept in the case history and the employee sees it in the note that HR recorded the grievance for them.',
    textMy:
      'ဝန်ထမ်းက HR ကို ဘယ်လိုတိုင်ကြားခဲ့လဲ: ကိုယ်တိုင် (In person)၊ ဖုန်း၊ အီးမေးလ်၊ စာ၊ တခြား။ Case history မှာ သိမ်းထားပြီး "HR က မှတ်တမ်းတင်ပေးတယ်" ဆိုတဲ့ မှတ်ချက်ထဲမှာ ဝန်ထမ်းက မြင်ရပါတယ်။',
  },
  {
    label: 'Category',
    required: true,
    text: 'The kind of grievance, chosen from the active categories (its description appears under the box). The category sets the default number of days HR has to resolve the case. A grievance recorded here is always under the employee’s name, even when the category allows anonymous reports.',
    textMy:
      'Grievance အမျိုးအစားကို Active category တွေထဲက ရွေးပါ (ရှင်းလင်းချက်က အကွက်အောက်မှာ ပေါ်ပါတယ်)။ Category အလိုက် HR ဖြေရှင်းရမယ့် ပုံမှန်ရက်အရေအတွက် သတ်မှတ်ထားပါတယ်။ ဒီနေရာကနေ မှတ်တမ်းတင်တဲ့ Grievance က Category က Anonymous ခွင့်ပြုထားရင်တောင် ဝန်ထမ်းအမည်နဲ့ပဲ အမြဲဖြစ်ပါတယ်။',
  },
  {
    label: 'Subject',
    required: true,
    text: 'A short title for the case, 5 to 200 characters. It appears in the case list and in searches.',
    textMy:
      'Case အတွက် ခေါင်းစဉ်တိုတိုပါ၊ စာလုံး ၅ လုံးမှ ၂၀၀ အတွင်း။ Case စာရင်းနဲ့ ရှာဖွေရာမှာ ပေါ်ပါတယ်။',
  },
  {
    label: 'Description',
    required: true,
    text: 'The employee’s own account: what happened, when and where, and who was involved. Write it as the employee told it, 20 to 4000 characters.',
    textMy:
      'ဝန်ထမ်းရဲ့ ကိုယ်ပိုင် ပြောကြားချက်ပါ။ ဘာဖြစ်ခဲ့လဲ၊ ဘယ်တုန်းက ဘယ်မှာလဲ၊ ဘယ်သူတွေ ပါဝင်လဲ။ ဝန်ထမ်းပြောသလို ရေးပါ၊ စာလုံး ၂၀ မှ ၄၀၀၀ အတွင်း။',
  },
  {
    label: 'Incident date',
    required: false,
    text: 'The day it happened, if known. It cannot be after today.',
    textMy: 'ဖြစ်ခဲ့တဲ့ ရက်စွဲ (သိရင်)။ ဒီနေ့ထက် နောက်ကျတဲ့ရက် မရပါ။',
  },
  {
    label: 'Location',
    required: false,
    text: 'Where it happened, up to 200 characters (for example a branch, an office or a site).',
    textMy: 'ဖြစ်ပွားတဲ့ နေရာ (စာလုံး ၂၀၀ အထိ)၊ ဥပမာ ဌာနခွဲ၊ ရုံး၊ လုပ်ငန်းခွင်။',
  },
  {
    label: 'Person involved',
    required: false,
    text: 'The person the grievance is about, as a name or a role (for example “my line manager”), up to 200 characters. It is plain text and is not linked to an employee record.',
    textMy:
      'တိုင်ကြားခံရသူကို အမည် သို့မဟုတ် ရာထူးနဲ့ ရေးပါ (ဥပမာ "ကျွန်တော့် လိုင်းမန်နေဂျာ")၊ စာလုံး ၂၀၀ အထိ။ စာသားသက်သက်ပဲဖြစ်ပြီး ဝန်ထမ်း record နဲ့ မချိတ်ပါ။',
  },
  {
    label: 'Department involved',
    required: false,
    text: 'The department the grievance concerns, chosen from the active departments. Leave it as None if no department is involved.',
    textMy: 'Grievance နဲ့ သက်ဆိုင်တဲ့ ဌာနကို Active ဌာနတွေထဲက ရွေးပါ။ ဌာနမပါရင် None ထားပါ။',
  },
  {
    label: 'Declaration',
    required: true,
    text: 'You confirm that this is the employee’s own account, given to HR, and that the employee agreed HR records it as their grievance. The case cannot be recorded without it.',
    textMy:
      'ဒါက ဝန်ထမ်းရဲ့ ကိုယ်ပိုင်ပြောကြားချက်ဖြစ်ပြီး HR ကို ပေးထားတာ၊ ဝန်ထမ်းက HR မှတ်တမ်းတင်တာကို သဘောတူတယ်လို့ အတည်ပြုရပါမယ်။ ဒါမရှိရင် Case ကို မှတ်တမ်းမတင်နိုင်ပါ။',
  },
];
