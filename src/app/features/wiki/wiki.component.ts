import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { afterNextRender, ChangeDetectionStrategy, Component, ElementRef, inject, input } from '@angular/core';
import { BALANCE } from '../../shared/config/balance.config';
import { DANGER_RANGE_TILES } from '../../shared/lib/multiplayer/floor-state';
import { TranslationService } from '@singularity/ngx-utils';
import { WIKI_SECTIONS } from './wiki.content';
import { WikiDiscussionComponent } from './wiki-discussion/wiki-discussion.component';

@Component({
    selector: 'app-wiki',
    imports: [NgTemplateOutlet, WikiDiscussionComponent],
    templateUrl: './wiki.component.html',
    styleUrl: './wiki.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(click)': 'followJournalLink($event)', lang: 'en', '[class.journal-embedded]': 'embedded()' },
})
export class WikiComponent {
    readonly embedded = input(false);
    readonly section = input('');
    protected readonly sections = WIKI_SECTIONS;
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly translation = inject(TranslationService);
    protected journalLanguage(): string { return this.translation.getCurrentLang() || 'en'; }
    protected t(key: string): string { return this.translation.instant(key, { range: DANGER_RANGE_TILES, seconds: BALANCE.coopTurnTimeoutMs / 1000 }); }

    protected followJournalLink(event: MouseEvent): void {
        if (!this.embedded()) return;
        const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
        if (!anchor) return;
        const url = new URL(anchor.href, this.document.location.href);
        if (url.origin === this.document.location.origin && url.pathname === '/wiki') {
            event.preventDefault();
            this.scrollTo(url.hash.slice(1));
        }
    }

    private scrollTo(id: string): void {
        const target = [...this.element.nativeElement.querySelectorAll<HTMLElement>('[id]')]
            .find(element => element.id === id) ?? this.element.nativeElement.querySelector<HTMLElement>('#wiki-title');
        target?.focus({ preventScroll: true });
        target?.scrollIntoView();
    }
    private readonly document = inject(DOCUMENT);

    constructor() {
        // Native fragment links handle subsequent navigation. On a direct
        // /wiki#flowers load the lazy component must exist before scrolling.
        afterNextRender(() => {
            if (this.embedded()) { this.scrollTo(this.section() || 'wiki-title'); return; }
            const id = this.document.location.hash.slice(1);
            const target = this.document.getElementById(id || 'wiki-title');
            target?.focus({ preventScroll: true });
            if (id) target?.scrollIntoView();
        });
    }
}
