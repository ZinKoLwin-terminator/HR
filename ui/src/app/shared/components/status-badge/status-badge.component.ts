import { Component, computed, input } from '@angular/core';
import { BLACKLIST_MATCH_LABEL } from '../../../core/models/blacklist.models';

export type BadgeTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const TONES: Record<string, BadgeTone> = {
  active: 'success',
  present: 'success',
  approved: 'success',
  paid: 'success',
  selected: 'success',
  hired: 'success',
  open: 'success',
  probation: 'warning',
  late: 'warning',
  'half day': 'warning',
  submitted: 'warning',
  pending: 'warning',
  'pending approval': 'warning',
  screening: 'warning',
  absent: 'danger',
  rejected: 'danger',
  terminated: 'danger',
  suspended: 'danger',
  'on leave': 'info',
  processing: 'info',
  interview: 'info',
  applied: 'info',
  holiday: 'info',
  planning: 'info',
  'under review': 'info',
  returned: 'warning',
  resubmitted: 'warning',
  finalized: 'success',
  inactive: 'neutral',
  cancelled: 'neutral',
  draft: 'neutral',
  weekend: 'neutral',
  resigned: 'neutral',
  closed: 'neutral',
  'on hold': 'warning',
  filled: 'success',
  scheduled: 'info',
  completed: 'success',
  valid: 'success',
  warning: 'warning',
  invalid: 'danger',
  duplicate: 'warning',
  failed: 'danger',
  'completed with errors': 'warning',
  'failed (rolled back)': 'danger',
  'validated (not imported)': 'info',
  // Grievance statuses (labels of GRIEVANCE_STATUS_LABELS) not listed above.
  acknowledged: 'info',
  assigned: 'info',
  'under investigation': 'info',
  'awaiting employee response': 'warning',
  'resolution proposed': 'warning',
  resolved: 'success',
  reopened: 'warning',
  'in force': 'danger',
  lifted: 'neutral',
  [BLACKLIST_MATCH_LABEL.toLowerCase()]: 'danger',
};

export function badgeTone(status: string): BadgeTone {
  return TONES[status.trim().toLowerCase()] ?? 'neutral';
}

/** Colored pill for workflow / record statuses. Color is never the only cue: the label is always shown. */
@Component({
  selector: 'app-status-badge',
  template: `<span class="badge" [attr.data-tone]="resolvedTone()"
    ><span class="dot" aria-hidden="true"></span>{{ status() }}</span
  >`,
  styles: `
    :host {
      display: inline-flex;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px 4px 9px;
      border-radius: 18px;
      font-size: 12px;
      line-height: 16px;
      white-space: nowrap;
      background: var(--badge-bg);
      color: var(--badge-fg);
      font-weight: 600;
    }
    .dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
    }
    /* Reference: .estatus (soft pill with a dot), on the APEX palette. */
    [data-tone='success'] {
      --badge-bg: var(--apex-mint);
      --badge-fg: var(--apex-good);
    }
    [data-tone='warning'] {
      --badge-bg: var(--apex-warn-bg);
      --badge-fg: var(--apex-warn);
    }
    [data-tone='danger'] {
      --badge-bg: var(--apex-bad-bg);
      --badge-fg: var(--apex-bad);
    }
    [data-tone='info'] {
      --badge-bg: var(--apex-info-bg);
      --badge-fg: var(--apex-info);
    }
    [data-tone='neutral'] {
      --badge-bg: var(--apex-soft);
      --badge-fg: var(--apex-muted);
    }
  `,
})
export class StatusBadgeComponent {
  readonly status = input.required<string>();
  /** Overrides the tone looked up from the status text (for labels outside the status list). */
  readonly tone = input<BadgeTone | null>(null);
  protected readonly resolvedTone = computed(() => this.tone() ?? badgeTone(this.status()));
}
