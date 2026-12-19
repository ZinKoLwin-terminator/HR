import { Injectable, signal } from '@angular/core';

export interface RecentPage {
  readonly url: string;
  readonly title: string;
}

const STORAGE_KEY = 'hrms.recentPages';
const LIMIT = 6;

/** Pages opened lately, newest first, kept in this browser (the All modules panel and search). */
@Injectable({ providedIn: 'root' })
export class RecentPagesService {
  readonly pages = signal<readonly RecentPage[]>(this.load());

  record(url: string, title: string): void {
    const path = url.split(/[?#]/)[0];
    if (!title || path === '/' || path.startsWith('/login') || path === '/forbidden') return;
    this.pages.update((pages) =>
      [{ url, title }, ...pages.filter((p) => p.url !== url)].slice(0, LIMIT),
    );
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.pages()));
    } catch {
      // Storage full or blocked: the list still works for this visit.
    }
  }

  private load(): RecentPage[] {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as unknown;
      return Array.isArray(raw)
        ? raw
            .filter(
              (p): p is RecentPage => typeof p?.url === 'string' && typeof p?.title === 'string',
            )
            .slice(0, LIMIT)
        : [];
    } catch {
      return [];
    }
  }
}
