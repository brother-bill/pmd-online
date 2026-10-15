import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject } from '@angular/core';
import { WIKI_SECTIONS } from './wiki.content';
import { WikiDiscussionComponent } from './wiki-discussion/wiki-discussion.component';

@Component({
    selector: 'app-wiki',
    imports: [NgTemplateOutlet, WikiDiscussionComponent],
    templateUrl: './wiki.component.html',
    styleUrl: './wiki.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { lang: 'en', '(click)': 'followWikiLink($event)' },
})
export class WikiComponent {
    protected readonly sections = WIKI_SECTIONS;
    private readonly document = inject(DOCUMENT);
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

    private scrollOwner(): HTMLElement {
        return this.element.nativeElement.parentElement?.closest<HTMLElement>('[data-pmd-scroll-region]')
            ?? this.element.nativeElement;
    }

    /** Focus names the destination; only the reader's declared owner scrolls. */
    private scrollTo(id: string): void {
        const host = this.element.nativeElement;
        const target = [...host.querySelectorAll<HTMLElement>('[id]')].find(node => node.id === id)
            ?? host.querySelector<HTMLElement>('#wiki-title');
        if (!target) return;
        const owner = this.scrollOwner();
        target.focus({ preventScroll: true });
        const padding = parseFloat(this.document.defaultView?.getComputedStyle(owner).scrollPaddingTop ?? '') || 0;
        owner.scrollTop = Math.max(0, owner.scrollTop + target.getBoundingClientRect().top
            - owner.getBoundingClientRect().top - owner.clientTop - padding);
    }

    protected followWikiLink(event: MouseEvent): void {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
        if (!anchor || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return;
        const url = new URL(anchor.href, this.document.location.href);
        if (url.origin !== this.document.location.origin || url.pathname !== '/wiki' || !url.hash) return;
        event.preventDefault();
        const view = this.document.defaultView;
        // Embedded readers keep their enclosing page URL. Standalone links
        // preserve normal Back/Forward and the discussion's hash-driven tab.
        if (view && this.scrollOwner() === this.element.nativeElement && url.hash !== view.location.hash) {
            const oldURL = view.location.href;
            view.history.pushState(view.history.state, '', url.pathname + url.search + url.hash);
            view.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: view.location.href }));
        } else {
            this.scrollTo(url.hash.slice(1));
        }
    }

    constructor() {
        const view = this.document.defaultView;
        if (view) {
            const onHashChange = () => this.scrollTo(view.location.hash.slice(1));
            const onResize = () => {
                const active = this.document.activeElement;
                if (active instanceof HTMLElement && active.id && this.element.nativeElement.contains(active)) {
                    this.scrollTo(active.id);
                }
            };
            view.addEventListener('hashchange', onHashChange);
            view.addEventListener('resize', onResize);
            inject(DestroyRef).onDestroy(() => {
                view.removeEventListener('hashchange', onHashChange);
                view.removeEventListener('resize', onResize);
            });
        }
        // Lazy content must exist before handling a direct fragment. Never
        // scrollIntoView: it also scrolls hidden outer document ancestors.
        afterNextRender(() => {
            const id = this.document.location.hash.slice(1);
            if (id) this.scrollTo(id);
            else this.element.nativeElement.querySelector<HTMLElement>('#wiki-title')?.focus({ preventScroll: true });
        });
    }
}
