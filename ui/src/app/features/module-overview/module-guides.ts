import { OTHER_GUIDES } from './module-guides-more';

/** A piece of text in both languages; Burmese falls back to English when missing. */
export interface Bilingual {
  readonly en: string;
  readonly my?: string;
}

/** One step of the guide: what to do, where (a page of the module) and the detail. */
export interface GuideStep {
  readonly title: Bilingual;
  readonly text: Bilingual;
  /** The page the step happens on; shown as an "Open" link. */
  readonly route?: string;
  readonly routeLabel?: string;
}

/** A group of steps: a job someone does in the module (set it up, request leave, approve...). */
export interface GuideSection {
  readonly title: Bilingual;
  /** Who does this part (shown as a small tag). */
  readonly who: Bilingual;
  readonly steps: readonly GuideStep[];
}

export interface ModuleGuide {
  readonly intro: Bilingual;
  readonly sections: readonly GuideSection[];
  readonly tips?: readonly Bilingual[];
}

/** Step-by-step user guides, by module id. A module without an entry shows no guide button. */
export const MODULE_GUIDES: Readonly<Record<string, ModuleGuide>> = {
  ...OTHER_GUIDES,
  leave: {
    intro: {
      en: 'Leave Management works in three stages: HR sets up the rules once, employees ask for leave, and approvers decide. Balances and the calendar then update by themselves.',
      my: 'Leave Management မှာ အဆင့်သုံးဆင့်ရှိပါတယ် - HR က စည်းမျဉ်းတွေကို တစ်ကြိမ် သတ်မှတ်၊ ဝန်ထမ်းတွေက ခွင့်တောင်း၊ အတည်ပြုသူက ဆုံးဖြတ်။ ထို့နောက် ခွင့်လက်ကျန်နဲ့ calendar က အလိုအလျောက် ပြောင်းလဲသွားပါတယ်။',
    },
    sections: [
      {
        title: { en: '1. Set up the rules', my: '၁။ စည်းမျဉ်းများ သတ်မှတ်ခြင်း' },
        who: { en: 'HR administrator · once a year', my: 'HR စီမံခန့်ခွဲသူ · တစ်နှစ်တစ်ကြိမ်' },
        steps: [
          {
            title: { en: 'Create the leave types', my: 'ခွင့်အမျိုးအစားများ ဖန်တီးပါ' },
            text: {
              en: 'Add each kind of leave (Annual, Casual, Medical...). Choose if it is paid, if a document is needed, the longest single request, whether unused days carry forward, and who may take it (everyone, women only, men only).',
              my: 'ခွင့်အမျိုးအစားတစ်ခုချင်းစီ (နှစ်ပတ်လည်၊ ကျပန်း၊ ဆေးခွင့် စသည်) ကို ထည့်ပါ။ လစာရ/မရ၊ စာရွက်စာတမ်းလိုမလို၊ တစ်ကြိမ်တောင်းလို့ရတဲ့ အများဆုံးရက်၊ ကျန်ရက်ကို နောက်နှစ်သို့ ပို့မပို့၊ ဘယ်သူယူခွင့်ရှိလဲ ဆိုတာတွေကို ရွေးပါ။',
            },
            route: '/leave/types',
            routeLabel: 'Leave Types',
          },
          {
            title: { en: 'Create the leave policies', my: 'ခွင့်မူဝါဒများ ဖန်တီးပါ' },
            text: {
              en: 'A policy says how many days a group gets each year. Start with one policy for all staff, then add policies for a job grade or employment type that differ. Pick "Upfront" (all days on 1 January) or "Monthly" (earned month by month), and a minimum service length if needed. The most specific matching policy wins for each employee.',
              my: 'မူဝါဒတစ်ခုက အုပ်စုတစ်ခုအတွက် တစ်နှစ်ကို ရက်ဘယ်လောက်ရမလဲ ဆိုတာ သတ်မှတ်ပါတယ်။ ဝန်ထမ်းအားလုံးအတွက် မူဝါဒတစ်ခုနဲ့ စပြီး၊ ရာထူးအဆင့် သို့မဟုတ် အလုပ်အကိုင်အမျိုးအစားအလိုက် ကွဲပြားတာတွေကို ထပ်ထည့်ပါ။ "Upfront" (ဇန်နဝါရီ ၁ ရက်မှာ အကုန်ရ) သို့မဟုတ် "Monthly" (လစဉ်စုဆောင်း) ကို ရွေးပါ။ ဝန်ထမ်းတစ်ယောက်ချင်းစီအတွက် အတိအကျဆုံး ကိုက်ညီတဲ့ မူဝါဒကို အသုံးပြုပါတယ်။',
            },
            route: '/leave/policies',
            routeLabel: 'Leave Policies',
          },
          {
            title: { en: 'Check the balances', my: 'ခွင့်လက်ကျန်များ စစ်ပါ' },
            text: {
              en: 'Open Leave Balances and confirm each employee shows the days you expect. If not, review the policy that applies to them.',
              my: 'Leave Balances ကိုဖွင့်ပြီး ဝန်ထမ်းတိုင်းမှာ မျှော်လင့်ထားတဲ့ ရက်အရေအတွက် ပြနေသလား စစ်ပါ။ မမှန်ရင် သက်ဆိုင်တဲ့ မူဝါဒကို ပြန်စစ်ပါ။',
            },
            route: '/leave/balances',
            routeLabel: 'Leave Balances',
          },
        ],
      },
      {
        title: { en: '2. Ask for leave', my: '၂။ ခွင့်တောင်းခြင်း' },
        who: { en: 'Employee, or HR on their behalf', my: 'ဝန်ထမ်း သို့မဟုတ် ကိုယ်စား HR' },
        steps: [
          {
            title: { en: 'Apply leave', my: 'ခွင့်လျှောက်ပါ' },
            text: {
              en: 'Press "Apply leave", choose the leave type and the dates (or a half day, morning or afternoon), add a reason and attach a document if the type asks for one. The form shows the days you will use and the days you have left.',
              my: '"Apply leave" ကိုနှိပ်ပြီး ခွင့်အမျိုးအစားနဲ့ ရက်စွဲ (သို့မဟုတ် မနက်/ညနေ တစ်ဝက်) ကို ရွေးပါ။ အကြောင်းရင်းရေးပြီး လိုအပ်ရင် စာရွက်စာတမ်း တွဲပါ။ ဖောင်မှာ သုံးမယ့်ရက်နဲ့ ကျန်ရက်ကို ပြပေးပါတယ်။',
            },
            route: '/leave/applications',
            routeLabel: 'Leave Applications',
          },
          {
            title: { en: 'Follow the request', my: 'တောင်းဆိုမှုကို ခြေရာခံပါ' },
            text: {
              en: 'A new request is "Waiting" until an approver decides. It then becomes Approved or Rejected. While it is still Waiting, or Approved and not yet started, you can cancel it and the days return to your balance.',
              my: 'တောင်းဆိုမှုအသစ်က အတည်ပြုသူ မဆုံးဖြတ်မချင်း "Waiting" ဖြစ်နေပါမယ်။ ထို့နောက် Approved သို့မဟုတ် Rejected ဖြစ်သွားပါမယ်။ Waiting ဖြစ်နေတုန်း သို့မဟုတ် Approved ဖြစ်ပြီး မစသေးခင် ပယ်ဖျက်နိုင်ပြီး ရက်တွေ လက်ကျန်ထဲ ပြန်ဝင်ပါတယ်။',
            },
            route: '/leave/applications',
            routeLabel: 'Leave Applications',
          },
        ],
      },
      {
        title: { en: '3. Decide on requests', my: '၃။ တောင်းဆိုမှုများကို ဆုံးဖြတ်ခြင်း' },
        who: { en: 'Approver · manager or HR', my: 'အတည်ပြုသူ · မန်နေဂျာ သို့မဟုတ် HR' },
        steps: [
          {
            title: {
              en: 'Review the waiting requests',
              my: 'စောင့်ဆိုင်းနေသော တောင်းဆိုမှုများကို ကြည့်ပါ',
            },
            text: {
              en: "Leave Approvals lists the requests waiting for you. Open one to see the days, the employee's balance and who else in the team is away on those dates.",
              my: 'Leave Approvals မှာ သင့်ဆုံးဖြတ်ချက်စောင့်နေတဲ့ တောင်းဆိုမှုတွေကို ပြပါတယ်။ တစ်ခုကိုဖွင့်ပြီး ရက်အရေအတွက်၊ ဝန်ထမ်းရဲ့ လက်ကျန်နဲ့ အဲဒီရက်တွေမှာ အဖွဲ့ထဲက ဘယ်သူတွေ ခွင့်ယူထားလဲ ဆိုတာ ကြည့်နိုင်ပါတယ်။',
            },
            route: '/leave/approvals',
            routeLabel: 'Leave Approvals',
          },
          {
            title: { en: 'Approve or reject', my: 'အတည်ပြု သို့မဟုတ် ပယ်ချပါ' },
            text: {
              en: 'Approve to take the days from the balance and show the leave on the calendar. Rejecting needs remarks, so the employee knows why.',
              my: 'အတည်ပြုရင် ရက်တွေကို လက်ကျန်ကနေ နုတ်ပြီး calendar မှာ ပြပါမယ်။ ပယ်ချရင် ဝန်ထမ်းက အကြောင်းသိနိုင်ဖို့ မှတ်ချက်ရေးရပါမယ်။',
            },
            route: '/leave/approvals',
            routeLabel: 'Leave Approvals',
          },
        ],
      },
      {
        title: { en: '4. Track and plan', my: '၄။ ခြေရာခံခြင်းနှင့် စီမံကိန်းချခြင်း' },
        who: { en: 'Everyone', my: 'လူတိုင်း' },
        steps: [
          {
            title: { en: 'See who is away', my: 'ဘယ်သူ ခွင့်ယူထားလဲ ကြည့်ပါ' },
            text: {
              en: 'The Leave Calendar shows approved and waiting leave day by day, colour coded by leave type. Use it before you plan a busy week.',
              my: 'Leave Calendar မှာ အတည်ပြုပြီးနဲ့ စောင့်ဆိုင်းနေတဲ့ ခွင့်တွေကို ရက်အလိုက် ခွင့်အမျိုးအစားအရောင်နဲ့ ပြပါတယ်။ အလုပ်များမယ့်အပတ်ကို မစီစဉ်ခင် ကြည့်ပါ။',
            },
            route: '/leave/calendar',
            routeLabel: 'Leave Calendar',
          },
          {
            title: { en: 'Check days taken and left', my: 'သုံးပြီးရက်နဲ့ ကျန်ရက်ကို စစ်ပါ' },
            text: {
              en: 'Leave Balances shows, for each employee and leave type, the days entitled, taken and left. Open a row for the detail and to apply leave for that person.',
              my: 'Leave Balances မှာ ဝန်ထမ်းနဲ့ ခွင့်အမျိုးအစားတစ်ခုချင်းစီရဲ့ ရထားတဲ့ရက်၊ သုံးပြီးရက်၊ ကျန်ရက်ကို ပြပါတယ်။ အတန်းတစ်ခုကိုဖွင့်ပြီး အသေးစိတ်ကြည့်နိုင်သလို ထိုသူအတွက် ခွင့်လျှောက်ပေးနိုင်ပါတယ်။',
            },
            route: '/leave/balances',
            routeLabel: 'Leave Balances',
          },
        ],
      },
    ],
    tips: [
      {
        en: 'Set up leave types first, then policies. A policy needs a leave type to exist.',
        my: 'ခွင့်အမျိုးအစားကို အရင်သတ်မှတ်ပြီးမှ မူဝါဒကို သတ်မှတ်ပါ။ မူဝါဒတစ်ခုအတွက် ခွင့်အမျိုးအစား ရှိနေရပါမယ်။',
      },
      {
        en: 'On the overview, press "/" to jump to the "Search menu..." box and find a page quickly.',
        my: 'Overview စာမျက်နှာမှာ "/" ကိုနှိပ်ရင် အပေါ်ဆုံးက "Search menu..." box ထဲကို တန်းရောက်ပြီး စာမျက်နှာတွေကို အမြန်ရှာနိုင်ပါတယ်။ (Guide ဖွင့်ထားရင် "Overview သို့ ပြန်သွားမည်" ကို အရင်နှိပ်ပါ။)',
      },
      {
        en: 'You only see the pages your role allows. Ask an administrator if one is missing.',
        my: 'သင့်အခန်းကဏ္ဍက ခွင့်ပြုတဲ့ စာမျက်နှာတွေကိုသာ မြင်ရပါမယ်။ မတွေ့ရင် စီမံခန့်ခွဲသူကို မေးပါ။',
      },
    ],
  },
};
