import { NgTemplateOutlet } from '@angular/common';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    signal,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { WIKI_COMMENT_LIMITS } from '@singularity/pmd-contracts';
import type { PatchNote, WikiComment, WikiVoteTally } from '@singularity/pmd-contracts';
import { WikiCommentsService } from './wiki-comments.service';
import type { WikiCommentRefusal } from './wiki-comments.service';
import { PatchNotesService } from '../wiki-patch-notes/patch-notes.service';
import { DEV_BUILD_VERSION } from '../../../core/services/build-version/build-version.service';
import { PortraitLoaderService } from '../../../shared/lib/portraits/portrait-loader.service';
import { loadSpeciesPortraitUrl } from '../../../shared/lib/portraits/species-portrait';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { WikiVoteComponent } from '../wiki-votes/wiki-vote.component';

/** One root's thread: what has been loaded of it, and whether it is showing. */
interface Thread {
    open: boolean;
    /** Flat and oldest-first, exactly as `…/:rootId/replies` returns it. */
    items: WikiComment[];
    cursor: string | null;
    hasMore: boolean;
    loading: boolean;
}

const CLOSED: Thread = Object.freeze({
    open: false,
    items: Object.freeze([]) as unknown as WikiComment[],
    cursor: null,
    hasMore: false,
    loading: false,
});

/**
 * Every refusal the transport can name, and the line the player reads for it.
 *
 * A table rather than a `switch` for one reason that matters to CI: the keys
 * are LITERALS in this file, so `validate:story-keys` sees them the same way
 * it sees any other `story.*` string. A key built as
 * `story.wiki.comments.error.${reason}` would be invisible to the scanner and
 * would ship a raw key into a player's face the first time a new refusal was
 * added — the failure mode doc 14 §3 exists to prevent.
 *
 * Three codes share `failed` deliberately. `comment_not_root` can only be
 * reached by a client that asked for a reply's thread (this one never does),
 * and a player cannot act on either it or an unnamed 500, so both get the
 * one line that says so honestly.
 */
const REFUSAL_KEYS: Record<WikiCommentRefusal, string> = {
    comment_cap_reached: 'story.wiki.comments.error.cap',
    comment_not_found: 'story.wiki.comments.error.gone',
    comment_not_yours: 'story.wiki.comments.error.notYours',
    comment_parent_deleted: 'story.wiki.comments.error.parentDeleted',
    comment_deleted: 'story.wiki.comments.error.alreadyDeleted',
    comment_not_root: 'story.wiki.comments.error.failed',
    comment_html: 'story.wiki.comments.error.html',
    patch_not_found: 'story.wiki.comments.error.patchNotFound',
    throttled: 'story.wiki.comments.error.throttled',
    signed_out: 'story.wiki.comments.error.signedOut',
    empty: 'story.wiki.comments.error.empty',
    too_long: 'story.wiki.comments.error.tooLong',
    failed: 'story.wiki.comments.error.failed',
    offline: 'story.wiki.comments.error.offline',
};

/**
 * What a page may show: never a deleted comment. The server already leaves
 * them out; this is the same rule held on the client, so a tombstone from a
 * server older than that rule is not drawn either.
 */
function live(items: readonly WikiComment[]): WikiComment[] {
    return items.filter(item => !item.deleted);
}

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

/**
 * The comment section at the bottom of `/wiki` (owner, 2026-09-21).
 *
 * **Reading needs nothing; writing needs the Google account.** A signed-out
 * visitor gets the whole list and one affordance that opens the sign-in dialog
 * the rest of the app already uses — there is no second login here, and there
 * is no "sign in to read" wall, because the wiki is a reference page and its
 * comments are part of the reference.
 *
 * **Gamepad is deliberately not wired here, and that is not an omission.**
 * Every other interactive surface in this app lives over the Phaser canvas and
 * answers `LibGamepadService`/`gamepad-poll`; `/wiki` is a plain web page
 * outside the transformed overlay, reached by URL and read in a browser tab.
 * A pad walk over it would be a second, weaker copy of the keyboard order the
 * browser already provides. What this section owes WCAG 2.2 AA it pays with
 * the platform: native `button`/`textarea`/`form` semantics, list and
 * `article` structure, labels that wrap their control, `aria-expanded` on both
 * disclosures, Escape out of either composer, focus returned to the control
 * that opened a box, and one polite live region for "posted" and every
 * refusal.
 *
 * **Paging is keyset in both directions.** Roots come newest-first and a
 * thread comes oldest-first, each with its own cursor, and "load more" appends
 * rather than replacing — an offset page would repeat a row every time someone
 * else commented while this player was reading (see `paging.ts`).
 *
 * **A deleted comment is never on the page** (owner, 2026-09-24: "probably
 * don't need to show that there were comments in the wiki that were already
 * deleted"). The server leaves them out of both reads and out of every
 * `replyCount`; `live()` holds the same line here, so an older server's
 * tombstone is not drawn either. A deleted reply's answers stay on the flat
 * thread, answering the thread. A deleted opener's thread is led by its
 * oldest live reply — the server sends that reply in the opener's place, with
 * the thread's id in its `rootId`, which is why threads are keyed by
 * `threadId()` rather than by the row's own id.
 *
 * **Comments sort into the patch they were made in** (owner, 2026-09-23). A
 * native `<select>` lists the releases from the patch notes endpoint plus
 * "All"; choosing one re-reads the roots with `?patch=<tag>`, and every root
 * that says which build its author was running wears that version as a chip.
 * The section's heading is the Comments TAB (`WikiDiscussionComponent`), so
 * this component draws no heading of its own.
 *
 * **A filter change never blanks the list** (#4263). The rows on screen stay
 * there, the list marked `aria-busy="true"`, until the new patch's page
 * lands and replaces them in one render — a reader flicking through the
 * select sees one list become another, never a "Loading…" line in between.
 * If that read fails, the old rows go (they are another patch's) and the
 * retry line takes their place.
 */
@Component({
    selector: 'app-wiki-comments',
    imports: [LibGameButtonDirective, NgTemplateOutlet, WikiVoteComponent],
    templateUrl: './wiki-comments.component.html',
    styleUrl: './wiki-comments.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WikiCommentsComponent {
    private readonly comments = inject(WikiCommentsService);
    private readonly trans = inject(TranslationService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly patchNotes = inject(PatchNotesService);

    protected readonly bodyMax = WIKI_COMMENT_LIMITS.bodyMax;
    protected readonly lifetimeCap = WIKI_COMMENT_LIMITS.perUserLifetime;

    // ─── the list ───

    protected readonly roots = signal<WikiComment[]>([]);
    protected readonly cursor = signal<string | null>(null);
    protected readonly hasMore = signal(false);
    protected readonly loading = signal(false);
    /** True once a read came back empty-handed; drives the retry line. */
    protected readonly unreachable = signal(false);
    private readonly threads = signal<Record<string, Thread>>({});
    /**
     * Bumped by every first-page read. A reader who flicks through the patch
     * filter fires several reads, and only the LAST one may land — an earlier
     * one arriving late would show one patch's comments under another's name.
     */
    private readSerial = 0;
    /** The patch the rows on screen were read under (`''` is "All"). */
    private rootsPatch = '';
    /**
     * Settled = showing something that is not "Loading…": rows, the empty
     * line or the unreachable line. The tab container holds the section's
     * height until a panel it swaps to has settled.
     */
    readonly settled = computed(() => this.roots().length > 0 || !this.loading());

    // ─── the patch filter ───

    /** Every release, newest first; empty until (and unless) they arrive. */
    protected readonly releases = signal<readonly PatchNote[]>([]);
    /** The tag the list is narrowed to; `''` is "All". */
    protected readonly patch = signal('');

    // ─── composing ───

    protected readonly draft = signal('');
    protected readonly replyDraft = signal('');
    protected readonly editDraft = signal('');
    /** The comment whose reply box is open, if any. */
    protected readonly replyTo = signal<string | null>(null);
    /** The comment being rewritten, if any. */
    protected readonly editing = signal<string | null>(null);
    /** The comment whose delete is waiting for a second press. */
    protected readonly confirming = signal<string | null>(null);
    protected readonly posting = signal(false);
    /**
     * The 100-comment lifetime cap, learned the only way a client can learn
     * it: the server refused a write with `comment_cap_reached`. There is no
     * "comments remaining" on the wire and deliberately so — a count that had
     * to be fetched to render the box would make every page load pay for a
     * number almost nobody is near.
     */
    protected readonly capReached = signal(false);
    /** The polite live region: "posted", "deleted", and every refusal. */
    protected readonly notice = signal('');

    // ─── bylines ───

    /**
     * species → portrait URL, for every author on the page.
     *
     * Keyed by SPECIES rather than by comment: a pseudonym's portrait is the
     * species in its own name, so a thread where one person wrote ten
     * comments is one fetch, and two different people who happen to share a
     * species are one fetch as well.
     */
    protected readonly portraitUrls = signal<ReadonlyMap<string, string>>(new Map());

    /** Undefined until the art lands, and forever if the species has none. */
    protected portraitFor(comment: WikiComment): string | undefined {
        return comment.authorAvatar ? this.portraitUrls().get(comment.authorAvatar) : undefined;
    }

    protected readonly signedIn = computed(() => this.comments.signedIn);
    protected readonly canWrite = computed(() => this.signedIn() && !this.capReached());

    protected readonly draftLength = computed(() => this.draft().trim().length);
    protected readonly canPost = computed(
        () => !this.posting() && this.draftLength() > 0 && this.draftLength() <= this.bodyMax,
    );
    protected readonly canPostReply = computed(() => {
        const length = this.replyDraft().trim().length;
        return !this.posting() && length > 0 && length <= this.bodyMax;
    });
    protected readonly canSaveEdit = computed(() => {
        const length = this.editDraft().trim().length;
        return !this.posting() && length > 0 && length <= this.bodyMax;
    });

    constructor() {
        void this.reload();
        void this.loadReleases();

        // One place that loads portraits, for every path that adds a comment
        // to the page — first page, "load more", an opened thread, a posted
        // reply. Wiring each of those individually is how one of them ends up
        // drawing a byline with no face.
        effect(() => {
            const shown = [...this.roots(), ...Object.values(this.threads()).flatMap(t => t.items)];
            void this.loadPortraits(shown);
        });

        // Signing in without leaving the page changes every row: `isMine` is
        // computed per viewer, and it is what the Edit/Delete affordances
        // render from. So the list is re-read rather than left telling a
        // player who just signed in that they own none of their own comments.
        // First run is skipped — the constructor above already read page one.
        let wasSignedIn = this.signedIn();
        effect(() => {
            const signedIn = this.signedIn();
            if (signedIn === wasSignedIn) return;
            wasSignedIn = signedIn;
            this.threads.set({});
            this.capReached.set(false);
            void this.reload();
        });
    }

    // ─── i18n ───

    /** The language the packs are resolving in; also this section's `lang`. */
    protected get lang(): string {
        return this.trans.getCurrentLang() || 'en';
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.trans.instant(key, params) as string;
    }

    /**
     * "3 days ago", in the reader's language.
     *
     * `Intl.RelativeTimeFormat` rather than a `story.*` family of "{{n}} days
     * ago" strings: the plural rules for es and ja are the platform's problem,
     * not a translator's, and a hand-written family would get them wrong in
     * exactly the languages nobody here can proofread. The absolute stamp is
     * on the element too (`datetime` for machines, `title` for a hover), so
     * nothing depends on the relative phrasing being precise.
     */
    protected relative(iso: string): string {
        const then = Date.parse(iso);
        if (Number.isNaN(then)) return '';
        const seconds = Math.round((then - Date.now()) / 1000);
        const magnitude = Math.abs(seconds);
        const format = new Intl.RelativeTimeFormat(this.lang, { numeric: 'auto' });
        if (magnitude < MINUTE) return format.format(Math.round(seconds), 'second');
        if (magnitude < HOUR) return format.format(Math.round(seconds / MINUTE), 'minute');
        if (magnitude < DAY) return format.format(Math.round(seconds / HOUR), 'hour');
        if (magnitude < WEEK) return format.format(Math.round(seconds / DAY), 'day');
        if (magnitude < MONTH) return format.format(Math.round(seconds / WEEK), 'week');
        if (magnitude < YEAR) return format.format(Math.round(seconds / MONTH), 'month');
        return format.format(Math.round(seconds / YEAR), 'year');
    }

    /** The full stamp, for the `title` and for anyone who wants the date. */
    protected absolute(iso: string): string {
        const when = new Date(iso);
        if (Number.isNaN(when.getTime())) return '';
        return new Intl.DateTimeFormat(this.lang, {
            dateStyle: 'medium',
            timeStyle: 'short',
        }).format(when);
    }

    /** "1,234 of 2,000 characters" — the counter under every box. */
    protected counterText(value: string): string {
        return this.t('story.wiki.comments.compose.counter', {
            count: value.trim().length,
            max: this.bodyMax,
        });
    }

    protected overBy(value: string): number {
        return Math.max(0, value.trim().length - this.bodyMax);
    }

    // ─── reading ───

    protected thread(rootId: string): Thread {
        return this.threads()[rootId] ?? CLOSED;
    }

    /**
     * The thread a top-level row opens: its own id, or — when the row is a
     * reply standing in for a deleted opener — the thread's, which is the
     * id `…/:rootId/replies` answers to.
     */
    protected threadId(comment: WikiComment): string {
        return comment.rootId ?? comment.id;
    }

    protected repliesLabel(comment: WikiComment): string {
        const key = this.thread(this.threadId(comment)).open
            ? 'story.wiki.comments.hideReplies'
            : 'story.wiki.comments.showReplies';
        return this.t(key, { count: comment.replyCount });
    }

    /**
     * Who a reply is answering, when that is not the thread's root.
     *
     * The thread arrives flat (the contract's "two-level on the wire,
     * arbitrary-depth in the data"), so this is what keeps a three-deep
     * exchange readable without a recursive render: the nesting a reader
     * needs is one line of text, not a staircase of margins.
     */
    protected parentName(rootId: string, comment: WikiComment): string | null {
        if (!comment.parentId || comment.parentId === rootId) return null;
        // A parent that is not on the thread was deleted (or stands in for
        // the opener): either way the reply reads as answering the thread.
        const parent = this.thread(rootId).items.find(item => item.id === comment.parentId);
        return parent?.authorName ?? null;
    }

    /**
     * One static portrait per unseen species (the partner-select pattern):
     * best-effort, cached by the loader, and a species with no art simply
     * stays absent from the map so the byline renders as text alone.
     */
    private async loadPortraits(comments: readonly WikiComment[]): Promise<void> {
        const wanted = [
            ...new Set(
                comments
                    .map(comment => comment.authorAvatar)
                    .filter((species): species is string => !!species),
            ),
        ].filter(species => !this.portraitUrls().has(species));
        if (!wanted.length) return;

        await Promise.all(
            wanted.map(async species => {
                // No portrait leaves the pseudonym, which still names the author.
                const url = await loadSpeciesPortraitUrl(this.portraits, species);
                if (url) this.portraitUrls.update(map => new Map(map).set(species, url));
            }),
        );
    }

    /** First page of roots — also the retry, which is why it resets the list. */
    protected async reload(): Promise<void> {
        const serial = ++this.readSerial;
        const patch = this.patch();
        this.loading.set(true);
        const page = await this.comments.listComments(null, patch || null);
        if (serial !== this.readSerial) return;
        this.loading.set(false);
        if (!page) {
            this.unreachable.set(true);
            // Rows read under another patch would be shown under this one's
            // name; a failed re-read of the same list keeps its rows.
            if (patch !== this.rootsPatch) this.clearRoots(patch);
            return;
        }
        this.unreachable.set(false);
        this.rootsPatch = patch;
        this.roots.set(live(page.items));
        this.cursor.set(page.nextCursor);
        this.hasMore.set(page.hasMore);
    }

    /** Next page of roots, appended. Never replaces: see the class header. */
    protected async loadMore(): Promise<void> {
        if (this.loading()) return;
        const serial = this.readSerial;
        this.loading.set(true);
        const page = await this.comments.listComments(this.cursor(), this.patch() || null);
        if (serial !== this.readSerial) return;
        this.loading.set(false);
        if (!page) {
            this.unreachable.set(true);
            return;
        }
        this.unreachable.set(false);
        this.roots.update(current => [...current, ...live(page.items)]);
        this.cursor.set(page.nextCursor);
        this.hasMore.set(page.hasMore);
    }

    /**
     * The releases for the filter. Best-effort: without them the select
     * offers "All" alone, which is exactly the list the page had before
     * there was a filter.
     */
    private async loadReleases(): Promise<void> {
        const releases = await this.patchNotes.listReleases();
        if (releases) this.releases.set(releases);
    }

    /** "September 4, 2026 — Calmer dialog openings · 2026.09.04+37431dc". */
    protected releaseLabel(release: PatchNote): string {
        return release.title && release.title !== release.tag
            ? `${release.title} · ${release.tag}`
            : release.tag;
    }

    /** The chip's text: `v2026.09.23+abc1234`, the way the game's own label reads. */
    protected versionLabel(version: string): string {
        return version === DEV_BUILD_VERSION ? version : `v${version}`;
    }

    /**
     * Narrow the list to one patch, or widen it back to all of them.
     *
     * Everything that hangs off a row is dropped with the rows — an open
     * thread, a half-written reply, an edit — because the rows it hung off
     * may not be in the next list at all. The rows themselves stay on screen,
     * busy, until the new page replaces them (see the class header); the
     * read serial keeps a late answer for an earlier choice from landing.
     */
    protected onPatch(event: Event): void {
        const tag = (event.target as HTMLSelectElement).value;
        if (tag === this.patch()) return;
        this.patch.set(tag);
        this.threads.set({});
        this.replyTo.set(null);
        this.editing.set(null);
        this.confirming.set(null);
        void this.reload();
    }

    private clearRoots(patch: string): void {
        this.rootsPatch = patch;
        this.roots.set([]);
        this.cursor.set(null);
        this.hasMore.set(false);
    }

    /**
     * Would a comment posted now belong in the list on screen? Yes under
     * "All", and under the newest release — the window a comment posted today
     * falls in. Under an older patch it would not, and splicing it in would
     * show the reader a list the server will never serve.
     */
    private showsNewComments(): boolean {
        const patch = this.patch();
        return !patch || patch === this.releases()[0]?.tag;
    }

    protected toggleReplies(rootId: string): void {
        const thread = this.thread(rootId);
        if (thread.open) {
            this.patchThread(rootId, { open: false });
            return;
        }
        this.patchThread(rootId, { open: true });
        if (thread.items.length === 0) void this.loadReplies(rootId);
    }

    protected loadMoreReplies(rootId: string): Promise<void> {
        return this.loadReplies(rootId, this.thread(rootId).cursor);
    }

    private async loadReplies(rootId: string, cursor: string | null = null): Promise<void> {
        if (this.thread(rootId).loading) return;
        this.patchThread(rootId, { loading: true });
        const page = await this.comments.listReplies(rootId, cursor);
        if (!page) {
            this.patchThread(rootId, { loading: false });
            this.announce(this.t(REFUSAL_KEYS.offline));
            return;
        }
        const existing = this.thread(rootId).items;
        this.patchThread(rootId, {
            loading: false,
            items: live(cursor ? [...existing, ...page.items] : page.items),
            cursor: page.nextCursor,
            hasMore: page.hasMore,
        });
    }

    private patchThread(rootId: string, patch: Partial<Thread>): void {
        this.threads.update(current => ({
            ...current,
            [rootId]: { ...(current[rootId] ?? CLOSED), ...patch },
        }));
    }

    // ─── writing ───

    protected onDraft(event: Event): void {
        this.draft.set((event.target as HTMLTextAreaElement).value);
    }

    protected onReplyDraft(event: Event): void {
        this.replyDraft.set((event.target as HTMLTextAreaElement).value);
    }

    protected onEditDraft(event: Event): void {
        this.editDraft.set((event.target as HTMLTextAreaElement).value);
    }

    protected async post(event: Event): Promise<void> {
        event.preventDefault();
        if (!this.canPost()) return;
        this.posting.set(true);
        const result = await this.comments.postComment(this.draft());
        this.posting.set(false);
        if (!result.ok) {
            this.refuse(result.reason);
            return;
        }
        // Prepended, not refetched: the list is newest-first and keyset-paged,
        // so re-reading page one would show this comment twice — once here and
        // once in whatever the cursor next returns.
        const shown = this.showsNewComments();
        if (shown) this.roots.update(current => [result.comment, ...current]);
        this.draft.set('');
        this.announce(
            this.t(shown ? 'story.wiki.comments.posted' : 'story.wiki.comments.postedElsewhere'),
        );
        this.focusAfterRender('#wiki-comment-body');
    }

    protected toggleReply(comment: WikiComment): void {
        if (this.replyTo() === comment.id) {
            this.cancelReply(comment.id);
            return;
        }
        this.replyTo.set(comment.id);
        this.replyDraft.set('');
        this.focusAfterRender(`#wc-reply-box-${comment.id}`);
    }

    protected cancelReply(commentId: string): void {
        this.replyTo.set(null);
        this.replyDraft.set('');
        this.focusAfterRender(`#wc-reply-${commentId}`);
    }

    /**
     * Answer a comment — anyone's, including your own, including a reply.
     *
     * `rootId` is the thread the answer belongs to: the comment's own id when
     * it is a root, and its `rootId` when it is already a reply. That is what
     * puts a reply-to-a-reply in the same thread rather than opening a second
     * one the server would never serve.
     */
    protected async postReply(event: Event, comment: WikiComment): Promise<void> {
        event.preventDefault();
        if (!this.canPostReply()) return;
        const rootId = this.threadId(comment);
        this.posting.set(true);
        const result = await this.comments.postComment(this.replyDraft(), comment.id);
        this.posting.set(false);
        if (!result.ok) {
            this.refuse(result.reason);
            return;
        }
        this.replyTo.set(null);
        this.replyDraft.set('');
        // Oldest-first, so a new answer belongs at the END of what is loaded.
        // Only when the tail is already on screen, though: appending to a
        // half-read thread would put this reply above replies it answers.
        const thread = this.thread(rootId);
        this.patchThread(rootId, {
            open: true,
            items: thread.hasMore ? thread.items : [...thread.items, result.comment],
        });
        this.bumpReplyCount(rootId);
        if (thread.items.length === 0 && !thread.hasMore) void this.loadReplies(rootId);
        this.announce(this.t('story.wiki.comments.replyPosted'));
        this.focusAfterRender(`#wc-reply-${comment.id}`);
    }

    protected startEdit(comment: WikiComment): void {
        this.editing.set(comment.id);
        this.editDraft.set(comment.body);
        this.confirming.set(null);
        this.focusAfterRender(`#wc-edit-box-${comment.id}`);
    }

    protected cancelEdit(commentId: string): void {
        this.editing.set(null);
        this.editDraft.set('');
        this.focusAfterRender(`#wc-edit-${commentId}`);
    }

    protected async saveEdit(event: Event, comment: WikiComment): Promise<void> {
        event.preventDefault();
        if (!this.canSaveEdit()) return;
        this.posting.set(true);
        const result = await this.comments.editComment(comment.id, this.editDraft());
        this.posting.set(false);
        if (!result.ok) {
            this.refuse(result.reason);
            return;
        }
        this.replace(result.comment);
        this.editing.set(null);
        this.editDraft.set('');
        this.announce(this.t('story.wiki.comments.edited'));
        this.focusAfterRender(`#wc-edit-${comment.id}`);
    }

    /**
     * Delete, behind a second press rather than a dialog.
     *
     * The game's `DialogService.confirm` is the house helper for a destructive
     * yes/no, and it belongs to the canvas: it zooms with `--ui-magnification`
     * and answers the gamepad. On a plain web page an inline confirmation is
     * the smaller, more keyboard-honest thing — it is two buttons in the
     * reading order, next to the comment they are about.
     */
    protected async remove(comment: WikiComment): Promise<void> {
        this.confirming.set(null);
        const threadId = this.threadId(comment);
        const opener = this.roots().some(item => item.id === comment.id);
        // An opener with answers hands its thread to the oldest of them, and
        // that reply has to be on the page to take its place. Read it BEFORE
        // the delete: after it, the server lists that reply as the opener and
        // leaves it off the thread.
        if (opener && comment.replyCount > 0 && this.thread(threadId).items.length === 0) {
            await this.loadReplies(threadId);
        }
        this.posting.set(true);
        const result = await this.comments.deleteComment(comment.id);
        this.posting.set(false);
        if (!result.ok) {
            this.refuse(result.reason);
            return;
        }
        if (opener) this.dropOpener(comment, threadId);
        else this.dropReply(comment, threadId);
        this.announce(this.t('story.wiki.comments.removed'));
        // The control that was pressed is gone with its comment. The thread's
        // own toggle is the nearest thing left; the composer above the list
        // (or the patch filter, for a player past the cap) when it is gone too.
        this.focusAfterRender(
            `#wc-toggle-${threadId}`,
            '#wiki-comment-body',
            '#wiki-comment-patch',
        );
    }

    /**
     * A top-level row went. Its thread's oldest live reply leads the thread
     * now — exactly what the server will list in its place — and the count
     * on the toggle loses the reply that moved up.
     */
    private dropOpener(comment: WikiComment, threadId: string): void {
        const thread = this.thread(threadId);
        const [next, ...rest] = thread.items;
        const left = Math.max(0, comment.replyCount - 1);
        if (next) {
            this.roots.update(current =>
                current.map(item =>
                    item.id === comment.id ? { ...next, replyCount: left } : item,
                ),
            );
            this.patchThread(threadId, { items: rest, open: thread.open && left > 0 });
        } else if (comment.replyCount > 0) {
            // The thread could not be read, so the page cannot say who leads
            // it now; the server can.
            void this.reload();
        } else {
            this.roots.update(current => current.filter(item => item.id !== comment.id));
        }
    }

    /** A reply went: off its thread, and out of the thread's count. */
    private dropReply(comment: WikiComment, threadId: string): void {
        this.patchThread(threadId, {
            items: this.thread(threadId).items.filter(item => item.id !== comment.id),
        });
        this.roots.update(current =>
            current.map(item =>
                this.threadId(item) === threadId
                    ? { ...item, replyCount: Math.max(0, item.replyCount - 1) }
                    : item,
            ),
        );
    }

    // ─── votes ───

    /**
     * The server's tally after a vote, written into the row it is on —
     * wherever that row is: a root, a reply in an open thread, or a reply
     * standing in for a deleted opener (which is on both). Nothing is
     * predicted; `WikiVoteComponent`'s header says why.
     */
    protected onVoted(commentId: string, votes: WikiVoteTally): void {
        const withVotes = (item: WikiComment): WikiComment =>
            item.id === commentId ? { ...item, votes } : item;
        this.roots.update(current => current.map(withVotes));
        this.threads.update(current => {
            const next: Record<string, Thread> = {};
            for (const [id, thread] of Object.entries(current)) {
                next[id] = thread.items.some(item => item.id === commentId)
                    ? { ...thread, items: thread.items.map(withVotes) }
                    : thread;
            }
            return next;
        });
    }

    // ─── plumbing ───

    /**
     * The sign-in the whole app already has.
     *
     * Loaded on the click rather than imported at the top, and both halves of
     * that matter. The dialog drags in the save-sync stack and the service
     * drags in the gamepad/sound plumbing every game dialog needs — neither
     * belongs in the weight of a public reference page that most readers never
     * sign in on. `scaled: false` is the other half: a game pane zooms by
     * `--ui-magnification` (3 by default), which is right over the canvas and
     * three times too big over prose.
     */
    protected async openSignIn(): Promise<void> {
        const [{ DialogService }, { SignInDialogComponent }] = await Promise.all([
            import('../../../core/services/dialog/dialog.service'),
            import('../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component'),
        ]);
        // A chunk load is long enough for the reader to have navigated away,
        // and asking a destroyed injector for a service throws NG0205 into
        // nothing that can catch it.
        if (this.destroyRef.destroyed) return;
        // eslint-disable-next-line pmd/no-injector-get -- the class exists only once its import() resolved
        this.injector.get(DialogService).open(SignInDialogComponent, undefined, { scaled: false });
    }

    /**
     * Swap a comment for the row the server just returned (an edit). A
     * top-level row keeps the count it had: an edit cannot change it, and a
     * reply standing in for an opener comes back counting its direct answers
     * rather than its thread.
     */
    private replace(updated: WikiComment): void {
        this.roots.update(current =>
            current.map(item =>
                item.id === updated.id ? { ...updated, replyCount: item.replyCount } : item,
            ),
        );
        const rootId = updated.rootId;
        if (!rootId) return;
        this.patchThread(rootId, {
            items: this.thread(rootId).items.map(item => (item.id === updated.id ? updated : item)),
        });
    }

    /**
     * A root's `replyCount` is its WHOLE thread, so one more answer anywhere
     * in it is one more on the root — the number the toggle shows has to agree
     * with what opening it returns.
     */
    private bumpReplyCount(rootId: string): void {
        this.roots.update(current =>
            current.map(item =>
                this.threadId(item) === rootId
                    ? { ...item, replyCount: item.replyCount + 1 }
                    : item,
            ),
        );
    }

    /**
     * Narrate a refusal, and latch the one refusal that changes the page.
     *
     * The cap is not a transient error: an account that has spent its hundred
     * has spent them, so the composer goes away rather than inviting a write
     * that will be refused again. Everything else leaves the box exactly as it
     * was, with the player's text still in it.
     */
    private refuse(reason: WikiCommentRefusal): void {
        if (reason === 'comment_cap_reached') this.capReached.set(true);
        this.announce(this.t(REFUSAL_KEYS[reason], { max: this.lifetimeCap }));
    }

    protected announce(message: string): void {
        this.notice.set(message);
    }

    /**
     * Put focus back on the control the player used, once the DOM that holds
     * it exists. `afterNextRender` is the house idiom for this (doc 29 §6b —
     * a page turn that drops focus to `<body>` is the defect it prevents).
     */
    private focusAfterRender(...selectors: string[]): void {
        afterNextRender(
            () => {
                const root = this.host.nativeElement;
                for (const selector of selectors) {
                    const target = root.querySelector<HTMLElement>(selector);
                    if (target) {
                        target.focus();
                        return;
                    }
                }
            },
            { injector: this.injector },
        );
    }
}
