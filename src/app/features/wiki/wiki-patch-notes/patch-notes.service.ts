import { Injectable } from '@angular/core';
import { PATCH_NOTE_LIMITS, PatchNotePageSchema } from '@singularity/pmd-contracts';
import type { PatchNote, PatchNotePage } from '@singularity/pmd-contracts';
import { environment } from '../../../../environments/environment';
import { WIKI_COMMENTS } from '../../../shared/config/balance.config';

/**
 * The patch notes transport (`GET /pmd/patch-notes`, api-time #90).
 *
 * The notes are a public mirror of the game's GitHub Releases (the contract's
 * file header says why the mirror exists), so there is no token here at all —
 * nothing on this surface is per-viewer. The wiki comments' read rule holds
 * unchanged: a read never throws, and `null` is the one "no answer".
 */
@Injectable({ providedIn: 'root' })
export class PatchNotesService {
    private releaseList: Promise<PatchNote[] | null> | null = null;

    /** One page of notes, newest first. `null` = the server did not answer. */
    listNotes(cursor: string | null = null): Promise<PatchNotePage | null> {
        return this.readPage(cursor, PATCH_NOTE_LIMITS.pageDefault);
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
            const page = await this.readPage(cursor, PATCH_NOTE_LIMITS.pageMax);
            if (!page) return pages === 0 ? null : releases;
            releases.push(...page.items);
            if (!page.hasMore || !page.nextCursor) break;
            cursor = page.nextCursor;
        }
        return releases;
    }

    private async readPage(cursor: string | null, limit: number): Promise<PatchNotePage | null> {
        const params = new URLSearchParams({ limit: String(limit) });
        if (cursor) params.set('cursor', cursor);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), WIKI_COMMENTS.requestTimeoutMs);
        try {
            const base = environment.apiBaseUrl.replace(/\/+$/, '');
            const res = await fetch(`${base}/pmd/patch-notes?${params}`, {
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
