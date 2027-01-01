import { HelpItem } from '../../../shared/components/help-drawer/help-drawer.component';

/** Help drawer of the case screen (English and Burmese): what each part of the case does. */
export const GRIEVANCE_CASE_HELP_INTRO =
  'This is one grievance as the case team sees it. A case moves Submitted → Acknowledged → Under Review or Assigned → Under Investigation → Resolution Proposed → Resolved → Closed. The buttons under the title change with the case status and your role, and every step is written to the History. Which sections you see depends on your role: management sees everything, an investigator sees the investigation record, a reviewer sees the findings and the proposal.';

export const GRIEVANCE_CASE_HELP_INTRO_MY =
  'ဒါက Case team မြင်ရတဲ့ Grievance တစ်ခုပါ။ Case က Submitted → Acknowledged → Under Review / Assigned → Under Investigation → Resolution Proposed → Resolved → Closed အစီအစဉ်အတိုင်း သွားပါတယ်။ ခေါင်းစီးအောက်က ခလုတ်တွေက Case ရဲ့ Status နဲ့ သင့် Role အလိုက် ပြောင်းပါတယ်၊ အဆင့်တိုင်းကို History ထဲမှာ မှတ်ထားပါတယ်။ ဘယ် Section တွေ မြင်ရမလဲဆိုတာ Role အပေါ် မူတည်ပါတယ်: Management က အားလုံး၊ Investigator က စုံစမ်းမှုမှတ်တမ်း၊ Reviewer က တွေ့ရှိချက်နဲ့ အဆိုပြုချက်ကို မြင်ရပါတယ်။';

export const GRIEVANCE_CASE_HELP_ITEMS: HelpItem[] = [
  {
    label: 'Case number, status and badges',
    text: 'The case number (GRV-year-number) and the subject sit at the top, with the status, priority and target date. “Overdue” means the case is still open and past its target date; the target keeps counting while the case waits for the employee. “Escalated”, “Anonymous”, “Legal hold” and “Archived” appear when they apply.',
    textMy:
      'ထိပ်မှာ Case နံပါတ် (GRV-နှစ်-နံပါတ်) နဲ့ Subject၊ ပြီးရင် Status၊ Priority၊ Target date တို့ ပါပါတယ်။ "Overdue" ဆိုတာ Case ကို ဖွင့်ထားဆဲဖြစ်ပြီး Target date ကျော်သွားပြီဆိုတဲ့ အဓိပ္ပာယ်ပါ။ ဝန်ထမ်းရဲ့ အဖြေကို စောင့်နေချိန်မှာလည်း Target ရက်က ဆက်ရေတွက်ပါတယ်။ "Escalated"၊ "Anonymous"၊ "Legal hold"၊ "Archived" တို့ကတော့ သက်ဆိုင်မှသာ ပေါ်ပါတယ်။',
  },
  {
    label: 'Action buttons (Acknowledge, Reject, Escalate…)',
    text: 'Acknowledge a submitted case with a priority and target date (Critical escalates at once). Then start the review or assign a Lead investigator, who starts the investigation and can request information from the employee. A resolution is proposed, approved by a reviewer (not the proposer, not an investigator of the case), then the case is closed. Reject needs a reason and is possible from Submitted, Acknowledged or Under Review. Escalate (with a reason) can be used once on an open case. Resolved or Rejected cases can be reopened with a reason; reopening a Closed case also needs review approval. A button is shown only when you may use it on this case now.',
    textMy:
      'Submit လုပ်ပြီး Case ကို Priority နဲ့ Target date ထည့်ပြီး Acknowledge လုပ်ပါ (Critical ဆိုရင် ချက်ချင်း Escalate ဖြစ်ပါတယ်)။ ပြီးရင် Review စတင်မလား၊ Lead investigator သတ်မှတ်မလားဆိုတာ ရွေးပါ။ Lead က စုံစမ်းမှု စတင်ပြီး ဝန်ထမ်းထံ အချက်အလက် ထပ်တောင်းနိုင်ပါတယ်။ ဖြေရှင်းချက်ကို အဆိုပြုပြီး Reviewer က အတည်ပြုပါတယ် (အဆိုပြုသူ၊ ဒီ Case ရဲ့ Investigator မဖြစ်ရ)၊ ပြီးမှ Case ကို Close လုပ်ပါတယ်။ Reject ကို အကြောင်းပြချက်နဲ့ Submitted၊ Acknowledged၊ Under Review မှာ လုပ်နိုင်ပါတယ်။ Escalate (အကြောင်းပြချက်နဲ့) ကို ဖွင့်ထားတဲ့ Case တစ်ခုမှာ တစ်ကြိမ်ပဲ လုပ်နိုင်ပါတယ်။ Resolved သို့မဟုတ် Rejected Case ကို အကြောင်းပြချက်နဲ့ ပြန်ဖွင့်နိုင်ပါတယ်၊ Closed ကို ပြန်ဖွင့်ရင်တော့ Review ရဲ့ အတည်ပြုချက်လည်း လိုပါတယ်။ ခလုတ်ကို ဒီ Case မှာ ဒီအချိန် သင်လုပ်ခွင့်ရှိမှသာ ပြပါတယ်။',
  },
  {
    label: 'Submitter',
    text: 'For a named case: the employee’s name, code, department, position and branch as they were when the grievance was submitted. For an anonymous case nothing is shown: the employee’s identity is not stored on the case and nobody on the case team can see it. Messages still reach them through the grievance.',
    textMy:
      'Named Case ဆိုရင် Submit လုပ်ချိန်တုန်းက ဝန်ထမ်းရဲ့ အမည်၊ ကုဒ်၊ ဌာန၊ ရာထူး၊ ဌာနခွဲကို ပြပါတယ်။ Anonymous Case ဆိုရင် ဘာမှမပြပါဘူး: ဝန်ထမ်းရဲ့ အချက်အလက်ကို Case ပေါ်မှာ မသိမ်းထားလို့ Case team ထဲက ဘယ်သူမှ မမြင်နိုင်ပါဘူး။ ဒါပေမဲ့ Message တွေကတော့ Grievance မှတစ်ဆင့် ဝန်ထမ်းဆီ ရောက်ပါတယ်။',
  },
  {
    label: 'Facts',
    text: 'The category, the submitted date, and what the employee wrote: incident date, location, the person involved (plain text) and the department involved. Subject employee and Lead investigator are set by the case team; “Keep until” is the retention date set when the case is closed or rejected (7 years later).',
    textMy:
      'Category၊ Submit လုပ်ရက်နဲ့ ဝန်ထမ်းရေးထားတာတွေ ဖြစ်တဲ့ Incident date၊ Location၊ Person involved (စာသားသက်သက်)၊ Department involved တို့ပါ။ Subject employee နဲ့ Lead investigator ကို Case team က သတ်မှတ်ပါတယ်။ "Keep until" ကတော့ Case ကို Close သို့မဟုတ် Reject လုပ်ချိန်မှာ သတ်မှတ်တဲ့ သိမ်းဆည်းရက် (၇ နှစ်အကြာ) ဖြစ်ပါတယ်။',
  },
  {
    label: 'Investigators',
    text: 'Who is assigned: one Lead and any number of members. Only employees who hold the “grievance-investigation: Edit” permission (and can sign in) can be assigned; HR Officers have it by default, and HR Administrators grant it in Settings. An investigator sees only the cases they are assigned to, without the corrective actions and restricted files. A member can be removed; the Lead cannot be removed, only replaced (with a reason). The employee the grievance is about, and the submitter of a named case, cannot be assigned: the system refuses with a general “conflict of interest” message.',
    textMy:
      'ဘယ်သူတွေ တာဝန်ပေးထားလဲ: Lead တစ်ဦးနဲ့ Member မည်မျှမဆို ရှိနိုင်ပါတယ်။ "grievance-investigation: Edit" permission ရှိပြီး (sign in လုပ်နိုင်တဲ့) ဝန်ထမ်းတွေကိုသာ တာဝန်ပေးလို့ရပါတယ်၊ HR Officer တွေမှာ မူလကတည်းက ရှိပြီး HR Administrator က Settings မှာ ထပ်ပေးနိုင်ပါတယ်။ Investigator က သူ့ကို တာဝန်ပေးထားတဲ့ Case တွေကိုပဲ မြင်ရပြီး Corrective actions နဲ့ Restricted ဖိုင်တွေကို မမြင်ရပါဘူး။ Member ကို ဖယ်နိုင်ပါတယ်၊ Lead ကိုတော့ ဖယ်လို့မရဘဲ အကြောင်းပြချက်နဲ့ အစားထိုးရုံပဲ လုပ်နိုင်ပါတယ်။ Grievance ရဲ့ ပစ်မှတ်ဖြစ်တဲ့ ဝန်ထမ်းနဲ့ Named Case ရဲ့ တိုင်ကြားသူကို တာဝန်မပေးနိုင်ပါဘူး၊ စနစ်က "conflict of interest" ဆိုတဲ့ ယေဘုယျ စာနဲ့ ငြင်းပါတယ်။',
  },
  {
    label: 'Description',
    text: 'The employee’s account of what happened. It also shows the rejection reason if the case was rejected, and the resolution once there is one, with a note whether it is shared with the employee.',
    textMy:
      'ဘာဖြစ်ခဲ့လဲဆိုတာ ဝန်ထမ်းရေးသားထားတဲ့ ပြောကြားချက်ပါ။ Case ကို Reject လုပ်ထားရင် Reject အကြောင်းပြချက်ကိုပါ ပြပြီး၊ ဖြေရှင်းချက်ရှိရင် ဖြေရှင်းချက်နဲ့ ဝန်ထမ်းကို မျှဝေထားခြင်း ရှိမရှိကိုပါ ပြပါတယ်။',
  },
  {
    label: 'Triage',
    text: 'Management sets these while the case is open. Category: change it if the employee chose the wrong one. Priority: Low to Critical; saving Critical escalates the case to the reviewers at once. Target resolution date: not before today; it is filled from the category’s default days when the case is acknowledged. Subject employee: the person the grievance is about; they are kept out of every case-team view of this case and are never notified. Department involved. Legal hold: while on, the case cannot be archived.',
    textMy:
      'Case ဖွင့်ထားစဉ် Management က သတ်မှတ်ပါတယ်။ Category: ဝန်ထမ်းက မှားရွေးထားရင် ပြင်ပါ။ Priority: Low မှ Critical အထိ၊ Critical နဲ့ Save လုပ်ရင် Reviewer တွေဆီ ချက်ချင်း Escalate ဖြစ်ပါတယ်။ Target resolution date: ဒီနေ့ထက် မစောရပါဘူး၊ Acknowledge လုပ်တဲ့အခါ Category ရဲ့ ပုံမှန်ရက်အရေအတွက်နဲ့ အလိုအလျောက် ဖြည့်ပေးပါတယ်။ Subject employee: Grievance ရဲ့ ပစ်မှတ်ဖြစ်သူ၊ သူ့ကို ဒီ Case ရဲ့ Case team မြင်ကွင်းတိုင်းက ဖယ်ထားပြီး ဘယ်တော့မှ အကြောင်းမကြားပါဘူး။ Department involved။ Legal hold: ဖွင့်ထားရင် Case ကို Archive မလုပ်နိုင်ပါဘူး။',
  },
  {
    label: 'Messages tab',
    text: 'The conversation with the employee. What you write here reaches the employee, who sees it as coming from “HR team” (never your name). Replies from an anonymous employee are signed “Anonymous submitter”. A named employee is notified of each message; an anonymous employee only sees an unread badge.',
    textMy:
      'ဝန်ထမ်းနဲ့ ပြောဆိုတဲ့ စကားဝိုင်းပါ။ ဒီမှာရေးတာကို ဝန်ထမ်းဆီ ရောက်ပြီး ဝန်ထမ်းက "HR team" က ပို့တယ်လို့ပဲ မြင်ရပါတယ် (သင့်အမည်ကို မမြင်ရပါ)။ Anonymous ဝန်ထမ်းရဲ့ အဖြေတွေကို "Anonymous submitter" လို့ လက်မှတ်ထိုးထားပါတယ်။ Named ဝန်ထမ်းက Message တိုင်းအတွက် အကြောင်းကြားစာ ရပါတယ်၊ Anonymous ဝန်ထမ်းကတော့ Unread badge ကိုသာ မြင်ရပါတယ်။',
  },
  {
    label: 'Investigation notes (Findings)',
    text: 'The case team’s own notes: interviews, findings and recommendations. Notes can only be added, never edited or deleted, and the employee never sees them. A reviewer sees only the findings and recommendations.',
    textMy:
      'Case team ရဲ့ ကိုယ်ပိုင်မှတ်စုတွေပါ: အင်တာဗျူး၊ တွေ့ရှိချက်၊ အကြံပြုချက်။ မှတ်စုကို ထပ်ထည့်လို့ပဲ ရပြီး ပြင်လို့၊ ဖျက်လို့ မရပါဘူး၊ ဝန်ထမ်းက ဘယ်တော့မှ မမြင်ရပါဘူး။ Reviewer က တွေ့ရှိချက်နဲ့ အကြံပြုချက်ကိုပဲ မြင်ရပါတယ်။',
  },
  {
    label: 'Proposal and escalations',
    text: 'The proposed resolution, who proposed it and the decision (approved, or sent back with a reason). The Lead investigator proposes while the case is under investigation, management when it is under review. Below it, every escalation with who, when and why. The employee does not see the proposal until it is approved.',
    textMy:
      'အဆိုပြုထားတဲ့ ဖြေရှင်းချက်၊ ဘယ်သူအဆိုပြုလဲ၊ ဆုံးဖြတ်ချက် (အတည်ပြု သို့မဟုတ် အကြောင်းပြချက်နဲ့ ပြန်ပို့) တို့ကို ပြပါတယ်။ စုံစမ်းနေစဉ်မှာ Lead investigator က၊ Under Review မှာ Management က အဆိုပြုပါတယ်။ အောက်မှာ Escalation တိုင်းကို ဘယ်သူ၊ ဘယ်တော့၊ ဘာကြောင့်ဆိုပြီး ပြပါတယ်။ အတည်ပြုပြီးမှသာ ဝန်ထမ်းက ဖြေရှင်းချက်ကို မြင်ရပါတယ်။',
  },
  {
    label: 'Files',
    text: 'Case files: PDF, PNG, JPEG, Word (.docx) or Excel (.xlsx), up to 10 MB each and 20 case-team files per case (the employee’s own files are counted separately). Choose who may see the next file first: Shared (the employee and the case team), Case team (management and the assigned investigators) or Restricted (management only). Files can be added only while the case is open.',
    textMy:
      'Case ဖိုင်များ: PDF၊ PNG၊ JPEG၊ Word (.docx)၊ Excel (.xlsx) ဖြစ်ရမယ်၊ တစ်ဖိုင်ကို 10 MB အထိ၊ Case တစ်ခုမှာ Case team ဖိုင် ၂၀ ခုအထိ (ဝန်ထမ်းရဲ့ ကိုယ်ပိုင်ဖိုင်တွေကို သီးသန့်ရေတွက်ပါတယ်)။ နောက်ထပ်ဖိုင်ကို ဘယ်သူမြင်ရမလဲ အရင်ရွေးပါ: Shared (ဝန်ထမ်းနဲ့ Case team)၊ Case team (Management နဲ့ တာဝန်ပေးထားတဲ့ Investigator)၊ Restricted (Management သာ)။ Case ဖွင့်ထားစဉ်မှာပဲ ဖိုင်ထည့်လို့ရပါတယ်။',
  },
  {
    label: 'Corrective actions',
    text: 'For management: the steps agreed to put things right, for example training or a policy change, who owns each step and whether it is done. The employee does not see them.',
    textMy:
      'Management အတွက်: အခြေအနေကို ပြုပြင်ဖို့ သဘောတူထားတဲ့ အဆင့်တွေ (ဥပမာ သင်တန်း၊ မူဝါဒပြောင်းလဲမှု)၊ တစ်ခုချင်းစီကို ဘယ်သူတာဝန်ယူလဲ၊ ပြီးပြီလားဆိုတာ ပါပါတယ်။ ဝန်ထမ်းက မမြင်ရပါဘူး။',
  },
  {
    label: 'History',
    text: 'Every status change with who did it, when and why. It cannot be edited or deleted. The employee sees their own version of it, where every case-team actor is shown as “HR team” and the proposal steps are left out.',
    textMy:
      'Status ပြောင်းလဲမှုတိုင်းကို ဘယ်သူ၊ ဘယ်တော့၊ ဘာကြောင့်လုပ်ခဲ့လဲဆိုပြီး ပြပါတယ်။ ပြင်လို့၊ ဖျက်လို့ မရပါဘူး။ ဝန်ထမ်းက သူ့အတွက် ဗားရှင်းကို မြင်ရပြီး အဲဒီမှာ Case team လူတိုင်းကို "HR team" လို့ပဲ ပြကာ အဆိုပြုချက် အဆင့်တွေကို ချန်ထားပါတယ်။',
  },
  {
    label: 'Access log',
    text: 'Only for HR administrators: who opened, downloaded, changed or was refused access to this case, and when. It records the action and reference codes only, never the content of the case.',
    textMy:
      'HR Administrator တွေအတွက်သာ: ဘယ်သူက ဒီ Case ကို ဖွင့်ကြည့်၊ ဒေါင်းလုဒ်၊ ပြောင်းလဲ သို့မဟုတ် ဝင်ခွင့်ငြင်းခံရလဲ၊ ဘယ်တော့လဲဆိုတာပါ။ လုပ်ဆောင်ချက်နဲ့ ကုဒ်တွေကိုသာ မှတ်ပြီး Case ရဲ့ အကြောင်းအရာကို ဘယ်တော့မှ မမှတ်ပါဘူး။',
  },
];
