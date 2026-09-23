import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { PATCH_NOTE_LIMITS } from '@singularity/pmd-contracts';
import type { PatchNote } from '@singularity/pmd-contracts';
import { PatchNotesService } from './patch-notes.service';
import { WIKI_COMMENTS } from '../../../shared/config/balance.config';

/**
 * The patch notes transport, against a stubbed `fetch`: public reads with no
 * token, `null` for every no-answer, and a release walk that is bounded.
 */

function note(tag: string): PatchNote {
    return {
        tag,
        title: tag,
        body: '',
        publishedAt: '2026-09-04T12:00:00.000Z',
        isPrerelease: false,
    };
}

function answer(body: unknown, status = 200): Response {
    return { ok: status < 400, status, json: async () => body } as Response;
}

function build() {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    TestBed.resetTestingModule();
    return { service: TestBed.inject(PatchNotesService), fetch: fetchMock };
}

describe('PatchNotesService', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('reads a page publicly, at the contract’s default size, with the cursor it is given', async () => {
        const { service, fetch } = build();
        fetch.mockResolvedValue(answer({ items: [note('a')], nextCursor: 'c-2', hasMore: true }));

        const page = await service.listNotes('c-1');

        expect(page?.items[0].tag).toBe('a');
        const [url, init] = fetch.mock.calls[0];
        const parsed = new URL(url, 'http://x');
        expect(parsed.pathname).toBe('/api/pmd/patch-notes');
        expect(parsed.searchParams.get('limit')).toBe(String(PATCH_NOTE_LIMITS.pageDefault));
        expect(parsed.searchParams.get('cursor')).toBe('c-1');
        expect(init.headers).toBeUndefined();
    });

    it('answers null for a failure or a body the contract does not recognise', async () => {
        const { service, fetch } = build();
        fetch.mockResolvedValue(answer({}, 500));
        expect(await service.listNotes()).toBeNull();
        fetch.mockResolvedValue(answer({ items: [{ tag: 1 }] }));
        expect(await service.listNotes()).toBeNull();
        fetch.mockRejectedValue(new Error('offline'));
        expect(await service.listNotes()).toBeNull();
    });

    it('walks every page of releases for the filter, and asks only once', async () => {
        const { service, fetch } = build();
        fetch
            .mockResolvedValueOnce(
                answer({ items: [note('a'), note('b')], nextCursor: 'c-2', hasMore: true }),
            )
            .mockResolvedValueOnce(
                answer({ items: [note('c')], nextCursor: null, hasMore: false }),
            );

        expect((await service.listReleases())?.map(n => n.tag)).toEqual(['a', 'b', 'c']);
        expect((await service.listReleases())?.map(n => n.tag)).toEqual(['a', 'b', 'c']);
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(new URL(fetch.mock.calls[0][0], 'http://x').searchParams.get('limit')).toBe(
            String(PATCH_NOTE_LIMITS.pageMax),
        );
    });

    it('stops walking at the balance bound, however long the server says there is more', async () => {
        const { service, fetch } = build();
        fetch.mockImplementation(async () =>
            answer({ items: [note('x')], nextCursor: 'more', hasMore: true }),
        );
        const releases = await service.listReleases();
        expect(fetch).toHaveBeenCalledTimes(WIKI_COMMENTS.releaseFilterMaxPages);
        expect(releases).toHaveLength(WIKI_COMMENTS.releaseFilterMaxPages);
    });

    it('does not keep a failure, so the next ask tries again', async () => {
        const { service, fetch } = build();
        fetch.mockResolvedValueOnce(answer({}, 503));
        expect(await service.listReleases()).toBeNull();
        fetch.mockResolvedValueOnce(
            answer({ items: [note('a')], nextCursor: null, hasMore: false }),
        );
        expect((await service.listReleases())?.map(n => n.tag)).toEqual(['a']);
    });
});
