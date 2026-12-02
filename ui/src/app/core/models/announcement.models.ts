import { Entity } from './common.models';

export const ANNOUNCEMENT_CATEGORIES = ['General', 'Policy', 'Event', 'Holiday', 'Safety'] as const;
export type AnnouncementCategory = (typeof ANNOUNCEMENT_CATEGORIES)[number];

export const ANNOUNCEMENT_PRIORITIES = ['Normal', 'Important', 'Urgent'] as const;
export type AnnouncementPriority = (typeof ANNOUNCEMENT_PRIORITIES)[number];

/** Expired: published, and past its expiry. */
export const ANNOUNCEMENT_STATES = [
  'Draft',
  'Scheduled',
  'Published',
  'Expired',
  'Withdrawn',
] as const;
export type AnnouncementState = (typeof ANNOUNCEMENT_STATES)[number];

export type AudienceKind = 'Company' | 'Branch' | 'Department' | 'Employee';

/** One group (or person) an announcement is for. Several are alternatives. */
export interface AudienceTarget {
  kind: AudienceKind;
  id: number;
  /** For display. */
  name: string | null;
}

export interface AnnouncementFile extends Entity {
  fileName: string;
  contentType: string;
  sizeBytes: number;
  /** The picture on top. */
  isCover: boolean;
}

export const ANNOUNCEMENT_TITLE_MAX = 120;
export const ANNOUNCEMENT_SUMMARY_MAX = 300;
export const ANNOUNCEMENT_BODY_MAX = 10_000;
export const ANNOUNCEMENT_FILES_MAX = 5;
export const ANNOUNCEMENT_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const ANNOUNCEMENT_FILE_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];
export const ANNOUNCEMENT_FILE_HINT = 'PDF, PNG or JPEG, up to 10 MB each, at most 5 files';

/** What HR writes. Plain text. */
export interface AnnouncementInput {
  title: string;
  /** Shown in lists and in the notification. */
  summary: string;
  body: string;
  category: AnnouncementCategory;
  priority: AnnouncementPriority;
  isPinned: boolean;
  requiresAck: boolean;
  appliesToAll: boolean;
  /** Empty when it applies to all. */
  audience: AudienceTarget[];
  /** ISO instant, or null for never. */
  expiresAt: string | null;
}

/** A row of the HR list. */
export interface AnnouncementListItem extends Entity {
  title: string;
  summary: string;
  category: AnnouncementCategory;
  priority: AnnouncementPriority;
  isPinned: boolean;
  requiresAck: boolean;
  appliesToAll: boolean;
  targetCount: number;
  state: AnnouncementState;
  publishAt: string | null;
  expiresAt: string | null;
  publishedBy: string | null;
  readCount: number;
  acknowledgedCount: number;
}

/** An announcement as HR manages it. The counts cover the people it is for now. */
export interface Announcement extends Entity, AnnouncementInput {
  state: AnnouncementState;
  publishAt: string | null;
  publishedBy: string | null;
  files: AnnouncementFile[];
  recipientCount: number;
  readCount: number;
  acknowledgedCount: number;
}

export interface AnnouncementFilter {
  state: AnnouncementState | null;
  category: AnnouncementCategory | null;
}

export const READER_STATES = ['Read', 'Unread', 'Acknowledged', 'NotAcknowledged'] as const;
export type ReaderState = (typeof READER_STATES)[number];

/** One person an announcement is for. */
export interface AnnouncementReader {
  userId: number;
  name: string;
  employeeCode: string | null;
  departmentName: string | null;
  readAt: string | null;
  acknowledgedAt: string | null;
}

/** An announcement as the employee sees it. The list leaves the body empty. */
export interface MyAnnouncement extends Entity {
  title: string;
  summary: string;
  body: string;
  category: AnnouncementCategory;
  priority: AnnouncementPriority;
  isPinned: boolean;
  requiresAck: boolean;
  publishedAt: string;
  publishedBy: string | null;
  readAt: string | null;
  acknowledgedAt: string | null;
  files: AnnouncementFile[];
}

export interface AnnouncementDownload {
  blob: Blob;
  fileName: string;
}
