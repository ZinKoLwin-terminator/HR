import { AnnouncementFile, AnnouncementInput } from '../../core/models/announcement.models';

/** An announcement as the demo stores it. Scheduled ones count as published once their time passes. */
export interface StoredAnnouncement extends AnnouncementInput {
  id: number;
  status: 'Draft' | 'Scheduled' | 'Published' | 'Withdrawn';
  publishAt: string | null;
  publishedBy: string | null;
  files: AnnouncementFile[];
}

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

/** Fictional. Dated from the clock so the demo always has recent ones. */
export const mockAnnouncements = (): StoredAnnouncement[] => [
  {
    id: 1,
    title: 'Updated leave policy',
    summary: 'Please read the updated leave policy and acknowledge it.',
    body: 'The leave policy has been updated.\n\n• Casual leave is requested one day ahead.\n• Medical leave needs a certificate from the third day.\n\nAsk your HR officer if anything is unclear.',
    category: 'Policy',
    priority: 'Important',
    isPinned: true,
    requiresAck: true,
    appliesToAll: true,
    audience: [],
    expiresAt: null,
    status: 'Published',
    publishAt: daysAgo(5),
    publishedBy: 'HR team',
    files: [],
  },
  {
    id: 2,
    title: 'Fire drill on Friday',
    summary: 'A fire drill takes place on Friday at 3 PM. Use the stairs.',
    body: 'A fire drill takes place on Friday at 3 PM.\n\nLeave by the nearest stairs and meet at the car park. Do not use the lifts.',
    category: 'Safety',
    priority: 'Urgent',
    isPinned: false,
    requiresAck: false,
    appliesToAll: true,
    audience: [],
    expiresAt: null,
    status: 'Published',
    publishAt: daysAgo(1),
    publishedBy: 'HR team',
    files: [],
  },
  {
    id: 3,
    title: 'Year-end gathering',
    summary: 'Save the date for the year-end gathering.',
    body: 'Details of the year-end gathering will follow.',
    category: 'Event',
    priority: 'Normal',
    isPinned: false,
    requiresAck: false,
    appliesToAll: true,
    audience: [],
    expiresAt: null,
    status: 'Draft',
    publishAt: null,
    publishedBy: null,
    files: [],
  },
];
