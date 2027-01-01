import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import {
    afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, input, signal, viewChild,
    type OnInit,
} from '@angular/core';
import { injectText } from '../../core/services/i18n/inject-text';
import { BALANCE } from '../../shared/config/balance.config';
import { DANGER_RANGE_TILES } from '../multiplayer/lib/floor-state';
import { TranslationService } from '@singularity/ngx-utils';
import { WIKI_SECTIONS } from './wiki.content';
import { inWikiOrder, wikiSectionGroups } from './wiki-groups';
import { DUNGEON_MYSTERY_URL, floorGenerationView, resolveWikiText, type WikiText } from './lib/floor-generation';
import { searchWiki } from './lib/wiki-search';
import type { WikiArt, WikiFigure, WikiGalleryFigure } from './wiki.models';
import { WikiArtComponent } from './wiki-art/wiki-art.component';
import { WIKI_MEDIA, WIKI_MEDIA_MOTION_QUERY, wikiMediaLoop, wikiMediaStill } from './wiki-media';
import { applyWikiReaderHead } from './wiki-head';
import { WikiDiscussionComponent } from './wiki-discussion/wiki-discussion.component';
import { WikiPlantingGuideButtonComponent } from './planting-guide-button/planting-guide-button.component';
import { WikiSpawnFinderComponent } from './spawn-finder/spawn-finder.component';
import { PlantingTimelapseComponent } from '../home/ui/planting-timelapse/planting-timelapse.component';
import { DamageCalculatorComponent } from './damage-calculator/damage-calculator.component';
import { fragmentSectionId } from './damage-calculator/calculator-link';
import { WikiMoveListComponent } from './move-list/move-list.component';
import { linkedMove, MOVES_SECTION_ID } from './move-list/move-link';

/** How many search results the reader lists at once; the status line says when there are more. */
export const WIKI_SEARCH_LIMIT = 20;

@Component({
    selector: 'app-wiki',
    imports: [
        DamageCalculatorComponent,
        NgTemplateOutlet,
        PlantingTimelapseComponent,
        WikiArtComponent,
        WikiDiscussionComponent,
        WikiMoveListComponent,
        WikiPlantingGuideButtonComponent,
        WikiSpawnFinderComponent,
    ],
    templateUrl: './wiki.component.html',
    styleUrl: './wiki.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { lang: 'en', '(click)': 'followWikiLink($event)', '[class.journal-embedded]': 'embedded()' },
})
export class WikiComponent implements OnInit {
    private readonly lookup = injectText();
    readonly embedded = input(false);
    readonly section = input('');
    private readonly translation = inject(TranslationService);
    protected journalLanguage(): string { return this.translation.getCurrentLang() || 'en'; }
    protected t(key: string): string { return this.lookup(key, { range: DANGER_RANGE_TILES, seconds: BALANCE.coopTurnTimeoutMs / 1000 }); }
    /** The page's sections and the list of them, both in the order of the table of groups (`wiki-groups.ts`). */
    protected readonly sections = inWikiOrder(WIKI_SECTIONS);
    protected readonly sectionGroups = wikiSectionGroups(WIKI_SECTIONS);
    /**
     * The search field's text (`lib/wiki-search.ts`). Its results are links
     * to `/wiki#<section>`, which `followWikiLink` already scrolls to, in the
     * Journal as on /wiki. The field never takes focus by itself.
     */
    protected readonly searchQuery = signal('');
    protected readonly searchHits = computed(() => searchWiki(this.searchQuery(), this.sections));
    protected readonly searchShown = computed(() => this.searchHits().slice(0, WIKI_SEARCH_LIMIT));
    /** The one polite status line: empty until something is typed, then the count. */
    protected readonly searchStatus = computed(() => {
        const query = this.searchQuery().trim();
        if (!query) return '';
        const count = this.searchHits().length;
        if (count === 0) return this.searchText('story.wiki.search.status.none', { query });
        if (count === 1) return this.searchText('story.wiki.search.status.one');
        if (count > WIKI_SEARCH_LIMIT) return this.searchText('story.wiki.search.status.more', { count, shown: WIKI_SEARCH_LIMIT });
        return this.searchText('story.wiki.search.status.many', { count });
    });
    protected searchText(key: string, params?: Record<string, unknown>): string {
        return String(this.translation.instant(key, params));
    }
    private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');

    protected onSearchInput(event: Event): void {
        this.searchQuery.set((event.target as HTMLInputElement).value);
    }

    /**
     * Escape anywhere in the search (the field or a result) clears it and
     * puts focus back in the field. With nothing typed it does nothing here,
     * so in the Journal the dialog's own Escape still closes it.
     */
    protected onSearchEscape(event: Event): void {
        const field = this.searchInput()?.nativeElement;
        if (!this.searchQuery() && !field?.value) return;
        event.preventDefault();
        event.stopPropagation();
        this.searchQuery.set('');
        if (field) {
            field.value = '';
            field.focus();
        }
    }
    /**
     * "How floors are generated" in the player's language (`lib/floor-generation.ts`),
     * read once like `t()`; its table goes through the page's own table block.
     */
    protected readonly floorGeneration = floorGenerationView((key, params) => String(this.translation.instant(key, params)));
    /** A keyed line in the player's language. */
    protected words(text: WikiText): string {
        return resolveWikiText(text, (key, params) => String(this.translation.instant(key, params)));
    }
    protected readonly dungeonMysteryUrl = DUNGEON_MYSTERY_URL;
    protected readonly motionQuery = WIKI_MEDIA_MOTION_QUERY;
    /** A capture figure's files and alt key (`WIKI_MEDIA`); null for any other kind. */
    protected captureOf(figure: WikiFigure): { still: string; loop: string | null; width: number; height: number; altKey: string } | null {
        if (figure.kind !== 'capture') return null;
        const media = WIKI_MEDIA[figure.media];
        return { still: wikiMediaStill(media), loop: wikiMediaLoop(media), width: media.width, height: media.height, altKey: media.altKey };
    }
    /** A gallery figure, or null for any other kind. */
    protected galleryOf(figure: WikiFigure): WikiGalleryFigure | null {
        return figure.kind === 'gallery' ? figure : null;
    }
    /** A gallery tile's pictures: a portrait large, its item beside it smaller, a lone item in between. */
    protected artSize(art: WikiArt, first: boolean): number {
        return art.kind === 'species' ? 4 : first ? 3 : 2;
    }
    private readonly document = inject(DOCUMENT);
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly sectionNav = viewChild<ElementRef<HTMLElement>>('sectionNav');
    /**
     * True while the whole section nav fits the page's own scrollport, which
     * is the only time it is sticky. The nav never scrolls inside itself
     * (owner, 2026-11-18), so a nav taller than the screen stays in the
     * page's flow and the page's scroll reaches its last link.
     */
    protected readonly navPinned = signal(false);

    private scrollOwner(): HTMLElement {
        return this.element.nativeElement.parentElement?.closest<HTMLElement>('[data-pmd-scroll-region]')
            ?? this.element.nativeElement;
    }

    /**
     * Focus names the destination; only the reader's declared owner scrolls.
     * A calculator link (`damage-calculator?a=…`) names its section, and so
     * does a move's (`moves?move=…`), which the move list then opens.
     */
    private scrollTo(fragment: string): void {
        const id = fragmentSectionId(fragment);
        const move = linkedMove(fragment);
        if (move) this.moveLink.set({ move });
        const host = this.element.nativeElement;
        const target = [...host.querySelectorAll<HTMLElement>('[id]')].find(node => node.id === id)
            ?? host.querySelector<HTMLElement>('#wiki-title');
        if (!target) return;
        const owner = this.scrollOwner();
        this.measureSections();
        target.focus({ preventScroll: true });
        const padding = parseFloat(this.document.defaultView?.getComputedStyle(owner).scrollPaddingTop ?? '') || 0;
        const rendered = target.getBoundingClientRect().top - owner.getBoundingClientRect().top;
        owner.scrollTop = Math.max(0, owner.scrollTop + rendered / this.renderedScaleY(owner)
            - owner.clientTop - padding);
    }

    /** The move the last move link asked for (`move-list/`). */
    protected readonly moveLink = signal<{ readonly move: string } | null>(null);

    /**
     * The list has opened the linked move: go to it, unless the reader has
     * left the heading the link landed on while the list was loading.
     */
    protected showLinkedMove(buttonId: string): void {
        if (this.document.activeElement?.id === MOVES_SECTION_ID) this.scrollTo(buttonId);
    }

    /**
     * Rendered px per layout px at `node`. Rects come out after every
     * ancestor transform; scrollTop does not. The Journal scrolls to its
     * section in its first render, while `pmd-dialog-in` still holds the
     * dialog at scale(0.96), and that 4% of a section 80,000px down left
     * the target 3,000px below the fold (CI run 39254168907).
     */
    private renderedScaleY(node: HTMLElement): number {
        const view = this.document.defaultView;
        let scale = 1;
        for (let at: Element | null = node; at && view; at = at.parentElement) {
            const transform = view.getComputedStyle(at).transform;
            if (transform && transform !== 'none') scale *= new DOMMatrixReadOnly(transform).d;
        }
        return scale || 1;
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
        // preserve normal Back/Forward.
        if (view && !this.embedded() && this.scrollOwner() === this.element.nativeElement && url.hash !== view.location.hash) {
            const oldURL = view.location.href;
            view.history.pushState(view.history.state, '', url.pathname + url.search + url.hash);
            view.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: view.location.href }));
        } else {
            this.scrollTo(url.hash.slice(1));
        }
    }

    /** Sticky needs the nav plus its 1rem gap above and below to fit. */
    private measureNav(): void {
        const host = this.element.nativeElement;
        const nav = this.sectionNav()?.nativeElement;
        const view = this.document.defaultView;
        if (!nav || !view || this.embedded() || this.scrollOwner() !== host) { this.navPinned.set(false); return; }
        const rem = parseFloat(view.getComputedStyle(this.document.documentElement).fontSize) || 16;
        this.navPinned.set(host.clientHeight > 0 && nav.offsetHeight + 2 * rem <= host.clientHeight);
    }

    /** Re-measure whenever the screen or the nav changes size: a resize, zoom or text size. */
    private watchNavFit(destroyRef: DestroyRef): void {
        const view = this.document.defaultView;
        const nav = this.sectionNav()?.nativeElement;
        this.measureNav();
        if (!view?.ResizeObserver || !nav) return;
        const observer = new view.ResizeObserver(() => this.measureNav());
        observer.observe(this.element.nativeElement);
        observer.observe(nav);
        destroyRef.onDestroy(() => observer.disconnect());
    }

    /** Each section's size when the reader's place was last worked out, in layout px. */
    private readonly sectionSizes = new Map<HTMLElement, { width: number; height: number }>();

    private measureSections(): void {
        for (const section of this.sectionSizes.keys()) {
            this.sectionSizes.set(section, { width: section.offsetWidth, height: section.offsetHeight });
        }
    }

    /**
     * Keep the reader's place when a section above it grows. The move list
     * is first on the page and draws after it, so a link followed before
     * then ended ~1,700px above its section (measured with scroll anchoring
     * off). A browser with scroll anchoring does this itself; Safari has
     * long had none. A change of width is a resize, which `onResize` answers.
     */
    private holdPlace(sections: Iterable<HTMLElement>): void {
        const owner = this.scrollOwner();
        const style = this.document.defaultView?.getComputedStyle(owner) as { overflowAnchor?: string } | undefined;
        const ownerTop = owner.getBoundingClientRect().top;
        const scale = this.renderedScaleY(owner);
        // Page order: a section lower down has moved by every change above it.
        let moved = 0;
        let grown = 0;
        for (const section of sections) {
            const before = this.sectionSizes.get(section);
            const now = { width: section.offsetWidth, height: section.offsetHeight };
            this.sectionSizes.set(section, now);
            if (!before || before.width !== now.width || before.height === now.height) continue;
            const change = now.height - before.height;
            moved += change;
            // Wholly above the screen before it changed: the reader was past it.
            if ((section.getBoundingClientRect().bottom - ownerTop) / scale - moved <= 0) grown += change;
        }
        if (grown !== 0 && style?.overflowAnchor !== 'auto') owner.scrollTop += grown;
    }

    private watchSections(destroyRef: DestroyRef): void {
        const view = this.document.defaultView;
        if (!view?.ResizeObserver) return;
        const observer = new view.ResizeObserver(entries => this.holdPlace(entries.map(entry => entry.target as HTMLElement)));
        for (const section of this.element.nativeElement.querySelectorAll<HTMLElement>('main > section')) {
            this.sectionSizes.set(section, { width: section.offsetWidth, height: section.offsetHeight });
            observer.observe(section);
        }
        destroyRef.onDestroy(() => observer.disconnect());
    }

    private readonly destroyRef = inject(DestroyRef);

    /** As the page at `/wiki` (not the Journal's), the reader's own title, description and canonical. */
    ngOnInit(): void {
        if (this.embedded()) return;
        this.destroyRef.onDestroy(applyWikiReaderHead(this.document, key => this.translation.instant(key)));
    }

    constructor() {
        const destroyRef = this.destroyRef;
        const view = this.document.defaultView;
        if (view) {
            const onHashChange = () => { if (!this.embedded()) this.scrollTo(view.location.hash.slice(1)); };
            const onResize = () => {
                const active = this.document.activeElement;
                if (active instanceof HTMLElement && active.id && this.element.nativeElement.contains(active)) {
                    this.scrollTo(active.id);
                }
            };
            view.addEventListener('hashchange', onHashChange);
            view.addEventListener('resize', onResize);
            destroyRef.onDestroy(() => {
                view.removeEventListener('hashchange', onHashChange);
                view.removeEventListener('resize', onResize);
            });
        }
        // Lazy content must exist before handling a direct fragment. Never
        // scrollIntoView: it also scrolls hidden outer document ancestors.
        afterNextRender(() => {
            this.watchNavFit(destroyRef);
            this.watchSections(destroyRef);
            if (this.embedded()) { this.scrollTo(this.section() || 'wiki-title'); return; }
            const id = this.document.location.hash.slice(1);
            if (id) this.scrollTo(id);
            else this.element.nativeElement.querySelector<HTMLElement>('#wiki-title')?.focus({ preventScroll: true });
        });
    }
}
