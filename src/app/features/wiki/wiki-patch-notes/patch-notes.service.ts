import { Injectable, inject } from '@angular/core';
import { PATCH_NOTE_LIMITS, PatchNotePageSchema } from '@singularity/pmd-contracts';
import type { PatchNote, PatchNotePage, WikiVoteTally } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { WIKI_COMMENTS } from '../../../shared/config/balance.config';
import { pmdApiFetch } from '../../../shared/lib/http/pmd-api';

/**
 * The patch notes transport (`GET /pmd/patch-notes`, api-time #90).
 *
 * The notes are a public mirror of the game's GitHub Releases (the contract's
 * file header says why the mirror exists), so a read needs no session. It
 * still goes with the session cookies (`pmdApiFetch` always sends them), and
 * one thing on a note IS per viewer: its vote tally's `mine`. The wiki
 * comments' read rule holds unchanged: a read never throws, and `null` is the
 * one "no answer".
 *
 * **The first page is kept for the life of the page** (#4263), by the same
 * rule as `listReleases`: an answer is kept, a failure is not. That is what
 * lets the Patch notes tab draw its notes in its FIRST render
 * (`firstPageInHand`) instead of a "Loading…" line, however often a reader
 * flicks between the wiki's two tabs. Two things keep that page honest about
 * its votes: a vote's tally is written into it (`recordVotes`), and it is
 * kept for ONE viewer, so signing in, out or into another account reads it
 * again rather than showing the last viewer's `mine`.
 */
@Injectable({ providedIn: 'root' })
export class PatchNotesService {
    private readonly auth = inject(PmdAuthService);

    private releaseList: Promise<PatchNote[] | null> | null = null;
    /** The first page, once one has been answered, and whose view of it it is. */
    private head: { page: PatchNotePage; viewer: Viewer } | null = null;
    /** The first-page read in flight, if any; dropped when it settles. */
    private headRead: { read: Promise<PatchNotePage | null>; viewer: Viewer } | null = null;

    /**
     * One page of notes, newest first. `null` = the server did not answer.
     *
     * The first page (no cursor) is read once and then answered from memory.
     * When the release walk below has already read (or is reading) its own
     * first page, that page IS the first page: the walk asks at the
     * contract's ceiling, newest first, so its answer is this page's notes
     * plus more, with a real keyset cursor after them — nothing is asked
     * twice and no cursor is made up on this side.
     */
    listNotes(cursor: string | null = null): Promise<PatchNotePage | null> {
        if (cursor) return this.readPage(cursor, PATCH_NOTE_LIMITS.pageDefault);
        const head = this.firstPageInHand();
        if (head) return Promise.resolve(head);
        return this.headReadFor(this.viewer(), () =>
            this.readPage(null, PATCH_NOTE_LIMITS.pageDefault),
        );
    }

    /**
     * The first page if it is already in hand FOR THIS VIEWER, synchronously
     * — what the Patch notes panel seeds its first render from. `null` = not
     * (yet), or kept for somebody else.
     */
    firstPageInHand(): PatchNotePage | null {
        const viewer = this.viewer();
        if (!this.head) return null;
        if (!sameViewer(this.head.viewer, viewer)) {
            this.head = null;
            return null;
        }
        // Kept before the profile answered: it is this account's from now on.
        if (this.head.viewer.id === null && viewer.id !== null)
            this.head = { ...this.head, viewer };
        return this.head.page;
    }

    /**
     * A vote's tally, as the server answered it, into the kept first page,
     * so the panel drawn from it next time shows the count the server has
     * now. A note not on that page has nothing kept to correct.
     */
    recordVotes(tag: string, votes: WikiVoteTally): void {
        if (!this.head?.page.items.some(note => note.tag === tag)) return;
        const { page, viewer } = this.head;
        this.head = {
            viewer,
            page: {
                ...page,
                items: page.items.map(note => (note.tag === tag ? { ...note, votes } : note)),
            },
        };
    }

    /**
     * Every release, newest first — what the Comments tab's patch filter
     * lists. Walks the keyset pages at the contract's ceiling, bounded by
     * `WIKI_COMMENTS.releaseFilterMaxPages` so a runaway cursor cannot keep
     * the page fetching forever; past that bound the oldest releases are
     * simply not offered, and "All" still reaches their comments.
     *
     * An answer is kept for the life of the page: the release list changes
     * when the owner ships, not while a player reads. A failure is not kept,
     * so the next ask tries again.
     */
    listReleases(): Promise<PatchNote[] | null> {
        this.releaseList ??= this.walkReleases().then(releases => {
            if (!releases) this.releaseList = null;
            return releases;
        });
        return this.releaseList;
    }

    private async walkReleases(): Promise<PatchNote[] | null> {
        const viewer = this.viewer();
        const releases: PatchNote[] = [];
        let cursor: string | null = null;
        for (let pages = 0; pages < WIKI_COMMENTS.releaseFilterMaxPages; pages++) {
            const read = this.readPage(cursor, PATCH_NOTE_LIMITS.pageMax);
            // The walk's first page serves `listNotes()` too (see there).
            if (pages === 0 && !this.firstPageInHand()) void this.headReadFor(viewer, () => read);
            const page = await read;
            if (pages === 0 && page) this.keep(page, viewer);
            if (!page) return pages === 0 ? null : releases;
            releases.push(...page.items);
            if (!page.hasMore || !page.nextCursor) break;
            cursor = page.nextCursor;
        }
        return releases;
    }

    /**
     * The first-page read for `viewer`: the one already in flight for them,
     * or a new one (`start`), kept when it answers and dropped when it
     * settles. A read in flight for another viewer is never shared.
     */
    private headReadFor(
        viewer: Viewer,
        start: () => Promise<PatchNotePage | null>,
    ): Promise<PatchNotePage | null> {
        if (this.headRead && sameViewer(this.headRead.viewer, viewer)) return this.headRead.read;
        const read: Promise<PatchNotePage | null> = start()
            .then(page => (page ? this.keep(page, viewer) : null))
            .finally(() => {
                if (this.headRead?.read === read) this.headRead = null;
            });
        this.headRead = { read, viewer };
        return read;
    }

    /**
     * Keep an answered first page; the first one to land for a viewer wins,
     * and a page read for somebody who is no longer reading is not kept.
     * Answers the page as kept, or `page` itself when it was not.
     */
    private keep(page: PatchNotePage, viewer: Viewer): PatchNotePage {
        if (!this.firstPageInHand() && sameViewer(viewer, this.viewer()))
            this.head = { page, viewer };
        const kept = this.head;
        return kept && sameViewer(kept.viewer, viewer) ? kept.page : page;
    }

    /** Who the session says is reading, as far as it knows yet. */
    private viewer(): Viewer {
        return this.auth.isSignedIn()
            ? { signedIn: true, id: this.auth.user()?.id ?? null }
            : GUEST;
    }

    private async readPage(cursor: string | null, limit: number): Promise<PatchNotePage | null> {
        const params = new URLSearchParams({ limit: String(limit) });
        if (cursor) params.set('cursor', cursor);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), WIKI_COMMENTS.requestTimeoutMs);
        try {
            const res = await pmdApiFetch(`/pmd/patch-notes?${params}`, {
                method: 'GET',
                signal: controller.signal,
            });
            if (!res.ok) return null;
            const parsed = PatchNotePageSchema.safeParse(await res.json());
            return parsed.success ? parsed.data : null;
        } catch {
            return null;
        } finally {
            clearTimeout(timer);
        }
    }
}

/**
 * Whose view a kept page is. `id` is null while the profile has not answered
 * (it lands a round trip after boot), and an unknown id matches any account:
 * otherwise the page warmed in that window would be read again the moment the
 * profile arrived, which is the "Loading…" flash the kept page exists to stop.
 * A page kept that way takes the id once it is known (`firstPageInHand`), so
 * a later switch to another account still reads it again.
 */
interface Viewer {
    readonly signedIn: boolean;
    readonly id: number | null;
}

const GUEST: Viewer = { signedIn: false, id: null };

function sameViewer(a: Viewer, b: Viewer): boolean {
    return a.signedIn === b.signedIn && (a.id === null || b.id === null || a.id === b.id);
}
