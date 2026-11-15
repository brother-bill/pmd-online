import { DOCUMENT } from '@angular/common';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    afterRenderEffect,
    effect,
    inject,
    signal,
    viewChild,
    viewChildren,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { Tab, TabContent, TabList, TabPanel, Tabs } from '@angular/aria/tabs';
import { TranslationService } from '@singularity/ngx-utils';
import { WikiCommentsComponent } from '../wiki-comments/wiki-comments.component';
import { WikiPatchNotesComponent } from '../wiki-patch-notes/wiki-patch-notes.component';
import { PatchNotesService } from '../wiki-patch-notes/patch-notes.service';

/**
 * The two tabs, by the fragment that opens each one. A tab's value IS its
 * element id, so `/wiki#patch-notes` names a real element: the wiki's own
 * direct-load handler (`WikiComponent`) focuses and scrolls to it with no
 * special case, and this component only has to select it.
 */
export const WIKI_DISCUSSION_TABS = ['comments', 'patch-notes'] as const;
export type WikiDiscussionTab = (typeof WIKI_DISCUSSION_TABS)[number];

const DEFAULT_TAB: WikiDiscussionTab = 'comments';

function tabFromHash(hash: string): WikiDiscussionTab | null {
    const id = hash.replace(/^#/, '');
    return (WIKI_DISCUSSION_TABS as readonly string[]).includes(id)
        ? (id as WikiDiscussionTab)
        : null;
}

/**
 * The foot of `/wiki`: **Comments | Patch notes** (owner, 2026-09-23).
 *
 * The tabs are Angular Aria's (`guidelines/frontend/a11y/angular-aria/
 * tabs.md`), not a hand-rolled copy: `role="tablist"`/`tab`/`tabpanel`,
 * `aria-selected`, `aria-controls`, roving tabindex, and Left/Right/Home/End
 * all come from `ngTabList`. Selection follows focus — both panels are cheap
 * once loaded and APG recommends it when they are — and each panel's content
 * is deferred (`ngTabContent`) so a panel is built the first time it is shown.
 *
 * **A switch never flickers** (#4263). Each panel is kept once built
 * (`preserveContent`), so switching back neither rebuilds it nor re-reads it.
 * The Patch notes' first page is warmed here, on mount, and kept by
 * `PatchNotesService`, so that panel usually draws its notes in its first
 * render. When it cannot (the read is still out), the panels' container keeps
 * the OUTGOING panel's height (`reservedHeight`) until the incoming panel has
 * settled — rows, an empty line or an unreachable line — so the section never
 * shrinks to a "Loading…" line under the reader and springs back.
 *
 * **The URL hash follows the selection**, so a tab can be shared as a link:
 * `/wiki#patch-notes` opens that tab, choosing a tab rewrites the hash with
 * `history.replaceState` (a tab switch is not a page a Back press should
 * step through), and a fragment link elsewhere on the page that names a tab
 * selects it. With no hash, or a hash naming a wiki section, Comments is
 * selected and the hash is left alone until a tab is actually chosen.
 *
 * **Nothing animates.** A panel swap is an instant show/hide for every reader,
 * and the held height is let go in one step, so there is no motion for
 * `prefers-reduced-motion` to turn off.
 *
 * **One reach past Aria's public surface**, and it is a workaround with a
 * spec on it: `ngTabList` (21.2) moves its roving "active" tab to the
 * selection only until the list is first focused. A deep link focuses the tab
 * the fragment names (the wiki does, and so does the browser for a followed
 * fragment link) BEFORE that sync lands, which left the old tab active — the
 * Tab stop on the wrong tab and ArrowLeft from Patch notes a dead key.
 * `keepActiveOnSelection` puts it back. Delete it when Aria does this itself.
 */
@Component({
    selector: 'app-wiki-discussion',
    imports: [
        Tabs,
        TabList,
        Tab,
        TabPanel,
        TabContent,
        WikiCommentsComponent,
        WikiPatchNotesComponent,
    ],
    templateUrl: './wiki-discussion.component.html',
    styleUrl: './wiki-discussion.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WikiDiscussionComponent {
    private readonly document = inject(DOCUMENT);
    private readonly trans = inject(TranslationService);

    protected readonly selected = signal<WikiDiscussionTab>(
        tabFromHash(this.document.location.hash) ?? DEFAULT_TAB,
    );

    private readonly tabList = viewChild.required(TabList);
    private readonly tabs = viewChildren(Tab);
    private readonly panels = viewChild.required<ElementRef<HTMLElement>>('panels');
    private readonly comments = viewChild(WikiCommentsComponent);
    private readonly patchNotes = viewChild(WikiPatchNotesComponent);

    /**
     * The outgoing panel's height, held as the panels' min-height while the
     * incoming panel has nothing to show yet; `null` = nothing held.
     */
    protected readonly reservedHeight = signal<number | null>(null);

    constructor() {
        const view = this.document.defaultView;

        // Warm the Patch notes' first page, so that tab usually opens drawn.
        void inject(PatchNotesService).listNotes();

        this.releaseHeightWhenSettled();

        // Tab → hash. Only when the hash says something else: a first render
        // with no hash leaves the URL exactly as the reader typed it.
        effect(() => {
            const tab = this.selected();
            const location = this.document.location;
            if ((tabFromHash(location.hash) ?? DEFAULT_TAB) === tab || !view) return;
            view.history.replaceState(
                view.history.state,
                '',
                `${location.pathname}${location.search}#${tab}`,
            );
        });

        this.keepActiveOnSelection();

        // Hash → tab, for a fragment link followed without a reload.
        if (view) {
            const onHashChange = () => {
                const tab = tabFromHash(this.document.location.hash);
                if (tab) this.select(tab);
            };
            view.addEventListener('hashchange', onHashChange);
            inject(DestroyRef).onDestroy(() =>
                view.removeEventListener('hashchange', onHashChange),
            );
        }
    }

    protected get lang(): string {
        return this.trans.getCurrentLang() || 'en';
    }

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }

    /**
     * Keep the list's roving "active" tab on the SELECTED one — see the class
     * header. A no-op for every keyboard or pointer move, which set both
     * together; it only ever acts when the selection arrived from the hash.
     */
    private keepActiveOnSelection(): void {
        afterRenderEffect(() => {
            const selected = this.tabs().find(tab => tab.selected());
            if (!selected || selected.active()) return;
            this.tabList()._pattern.inputs.activeItem.set(selected._pattern);
        });
    }

    /** `ngTabList`'s two-way `selectedTab` speaks `string | undefined`. */
    protected onSelect(tab: string | undefined): void {
        const known = tab ? tabFromHash(tab) : null;
        if (known) this.select(known);
    }

    /**
     * Every selection goes through here. It runs before the swap renders, so
     * the panels' box still measures the OUTGOING panel (the hidden one is
     * `display: none`), and that height is held until the incoming panel
     * settles.
     */
    private select(tab: WikiDiscussionTab): void {
        if (tab === this.selected()) return;
        const height = this.panels().nativeElement.getBoundingClientRect().height;
        this.reservedHeight.set(height > 0 ? height : null);
        this.selected.set(tab);
    }

    /**
     * Let the held height go once the shown panel has something to show. A
     * panel not built yet has not settled; it is built in the render after
     * its selection (`ngTabContent`), and its first render already says
     * whether it drew from memory.
     */
    private releaseHeightWhenSettled(): void {
        effect(() => {
            if (this.reservedHeight() === null) return;
            const panel = this.selected() === 'comments' ? this.comments() : this.patchNotes();
            if (panel?.settled()) this.reservedHeight.set(null);
        });
    }
}
