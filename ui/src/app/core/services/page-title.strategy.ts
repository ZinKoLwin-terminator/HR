import { Injectable, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { APP_CONFIG } from '../configuration/app-config';
import { RecentPagesService } from './recent-pages.service';

/** Sets the browser tab title to "<Page> · <App name>". */
@Injectable({ providedIn: 'root' })
export class PageTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly config = inject(APP_CONFIG);
  private readonly recent = inject(RecentPagesService);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const page = this.buildTitle(snapshot);
    this.title.setTitle(page ? `${page} · ${this.config.appName}` : this.config.appName);
    if (page) {
      this.recent.record(snapshot.url, page);
    }
  }
}
