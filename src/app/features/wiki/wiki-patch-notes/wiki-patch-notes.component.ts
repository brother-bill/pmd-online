import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    SecurityContext,
    afterRenderEffect,
    computed,
    effect,
    inject,
    signal,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { DomSanitizer } from '@angular/platform-browser';
import { TranslationService } from '@singularity/ngx-utils';
import type { PatchNote, PatchNotePage, WikiVoteTally } from '@singularity/pmd-contracts';
import { PatchNotesService } from './patch-notes.service';
import { PATCH_NOTE_ANCHOR_CLASS, patchNoteAnchorPrefix, renderPatchNoteMarkdown } from './patch-note-markdown';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { WikiVoteComponent } from '../wiki-votes/wiki-vote.component';
import { WikiVotesService } from '../wiki-votes/wiki-votes.service';

/** A note as the panel draws it: the body already rendered and sanitised. */
interface RenderedNote {
    readonly note: PatchNote;
    readonly html: string;
    readonly hasDetails: boolean;
}

/**
 * The wiki's Patch notes (owner, 2026-09-23): every published release of
 * the game, newest first, from the public mirror of its GitHub Releases.
 *
 * A note's body is the owner's markdown, verbatim and unsanitised by contract.
 * It reaches the page through TWO gates: `renderPatchNoteMarkdown`, which
 * escapes everything and writes only an allowlist of tags, and then Angular's
 * `DomSanitizer`, which is the backstop if the first ever grows a hole. The
 * `[innerHTML]` binding would sanitise again on its own; asking explicitly
 * here is what makes the rendered string the thing a spec can inspect.
 *
 * Like the rest of the wiki, this is a plain web page outside the game's
 * canvas: one ordered list of `article`s, each titled by an h3 under the
 * section's h2, native buttons, and one polite status line — no gamepad walk.
 *
 * **Votes** (#4263): each note carries a `WikiVoteComponent` under its
 * meta line, a group named for the note's title, on
 * `{ kind: 'patch_note', tag }`: no optimistic counts, a guest sees the
 * counts as text, and no `votes` draws nothing. A tally the server answers goes into the list on screen AND into the
 * service's kept first page, so the next visit draws today's count.
 *
 * **Anchors** (2026-12-09): a numbered note's lettered sections and numbered
 * items (`## A. New`, `- **A3.** …`, written by api-time) get ids,
 * `pn-<slug>-a` and `pn-<slug>-a3`, so a feedback reply or a player can link
 * `/wiki#pn-<slug>-a3` and land on the item. The renderer marks them with a
 * class, because the sanitiser drops `id`; {@link placeAnchors} sets each id
 * (with `tabindex="-1"`, so the wiki's scroll can focus it, and
 * `data-lib-cursor`, so the game focus ring outlines it) after render. The
 * notes load after the page, so the wiki's own fragment handling has run by
 * then: once a `#pn-…` fragment's target exists, this asks the wiki to scroll
 * to it again, with the same `hashchange` its own links send.
 */
@Component({
    imports: [LibGameButtonDirective, WikiVoteComponent],
    selector: 'app-wiki-patch-notes',
    templateUrl: './wiki-patch-notes.component.html',
    styleUrl: './wiki-patch-notes.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WikiPatchNotesComponent {
    private readonly patchNotes = inject(PatchNotesService);
    private readonly trans = inject(TranslationService);
    private readonly sanitizer = inject(DomSanitizer);
    private readonly votes = inject(WikiVotesService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly document = inject(DOCUMENT);
    /** The `#pn-…` fragment already scrolled to, so a re-render does not scroll the reader back. */
    private scrolledTo: string | null = null;

    private readonly notes = signal<readonly PatchNote[]>([]);
    protected readonly cursor = signal<string | null>(null);
    protected readonly hasMore = signal(false);
    protected readonly loading = signal(false);
    /** True once a read came back empty-handed; drives the retry line. */
    protected readonly unreachable = signal(false);
    /** The polite live region's line once nothing is loading: a vote's outcome or refusal. */
    protected readonly notice = signal('');
    /** A guest sees the counts and has nothing to press. */
    protected readonly signedIn = computed(() => this.votes.signedIn);

    /**
     * Tallies the server answered since the list was drawn, by tag. Kept
     * beside the notes rather than written into them so that a vote does not
     * re-render every note's markdown.
     */
    private readonly tallies = signal<ReadonlyMap<string, WikiVoteTally>>(new Map());

    protected readonly rendered = computed<readonly RenderedNote[]>(() => {
        const newTabLabel = this.t('story.wiki.patchNotes.opensInNewTab');
        return this.notes().map(note => ({
            note,
            html: this.renderBody(note, newTabLabel),
            hasDetails: note.body.trim().length > 0,
        }));
    });

    constructor() {
        // A first page already in hand (the discussion warmed it, or the
        // notes were drawn before) is drawn in the FIRST render: no "Loading…"
        // frame and no read. Otherwise read it.
        const head = this.patchNotes.firstPageInHand();
        if (head) this.show(head);
        else void this.reload();

        // Signing in or out on the page changes every note's `mine` (a
        // guest's is always null), so the list is read again for the new
        // viewer. The service keeps its first
        // page per viewer, so this is a real read. First run skipped: the
        // lines above already drew page one.
        afterRenderEffect(() => {
            this.rendered();
            this.placeAnchors();
        });

        let wasSignedIn = this.signedIn();
        effect(() => {
            const signedIn = this.signedIn();
            if (signedIn === wasSignedIn) return;
            wasSignedIn = signedIn;
            void this.reload();
        });
    }

    // ─── i18n ───

    protected get lang(): string {
        return this.trans.getCurrentLang() || 'en';
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.trans.instant(key, params) as string;
    }

    /**
     * The release date in the reader's language — the date alone, because a
     * patch is a day, not a moment. `datetime` on the element carries the
     * full stamp for anything that wants it.
     */
    protected published(iso: string): string {
        const when = new Date(iso);
        if (Number.isNaN(when.getTime())) return '';
        return new Intl.DateTimeFormat(this.lang, { dateStyle: 'long' }).format(when);
    }

    /** A note whose title is only its tag does not print the tag twice. */
    protected showsTag(note: PatchNote): boolean {
        return note.title !== note.tag;
    }

    /** An id-safe form of a tag (`2026.09.23+abc1234` has a `+` and dots). */
    protected slug(tag: string): string {
        return tag.replace(/[^A-Za-z0-9_-]/g, '-');
    }

    // ─── reading ───

    /** First page — also the retry, which is why it resets the list. */
    protected async reload(): Promise<void> {
        this.notice.set('');
        this.loading.set(true);
        const page = await this.patchNotes.listNotes();
        this.loading.set(false);
        if (!page) {
            this.unreachable.set(true);
            return;
        }
        this.show(page);
    }

    /** A first page onto the screen, replacing whatever was there. */
    private show(page: PatchNotePage): void {
        this.unreachable.set(false);
        this.tallies.set(new Map());
        this.notes.set(page.items);
        this.cursor.set(page.nextCursor);
        this.hasMore.set(page.hasMore);
    }

    /** Next page, appended — keyset, so nothing repeats or goes missing. */
    protected async loadMore(): Promise<void> {
        if (this.loading()) return;
        // A vote's line is about the vote, not this read: it does not come
        // back (and get announced again) once the page has loaded.
        this.notice.set('');
        this.loading.set(true);
        const page = await this.patchNotes.listNotes(this.cursor());
        this.loading.set(false);
        if (!page) {
            this.unreachable.set(true);
            return;
        }
        this.unreachable.set(false);
        this.notes.update(current => [...current, ...page.items]);
        this.cursor.set(page.nextCursor);
        this.hasMore.set(page.hasMore);
    }

    // ─── votes ───

    /** The note's tally: the server's latest answer to a vote, else the read's. */
    protected votesOn(note: PatchNote): WikiVoteTally | undefined {
        return this.tallies().get(note.tag) ?? note.votes;
    }

    /** The server's tally after a vote, onto the screen and into the kept first page. */
    protected onVoted(tag: string, votes: WikiVoteTally): void {
        this.tallies.update(current => new Map(current).set(tag, votes));
        this.patchNotes.recordVotes(tag, votes);
    }

    protected announce(message: string): void {
        this.notice.set(message);
    }

    /**
     * Markdown → allowlisted HTML → Angular's sanitiser. A note's `#` lands at
     * h4: the page is h1, this section h2, the note's own title h3.
     */
    private renderBody(note: PatchNote, newTabLabel: string): string {
        const html = renderPatchNoteMarkdown(note.body, {
            topHeadingLevel: 4,
            newTabLabel,
            anchorPrefix: patchNoteAnchorPrefix(note.tag),
        });
        return this.sanitizer.sanitize(SecurityContext.HTML, html) ?? '';
    }

    /**
     * Each marked anchor target's id, from its `pn-anchor-<id>` class; then,
     * when the page's fragment names one of this list's ids and it has not
     * been scrolled to yet, the wiki's `hashchange`, which scrolls there.
     */
    private placeAnchors(): void {
        const root = this.host.nativeElement;
        const marker = `${PATCH_NOTE_ANCHOR_CLASS}-`;
        for (const node of root.querySelectorAll<HTMLElement>(`.${PATCH_NOTE_ANCHOR_CLASS}`)) {
            const id = [...node.classList].find(name => name.startsWith(marker))?.slice(marker.length);
            if (!id || node.id === id) continue;
            node.id = id;
            node.tabIndex = -1;
            // The shared game focus ring draws on it, so the item a link
            // opened at is outlined (no focus style of this component's own).
            node.setAttribute('data-lib-cursor', '');
        }
        const fragment = safeDecode(this.document.location.hash.slice(1));
        if (!fragment.startsWith('pn-') || fragment === this.scrolledTo) return;
        if (![...root.querySelectorAll('[id]')].some(node => node.id === fragment)) return;
        this.scrolledTo = fragment;
        this.document.defaultView?.dispatchEvent(new HashChangeEvent('hashchange'));
    }
}

function safeDecode(text: string): string {
    try {
        return decodeURIComponent(text);
    } catch {
        return text;
    }
}
