import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { afterNextRender, ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { WIKI_SECTIONS } from './wiki.content';
import { WikiDiscussionComponent } from './wiki-discussion/wiki-discussion.component';

@Component({
    selector: 'app-wiki',
    imports: [NgTemplateOutlet, WikiDiscussionComponent],
    templateUrl: './wiki.component.html',
    styleUrl: './wiki.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { lang: 'en' },
})
export class WikiComponent {
    protected readonly sections = WIKI_SECTIONS;
    private readonly document = inject(DOCUMENT);

    constructor() {
        // Native fragment links handle subsequent navigation. On a direct
        // /wiki#flowers load the lazy component must exist before scrolling.
        afterNextRender(() => {
            const id = this.document.location.hash.slice(1);
            const target = this.document.getElementById(id || 'wiki-title');
            target?.focus({ preventScroll: true });
            if (id) target?.scrollIntoView();
        });
    }
}
