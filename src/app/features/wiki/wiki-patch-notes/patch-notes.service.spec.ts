import { afterEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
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
    // The session, as far as the kept first page cares: who is reading.
    const signedIn = signal(false);
    const user = signal<{ id: number } | null>(null);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [{ provide: PmdAuthService, useValue: { isSignedIn: signedIn, user } }],
    });
    return { service: TestBed.inject(PatchNotesService), fetch: fetchMock, signedIn, user };
}

function onePage(...items: PatchNote[]) {
    return answer({ items, nextCursor: null, hasMore: false });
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

    describe('the first page', () => {
        it('is read once and then kept for the life of the page, in hand synchronously', async () => {
            const { service, fetch } = build();
            fetch.mockResolvedValue(
                answer({ items: [note('a')], nextCursor: null, hasMore: false }),
            );
            expect(service.firstPageInHand()).toBeNull();

            const [first, alsoFirst] = await Promise.all([
                service.listNotes(),
                service.listNotes(),
            ]);
            expect(first?.items.map(n => n.tag)).toEqual(['a']);
            expect(alsoFirst).toBe(first);
            expect(service.firstPageInHand()).toBe(first);
            expect(await service.listNotes(null)).toBe(first);
            expect(fetch).toHaveBeenCalledTimes(1);
        });

        it('does not keep a failure, so the next ask tries again', async () => {
            const { service, fetch } = build();
            fetch.mockResolvedValueOnce(answer({}, 503));
            expect(await service.listNotes()).toBeNull();
            expect(service.firstPageInHand()).toBeNull();

            fetch.mockResolvedValueOnce(
                answer({ items: [note('a')], nextCursor: null, hasMore: false }),
            );
            expect((await service.listNotes())?.items.map(n => n.tag)).toEqual(['a']);
            expect(service.firstPageInHand()?.items.map(n => n.tag)).toEqual(['a']);
            expect(fetch).toHaveBeenCalledTimes(2);
        });

        it('never keeps a later page: a cursor is always read', async () => {
            const { service, fetch } = build();
            fetch.mockResolvedValue(
                answer({ items: [note('b')], nextCursor: null, hasMore: false }),
            );
            await service.listNotes('c-2');
            await service.listNotes('c-2');
            expect(fetch).toHaveBeenCalledTimes(2);
            expect(service.firstPageInHand()).toBeNull();
        });

        it('is served from the release walk once the walk has read its own first page', async () => {
            const { service, fetch } = build();
            fetch
                .mockResolvedValueOnce(
                    answer({ items: [note('a'), note('b')], nextCursor: 'c-2', hasMore: true }),
                )
                .mockResolvedValueOnce(
                    answer({ items: [note('c')], nextCursor: null, hasMore: false }),
                );

            await service.listReleases();
            const first = await service.listNotes();

            // The walk's first page, verbatim: its real keyset cursor, no read of its own.
            expect(first?.items.map(n => n.tag)).toEqual(['a', 'b']);
            expect(first?.nextCursor).toBe('c-2');
            expect(first?.hasMore).toBe(true);
            expect(service.firstPageInHand()).toBe(first);
            expect(fetch).toHaveBeenCalledTimes(2);
        });

        it('shares a release walk already in flight rather than asking twice', async () => {
            const { service, fetch } = build();
            fetch.mockResolvedValue(
                answer({ items: [note('a')], nextCursor: null, hasMore: false }),
            );

            const releases = service.listReleases();
            const first = service.listNotes();
            await Promise.all([releases, first]);

            expect(fetch).toHaveBeenCalledTimes(1);
            expect((await first)?.items.map(n => n.tag)).toEqual(['a']);
        });
        it('takes a vote’s tally into the kept page, so the next visit draws the server’s count', async () => {
            const { service, fetch } = build();
            fetch.mockResolvedValue(onePage(note('a'), note('b')));
            await service.listNotes();

            service.recordVotes('b', { up: 3, down: 1, mine: 'up' });

            const kept = service.firstPageInHand()!;
            expect(kept.items.find(n => n.tag === 'b')?.votes).toEqual({
                up: 3,
                down: 1,
                mine: 'up',
            });
            expect(kept.items.find(n => n.tag === 'a')?.votes).toBeUndefined();
            expect(await service.listNotes()).toBe(kept);
            expect(fetch).toHaveBeenCalledTimes(1);
        });

        it('ignores a tally for a note that is not on the kept page, or with no page kept', () => {
            const { service } = build();
            expect(() => service.recordVotes('a', { up: 1, down: 0, mine: 'up' })).not.toThrow();
            expect(service.firstPageInHand()).toBeNull();
        });

        it('is kept for one viewer: signing in, out or into another account reads it again', async () => {
            const { service, fetch, signedIn, user } = build();
            fetch.mockResolvedValue(onePage(note('a')));
            const asGuest = await service.listNotes();
            expect(service.firstPageInHand()).toBe(asGuest);

            signedIn.set(true);
            expect(service.firstPageInHand()).toBeNull();
            const asAccount = await service.listNotes();
            expect(fetch).toHaveBeenCalledTimes(2);

            // The profile landing a round trip later is the same viewer, not a new one.
            user.set({ id: 7 });
            expect(service.firstPageInHand()).toBe(asAccount);

            user.set({ id: 8 });
            expect(service.firstPageInHand()).toBeNull();

            signedIn.set(false);
            user.set(null);
            await service.listNotes();
            expect(fetch).toHaveBeenCalledTimes(3);
        });

        it('does not keep a page whose reader signed in while it was on its way', async () => {
            const { service, fetch, signedIn } = build();
            let land!: (value: Response) => void;
            fetch.mockReturnValueOnce(new Promise<Response>(done => (land = done)));
            const guestRead = service.listNotes();

            signedIn.set(true);
            fetch.mockResolvedValueOnce(onePage(note('fresh')));
            // Not the guest's read in flight: a read of the account's own.
            const accountRead = service.listNotes();
            land(onePage(note('stale')));

            expect((await guestRead)?.items.map(n => n.tag)).toEqual(['stale']);
            expect((await accountRead)?.items.map(n => n.tag)).toEqual(['fresh']);
            expect(service.firstPageInHand()?.items.map(n => n.tag)).toEqual(['fresh']);
        });
    });
});
