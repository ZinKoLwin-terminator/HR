import { Component, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import {
  GRIEVANCE_COMMUNICATION_KIND_LABELS,
  GrievanceCommunicationDirection,
  GrievanceCommunicationKind,
  GrievanceMessage,
  MyGrievanceMessage,
} from '../../../core/models/grievance.models';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { RelativeTimePipe } from '../../../shared/pipes/relative-time.pipe';

/** One message as the thread shows it. `mine` aligns it on the viewer's side. */
export interface GrievanceThreadMessage {
  id: number;
  direction: GrievanceCommunicationDirection;
  kind: GrievanceCommunicationKind;
  body: string;
  author: string;
  mine: boolean;
  createdAtUtc: string;
}

/** The submitter's thread: their own messages are "You", HR's are "HR team". */
export function myThreadMessages(
  messages: readonly MyGrievanceMessage[],
): GrievanceThreadMessage[] {
  return messages.map((m) => ({
    id: m.id,
    direction: m.direction,
    kind: m.kind,
    body: m.body,
    author: m.actor,
    mine: m.direction === 'FromSubmitter',
    createdAtUtc: m.createdAtUtc,
  }));
}

/** The case team's thread (the anonymous submitter is "Anonymous submitter"). */
export function teamThreadMessages(
  messages: readonly GrievanceMessage[],
): GrievanceThreadMessage[] {
  return messages.map((m) => ({
    id: m.id,
    direction: m.direction,
    kind: m.kind,
    body: m.body,
    author: m.authorName,
    mine: m.direction === 'ToSubmitter',
    createdAtUtc: m.createdAtUtc,
  }));
}

/**
 * The messages of a case, oldest first, with an optional reply box. In respond mode (the case awaits
 * the submitter) the box asks for the answer to HR's request. The parent sends and clears.
 */
@Component({
  selector: 'app-grievance-message-thread',
  imports: [
    AppDatePipe,
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    RelativeTimePipe,
  ],
  template: `
    @if (messages().length === 0) {
      <p class="muted">No messages yet.</p>
    } @else {
      <ul class="thread" aria-label="Messages">
        @for (m of messages(); track m.id) {
          <li class="message" [class.mine]="m.mine" [attr.data-kind]="m.kind">
            <p class="head">
              <strong>{{ m.author }}</strong>
              @if (m.kind !== 'Message') {
                <span class="kind">{{ kindLabels[m.kind] }}</span>
              }
              <time [attr.datetime]="m.createdAtUtc" [title]="m.createdAtUtc | appDate">{{
                m.createdAtUtc | relativeTime
              }}</time>
            </p>
            <p class="body">{{ m.body }}</p>
          </li>
        }
      </ul>
    }

    @if (canReply()) {
      <form class="reply" (ngSubmit)="submit()">
        @if (respondMode()) {
          <p class="request" role="note">
            <mat-icon aria-hidden="true">help</mat-icon>
            HR has asked you for more information. Your answer moves the grievance forward again.
          </p>
        }
        <mat-form-field class="field" subscriptSizing="dynamic">
          <mat-label>{{ respondMode() ? "Your answer to HR's request" : replyLabel() }}</mat-label>
          <textarea
            matInput
            name="reply"
            rows="3"
            [maxlength]="maxLength()"
            [ngModel]="draft()"
            (ngModelChange)="draft.set($event)"
            [disabled]="busy()"
          ></textarea>
          <mat-hint align="end">{{ draft().length }} / {{ maxLength() }}</mat-hint>
        </mat-form-field>
        <div class="actions">
          <button mat-flat-button type="submit" [disabled]="busy() || blank()">
            <mat-icon>send</mat-icon>{{ respondMode() ? "Respond to HR's request" : 'Send' }}
          </button>
        </div>
      </form>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .thread {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin: 0 0 20px;
      padding: 0;
      list-style: none;
    }
    /* A bubble: the other side on the left, the viewer's own on the right. */
    .message {
      align-self: flex-start;
      max-width: min(640px, 82%);
      padding: 10px 14px 12px;
      border: 1px solid var(--app-card-border);
      border-radius: 4px 14px 14px 14px;
      background: var(--app-card-bg, var(--mat-sys-surface));
    }
    .message.mine {
      align-self: flex-end;
      border-color: color-mix(
        in srgb,
        var(--app-color-primary, var(--mat-sys-primary)) 28%,
        transparent
      );
      border-radius: 14px 4px 14px 14px;
      background: color-mix(
        in srgb,
        var(--app-color-primary, var(--mat-sys-primary)) 10%,
        transparent
      );
    }
    .message[data-kind='InfoRequest'] {
      box-shadow: inset 3px 0 0 var(--app-color-warning);
    }
    .head,
    .body {
      margin: 0;
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .head strong {
      color: var(--mat-sys-on-surface);
      font-weight: 600;
    }
    .head time {
      margin-left: auto;
    }
    .kind {
      padding: 0 8px;
      border-radius: 999px;
      background: var(--app-warning-container);
      color: var(--app-on-warning-container);
      font: var(--mat-sys-label-small);
      font-weight: 600;
    }
    .body {
      margin-top: 6px;
      font: var(--mat-sys-body-medium);
      line-height: 22px;
      white-space: pre-line;
      overflow-wrap: anywhere;
    }
    .muted {
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0 0 20px;
      padding: 20px 16px;
      border: 1px dashed var(--app-card-border);
      border-radius: var(--app-radius-md);
      color: var(--mat-sys-on-surface-variant);
    }
    .reply {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding-top: 16px;
      border-top: 1px solid var(--app-card-border);
    }
    .request {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0;
      padding: 8px 12px;
      border-radius: var(--app-radius-md);
      background: var(--app-warning-container);
      color: var(--app-on-warning-container);
    }
    .field {
      width: 100%;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
    }
    .actions [mat-flat-button] {
      min-width: 120px;
      border-radius: 10px;
    }
  `,
})
export class GrievanceMessageThreadComponent {
  readonly messages = input.required<GrievanceThreadMessage[]>();
  readonly canReply = input(false);
  readonly respondMode = input(false);
  readonly busy = input(false);
  readonly replyLabel = input('Message');
  readonly maxLength = input(4000);
  readonly send = output<string>();

  protected readonly kindLabels = GRIEVANCE_COMMUNICATION_KIND_LABELS;
  protected readonly draft = signal('');
  protected readonly blank = computed(() => this.draft().trim() === '');

  protected submit(): void {
    const text = this.draft().trim();
    if (text !== '' && !this.busy()) {
      this.send.emit(text);
    }
  }

  /** Clears the box after the parent sent the message. */
  clear(): void {
    this.draft.set('');
  }
}
