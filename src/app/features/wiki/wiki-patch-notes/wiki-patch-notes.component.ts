import {
    ChangeDetectionStrategy,
    Component,
    SecurityContext,
    computed,
    effect,
    inject,
    signal,
} from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { TranslationService } from '@singularity/ngx-utils';
import type { PatchNote, PatchNotePage, WikiVoteTally } from '@singularity/pmd-contracts';
import { PatchNotesService } from './patch-notes.service';
import { renderPatchNoteMarkdown } from './patch-note-markdown';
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
 * The wiki's Patch notes tab (owner, 2026-09-23): every published release of
 * the game, newest first, from the public mirror of its GitHub Releases.
 *
 * A note's body is the owner's markdown, verbatim and unsanitised by contract.
 * It reaches the page through TWO gates: `renderPatchNoteMarkdown`, which
 * escapes everything and writes only an allowlist of tags, and then Angular's
 * `DomSanitizer`, which is the backstop if the first ever grows a hole. The
 * `[innerHTML]` binding would sanitise again on its own; asking explicitly
 * here is what makes the rendered string the thing a spec can inspect.
 *
 * Like the comments beside it, this is a plain web page outside the game's
 * canvas: one ordered list of `article`s, each titled by an h3 under the
 * section's h2, native buttons, and one polite status line — no gamepad walk.
 *
 * **Votes** (#4263): each note carries the comments' `WikiVoteComponent`
 * under its meta line, a group named for the note's title, on
 * `{ kind: 'patch_note', tag }`. The rules are the comments' own (no
 * optimistic counts, a guest sees the counts as text, no `votes` draws
 * nothing), less one: nobody wrote a patch note here, so there is no "own"
 * case. A tally the server answers goes into the list on screen AND into the
 * service's kept first page, so the next visit draws today's count.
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
            html: this.renderBody(note.body, newTabLabel),
            hasDetails: note.body.trim().length > 0,
        }));
    });

    /**
     * Settled = showing something that is not "Loading…": notes, the empty
     * line or the unreachable line. The tab container holds the section's
     * height until a panel it swaps to has settled (#4263).
     */
    readonly settled = computed(() => this.notes().length > 0 || !this.loading());

    constructor() {
        // A first page already in hand (the discussion warmed it, or this
        // panel was shown before) is drawn in the FIRST render: no "Loading…"
        // frame and no read. Otherwise read it.
        const head = this.patchNotes.firstPageInHand();
        if (head) this.show(head);
        else void this.reload();

        // Signing in or out on the page changes every note's `mine` (a
        // guest's is always null), so the list is read again for the new
        // viewer, as the comments beside it are. The service keeps its first
        // page per viewer, so this is a real read. First run skipped: the
        // lines above already drew page one.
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
    private renderBody(body: string, newTabLabel: string): string {
        const html = renderPatchNoteMarkdown(body, { topHeadingLevel: 4, newTabLabel });
        return this.sanitizer.sanitize(SecurityContext.HTML, html) ?? '';
    }
}
