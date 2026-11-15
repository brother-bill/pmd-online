import { Injectable } from '@angular/core';
import { PATCH_NOTE_LIMITS, PatchNotePageSchema } from '@singularity/pmd-contracts';
import type { PatchNote, PatchNotePage } from '@singularity/pmd-contracts';
import { WIKI_COMMENTS } from '../../../shared/config/balance.config';
import { pmdApiFetch } from '../../../shared/lib/http/pmd-api';

/**
 * The patch notes transport (`GET /pmd/patch-notes`, api-time #90).
 *
 * The notes are a public mirror of the game's GitHub Releases (the contract's
 * file header says why the mirror exists), so there is no session here at all —
 * nothing on this surface is per-viewer. The wiki comments' read rule holds
 * unchanged: a read never throws, and `null` is the one "no answer".
 *
 * **The first page is kept for the life of the page** (#4263), by the same
 * rule as `listReleases`: an answer is kept, a failure is not. That is what
 * lets the Patch notes tab draw its notes in its FIRST render
 * (`firstPageInHand`) instead of a "Loading…" line, however often a reader
 * flicks between the wiki's two tabs.
 */
@Injectable({ providedIn: 'root' })
export class PatchNotesService {
    private releaseList: Promise<PatchNote[] | null> | null = null;
    /** The first page, once one has been answered. */
    private head: PatchNotePage | null = null;
    /** The first-page read in flight, if any; dropped when it settles. */
    private headRead: Promise<PatchNotePage | null> | null = null;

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
        if (this.head) return Promise.resolve(this.head);
        this.headRead ??= this.keepHead(this.readPage(null, PATCH_NOTE_LIMITS.pageDefault));
        return this.headRead;
    }

    /**
     * The first page if it is already in hand, synchronously — what the
     * Patch notes panel seeds its first render from. `null` = not (yet).
     */
    firstPageInHand(): PatchNotePage | null {
        return this.head;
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
        const releases: PatchNote[] = [];
        let cursor: string | null = null;
        for (let pages = 0; pages < WIKI_COMMENTS.releaseFilterMaxPages; pages++) {
            const read = this.readPage(cursor, PATCH_NOTE_LIMITS.pageMax);
            // The walk's first page serves `listNotes()` too (see there).
            if (pages === 0 && !this.head) this.headRead ??= this.keepHead(read);
            const page = await read;
            if (pages === 0 && page) this.head ??= page;
            if (!page) return pages === 0 ? null : releases;
            releases.push(...page.items);
            if (!page.hasMore || !page.nextCursor) break;
            cursor = page.nextCursor;
        }
        return releases;
    }

    /** Keep an answered first page (the first one to land wins); never a failure. */
    private async keepHead(read: Promise<PatchNotePage | null>): Promise<PatchNotePage | null> {
        const page = await read;
        if (page) this.head ??= page;
        this.headRead = null;
        return page ? this.head : null;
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
