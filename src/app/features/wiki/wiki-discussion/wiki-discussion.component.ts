import { DOCUMENT } from '@angular/common';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    effect,
    inject,
    signal,
} from '@angular/core';
import { Tab, TabContent, TabList, TabPanel, Tabs } from '@angular/aria/tabs';
import { TranslationService } from '@singularity/ngx-utils';
import { WikiCommentsComponent } from '../wiki-comments/wiki-comments.component';
import { WikiPatchNotesComponent } from '../wiki-patch-notes/wiki-patch-notes.component';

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
 * is deferred (`ngTabContent`) so a reader who never opens Patch notes never
 * fetches them.
 *
 * **The URL hash follows the selection**, so a tab can be shared as a link:
 * `/wiki#patch-notes` opens that tab, choosing a tab rewrites the hash with
 * `history.replaceState` (a tab switch is not a page a Back press should
 * step through), and a fragment link elsewhere on the page that names a tab
 * selects it. With no hash, or a hash naming a wiki section, Comments is
 * selected and the hash is left alone until a tab is actually chosen.
 *
 * **Nothing animates.** A panel swap is an instant show/hide for every reader,
 * so there is no motion for `prefers-reduced-motion` to turn off.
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

    constructor() {
        const view = this.document.defaultView;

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

        // Hash → tab, for a fragment link followed without a reload.
        if (view) {
            const onHashChange = () => {
                const tab = tabFromHash(this.document.location.hash);
                if (tab) this.selected.set(tab);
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

    /** `ngTabList`'s two-way `selectedTab` speaks `string | undefined`. */
    protected onSelect(tab: string | undefined): void {
        const known = tab ? tabFromHash(tab) : null;
        if (known) this.selected.set(known);
    }
}
