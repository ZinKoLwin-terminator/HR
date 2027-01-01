import { GrievanceCategory } from '../../../core/models/grievance.models';
import { GrievanceCategoryDataService } from '../../../core/services/data/grievance-data.services';
import { CrudPageConfig } from '../../../shared/components/crud/crud.models';
import { STATUS_OPTIONS } from '../../organization/organization-lookups';

/**
 * Grievance categories (`grievance-management`): what an employee chooses when reporting, whether it
 * may be anonymous, and the default number of days to resolve from acknowledgement. A category used
 * by a case cannot be deleted (the server says so): deactivate it instead.
 */
export function buildGrievanceCategoriesConfig(
  service: GrievanceCategoryDataService,
): CrudPageConfig<GrievanceCategory> {
  return {
    title: 'Grievance categories',
    description:
      'What employees choose when they report a grievance. Deactivate a category instead of deleting it once cases use it.',
    entityLabel: 'Category',
    formHelp:
      'A category is what an employee picks when they report a grievance. It decides whether the report may be anonymous and how many days HR normally has to resolve it. Employees see only Active categories, in Sort order. Once cases use a category, deactivate it instead of deleting it.',
    formHelpMy:
      'Category ဆိုတာ ဝန်ထမ်းတစ်ယောက် grievance တင်တဲ့အခါ ရွေးရတဲ့ အမျိုးအစားပါ။ အမည်ဝှက်ပြီး တင်ခွင့်ရှိမရှိနဲ့ HR က ဘယ်နှရက်အတွင်း ဖြေရှင်းရမလဲဆိုတာကို ဒီ category က သတ်မှတ်ပေးပါတယ်။ ဝန်ထမ်းတွေက Active category တွေကိုသာ Sort order အတိုင်း မြင်ရပါတယ်။ Case တွေက သုံးပြီးသား category ကို မဖျက်ဘဲ Inactive လုပ်ပါ။',
    workspace: {
      plural: 'categories',
      hints: {
        total: 'All categories',
        active: 'Offered to employees',
        inactive: 'Hidden from new reports',
      },
    },
    service,
    searchLabel: 'Search by code or name',
    defaultSort: { active: 'sortOrder', direction: 'asc' },
    // The workspace adds a Status filter under "More filters".
    nameOf: (c) => c.name,
    columns: [
      { key: 'sortOrder', header: 'Order', sortable: true, type: 'number', width: '80px' },
      { key: 'code', header: 'Code', sortable: true, width: '160px' },
      { key: 'name', header: 'Category', sortable: true },
      {
        key: 'allowsAnonymous',
        header: 'Anonymous',
        value: (c) => (c.allowsAnonymous ? 'Allowed' : 'Named only'),
      },
      {
        key: 'defaultTargetDays',
        header: 'Target days',
        type: 'number',
        align: 'end',
        hideBelow: 'sm',
      },
      { key: 'description', header: 'Description', hideBelow: 'lg' },
      { key: 'status', header: 'Status', type: 'status', sortable: true },
    ],
    newItem: () => ({
      status: 'Active',
      allowsAnonymous: true,
      defaultTargetDays: 30,
      sortOrder: 99,
    }),
    fields: [
      {
        key: 'code',
        label: 'Code',
        type: 'text',
        required: true,
        pattern: 'code',
        maxLength: 20,
        lockedOnEdit: true,
        hint: 'Letters, numbers and dashes, e.g. HARASSMENT',
        help: 'A short, unique ID for this category (up to 20 characters, saved in capitals). Reports, search and integrations refer to the category by this code, so it cannot be changed after the category is created. Use the name field for the wording people read.',
        helpMy:
          'ဒီ category အတွက် တိုတောင်းပြီး တစ်ခုတည်းသော ID ဖြစ်ပါတယ် (စာလုံး ၂၀ အထိ၊ စာလုံးအကြီးနဲ့ သိမ်းပါတယ်)။ Report၊ Search နဲ့ တခြားစနစ်တွေက category ကို ဒီ code နဲ့ ညွှန်းတာကြောင့် category ဖန်တီးပြီးနောက် ပြင်လို့မရပါဘူး။ လူတွေဖတ်ရမယ့် အမည်ကိုတော့ Category name မှာ ရေးပါ။',
      },
      {
        key: 'name',
        label: 'Category name',
        type: 'text',
        required: true,
        maxLength: 100,
        help: 'The name employees see in the Category list when they report a grievance, and the name HR sees on cases and reports. Up to 100 characters.',
        helpMy:
          'ဝန်ထမ်းတွေ grievance တင်တဲ့အခါ Category စာရင်းထဲမှာ မြင်ရမယ့် အမည်ဖြစ်ပြီး HR က Case နဲ့ Report တွေမှာလည်း ဒီအမည်ကို မြင်ရပါမယ်။ စာလုံး ၁၀၀ အထိ။',
      },
      {
        key: 'description',
        label: 'Description',
        type: 'textarea',
        maxLength: 300,
        fullWidth: true,
        help: 'A short note on what belongs in this category (up to 300 characters). Employees see it while choosing, so say what kind of problem it covers to help them pick the right one. Optional.',
        helpMy:
          'ဒီ category ထဲမှာ ဘာကိစ္စတွေ ပါဝင်လဲဆိုတာ အတိုချုပ် ရှင်းပြချက် (စာလုံး ၃၀၀ အထိ)။ ဝန်ထမ်းတွေ ရွေးတဲ့အခါ မြင်ရတာကြောင့် မှန်ကန်တဲ့ category ရွေးနိုင်အောင် ကူညီပါတယ်။ မဖြည့်လည်း ရပါတယ်။',
      },
      {
        key: 'allowsAnonymous',
        label: 'Anonymous reports allowed',
        type: 'toggle',
        hint: 'Turn off where HR must know who is concerned (for example pay).',
        help: 'On: an employee may report under this category without HR seeing their name, department or position. Turning it on does not force anonymity: the employee still chooses on the report form whether to report anonymously or under their own name. Off: every report must carry the employee’s name. Turn it off when HR cannot act without knowing who is concerned, such as a pay dispute. Whether a case is anonymous is fixed when the employee first saves the draft, so changing this later does not affect cases already started.',
        helpMy:
          'ဖွင့်ထားရင် (On): ဝန်ထမ်းက ဒီ category နဲ့ အမည်၊ ဌာန၊ ရာထူး HR မမြင်ရအောင် (အမည်ဝှက်ပြီး) တိုင်ကြားလို့ရပါတယ်။ ဒါပေမဲ့ ဖွင့်ထားတာက အမည်ဝှက်ခွင့်ပေးတာသာဖြစ်ပြီး အတင်းအကျပ် Anonymous ဖြစ်စေတာ မဟုတ်ပါဘူး၊ ဝန်ထမ်းက Report တင်တဲ့ form မှာ Anonymous နဲ့ တင်မလား၊ ကိုယ့်အမည်နဲ့ တင်မလားဆိုတာ ပြန်ရွေးနိုင်ပါတယ်။ ပိတ်ထားရင် (Off): တိုင်ကြားတိုင်း ကိုယ့်အမည်နဲ့ပဲ တင်ရပါမယ်။ လစာအငြင်းပွားမှုလို တိုင်ကြားသူ ဘယ်သူလဲ မသိဘဲ HR က မဆောင်ရွက်နိုင်တဲ့ ကိစ္စတွေအတွက် ပိတ်ထားပါ။ Anonymous ဟုတ်မဟုတ်ကို ဝန်ထမ်းက Draft ကို ပထမဆုံး Save လုပ်တုန်းက အပြီးသတ်ထားတာကြောင့် နောက်မှ ပြောင်းရင် စတင်ပြီးသား Case တွေကို မထိခိုက်ပါဘူး။',
      },
      {
        key: 'defaultTargetDays',
        label: 'Default target days',
        type: 'number',
        required: true,
        min: 1,
        max: 365,
        hint: 'Days from acknowledgement to the default target resolution date.',
        help: 'How long HR normally has to resolve this kind of case (1–365 days). When HR acknowledges a case, its target resolution date is filled in as that day plus this number; HR can still pick another date. Use fewer days for urgent matters (for example 7 for safety) and more for cases that need an investigation. Changing it affects only cases acknowledged afterwards.',
        helpMy:
          'ဒီအမျိုးအစား Case ကို HR က ပုံမှန်အားဖြင့် ဘယ်နှရက်အတွင်း ဖြေရှင်းရမလဲ (၁ မှ ၃၆၅ ရက်)။ HR က Case ကို Acknowledge လုပ်တဲ့အခါ Target resolution date ကို ဒီနေ့ + ဒီရက်အရေအတွက်နဲ့ အလိုအလျောက် ဖြည့်ပေးပါတယ်၊ HR က တခြားရက် ရွေးလို့လည်း ရပါတယ်။ အရေးပေါ်ကိစ္စတွေအတွက် ရက်နည်းနည်း (ဥပမာ Safety = ၇ ရက်)၊ စုံစမ်းရမယ့်ကိစ္စတွေအတွက် ရက်ပိုများများ ထားပါ။ ပြောင်းလဲမှုက နောက်ပိုင်း Acknowledge လုပ်တဲ့ Case တွေကိုသာ သက်ရောက်ပါတယ်။',
      },
      {
        key: 'sortOrder',
        label: 'Sort order',
        type: 'number',
        required: true,
        min: 0,
        max: 9999,
        help: 'The position of the category in the list employees choose from: smaller numbers come first, and equal numbers are ordered by name. New categories start at 99 so they appear at the end. Put the most common categories first.',
        helpMy:
          'ဝန်ထမ်းတွေ ရွေးတဲ့ စာရင်းထဲမှာ category ရဲ့ ရာထူးနေရာ ဖြစ်ပါတယ်။ ဂဏန်းသေးသလောက် အပေါ်ကပေါ်ပြီး၊ ဂဏန်းတူရင် အမည်အလိုက် စီပါတယ်။ Category အသစ်က ၉၉ နဲ့ စတာကြောင့် အောက်ဆုံးမှာ ပေါ်ပါတယ်။ အသုံးအများဆုံး category တွေကို အပေါ်ဆုံး ထားပါ။',
      },
      {
        key: 'status',
        label: 'Status',
        type: 'select',
        required: true,
        options: () => STATUS_OPTIONS,
        help: 'Active: employees can choose this category for new reports. Inactive: it is hidden from new reports, but cases that already use it keep it. Once any case uses a category it cannot be deleted, so set it to Inactive instead.',
        helpMy:
          'Active: ဝန်ထမ်းတွေ Report အသစ်တင်ရာမှာ ဒီ category ကို ရွေးလို့ရပါတယ်။ Inactive: Report အသစ်တွေမှာ မပေါ်တော့ပေမဲ့ သုံးပြီးသား Case တွေမှာတော့ ဆက်ရှိနေပါတယ်။ Case တစ်ခုခုက သုံးပြီးသား category ကို ဖျက်လို့မရတာကြောင့် Inactive လုပ်ပါ။',
      },
    ],
  };
}
