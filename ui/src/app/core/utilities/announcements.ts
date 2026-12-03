import {
  ANNOUNCEMENT_BODY_MAX,
  ANNOUNCEMENT_FILE_HINT,
  ANNOUNCEMENT_FILE_MAX_BYTES,
  ANNOUNCEMENT_FILE_TYPES,
  ANNOUNCEMENT_FILES_MAX,
  ANNOUNCEMENT_SUMMARY_MAX,
  ANNOUNCEMENT_TITLE_MAX,
  AnnouncementFile,
  AnnouncementInput,
  AnnouncementPriority,
  AnnouncementState,
  AudienceTarget,
} from '../models/announcement.models';

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export const ANNOUNCEMENT_STATE_TONES: Record<AnnouncementState, Tone> = {
  Draft: 'neutral',
  Scheduled: 'info',
  Published: 'success',
  Expired: 'neutral',
  Withdrawn: 'danger',
};

export const ANNOUNCEMENT_PRIORITY_TONES: Record<AnnouncementPriority, Tone> = {
  Normal: 'neutral',
  Important: 'warning',
  Urgent: 'danger',
};

/** The checks of the service, by field. */
export function announcementErrors(input: AnnouncementInput): Record<string, string> {
  const errors: Record<string, string> = {};
  const text = (key: 'title' | 'summary' | 'body', label: string, max: number) => {
    const length = input[key].trim().length;
    if (!length) errors[key] = `${label} is required.`;
    else if (length > max) errors[key] = `${label} must be at most ${max} characters.`;
  };
  text('title', 'Title', ANNOUNCEMENT_TITLE_MAX);
  text('summary', 'Summary', ANNOUNCEMENT_SUMMARY_MAX);
  text('body', 'Message', ANNOUNCEMENT_BODY_MAX);
  if (!input.appliesToAll && !input.audience.length) {
    errors['audience'] = 'Choose who the announcement is for.';
  }
  return errors;
}

/** Why a file cannot be added, or null. The server checks the content again. */
export function announcementFileProblem(
  file: { size: number; type: string },
  isCover: boolean,
  existing: readonly AnnouncementFile[],
): string | null {
  if (existing.length >= ANNOUNCEMENT_FILES_MAX) {
    return 'An announcement can have at most 5 files. Remove one before adding another.';
  }
  if (isCover && existing.some((f) => f.isCover)) {
    return 'The announcement already has a cover. Remove it before adding another.';
  }
  if (
    !ANNOUNCEMENT_FILE_TYPES.includes(file.type) ||
    !file.size ||
    file.size > ANNOUNCEMENT_FILE_MAX_BYTES
  ) {
    return `Allowed: ${ANNOUNCEMENT_FILE_HINT}.`;
  }
  return isCover && file.type === 'application/pdf'
    ? 'A cover must be a PNG or JPEG picture.'
    : null;
}

export function fileSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function audienceText(appliesToAll: boolean, audience: readonly AudienceTarget[]): string {
  return appliesToAll
    ? 'Everybody'
    : audience.map((t) => `${t.kind}: ${t.name ?? `#${t.id}`}`).join(', ');
}

/** An ISO instant as a `datetime-local` value in the browser's time zone, and back. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function fromLocalInput(value: string): string | null {
  const time = value ? new Date(value) : null;
  return time && !Number.isNaN(time.getTime()) ? time.toISOString() : null;
}
