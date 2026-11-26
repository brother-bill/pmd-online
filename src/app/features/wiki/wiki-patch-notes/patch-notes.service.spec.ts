import { afterEach, describe, expect, it } from 'vitest';
import { signal } from '@angular/core';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SKIP_SESSION_REFRESH } from '@singularity/ngx-auth';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { PATCH_NOTE_LIMITS } from '@singularity/pmd-contracts';
import type { PatchNote } from '@singularity/pmd-contracts';
import { PatchNotesService } from './patch-notes.service';
import { WIKI_COMMENTS } from '../../../shared/config/balance.config';
import { answerPmdApi, answerPmdApiUnreadable, failPmdApiOffline } from '../../../../testing/pmd-api-testing';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';

/**
 * The patch notes transport, through its route definition
 * (`pmdPatchNotes.pmdListPatchNotes`) and `pmdRoute`, answered by
 * `HttpTestingController`: public reads with no session to renew, `null` for
 * every no-answer, and a release walk that is bounded.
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

/** A notes read as the client sends it: the cursor, if any, then the limit. */
function notesUrl(limit: number, cursor?: string): string {
    return `/api/pmd/patch-notes?${cursor ? `cursor=${cursor}&` : ''}limit=${limit}`;
}

/** The panel's own first page, at the contract's default size. */
const FIRST = notesUrl(PATCH_NOTE_LIMITS.pageDefault);
/** The release walk's first page, at the contract's ceiling. */
const WALK = notesUrl(PATCH_NOTE_LIMITS.pageMax);

function build() {
    // The session, as far as the kept first page cares: who is reading.
    // No `renewSession`: a public read must never reach for one.
    const signedIn = signal(false);
    const user = signal<{ id: number } | null>(null);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [{ provide: PmdAuthService, useValue: { isSignedIn: signedIn, user } }],
    });
    const http = TestBed.inject(HttpTestingController);
    return {
        service: TestBed.inject(PatchNotesService),
        http,
        signedIn,
        user,
        /** api-time answers the one GET of `url`. */
        answer: (url: string, answer: PmdApiAnswer) => answerPmdApi(http, 'GET', url, answer),
    };
}

function pageOf(...items: PatchNote[]) {
    return { items, nextCursor: null, hasMore: false };
}

function onePage(...items: PatchNote[]): PmdApiAnswer {
    return { body: pageOf(...items) };
}

/** Lets the release walk's next page go out once the last one is read. */
const flushAsync = () => new Promise<void>(resolve => setTimeout(resolve, 0));

describe('PatchNotesService', () => {
    afterEach(() => {
        vi.useRealTimers();
        TestBed.inject(HttpTestingController).verify();
    });

    it('reads a page publicly, at the contract’s default size, with the cursor it is given', async () => {
        const { service, answer } = build();
        const page = service.listNotes('c-1');

        const request = answer(notesUrl(PATCH_NOTE_LIMITS.pageDefault, 'c-1'), {
            body: { items: [note('a')], nextCursor: 'c-2', hasMore: true },
        });

        expect((await page)?.items[0].tag).toBe('a');
        expect(request.request.headers.has('Authorization')).toBe(false);
        expect(request.request.withCredentials).toBe(true);
        expect(request.request.context.get(SKIP_SESSION_REFRESH)).toBe(true);
    });

    it('renews nothing on a 401: no session goes with a public read', async () => {
        const { service, answer } = build();
        const page = service.listNotes();
        answer(FIRST, { status: 401, body: { message: 'Unauthorized' } });
        expect(await page).toBeNull();
        // `verify()` after the test: no retry was sent.
    });

    it('answers null for a failure or a body the contract does not recognise', async () => {
        const { service, http, answer } = build();
        let page = service.listNotes();
        answer(FIRST, { status: 500, body: {} });
        expect(await page).toBeNull();
        page = service.listNotes();
        answer(FIRST, { body: { items: [{ tag: 1 }] } });
        expect(await page).toBeNull();
        page = service.listNotes();
        answerPmdApiUnreadable(http, 'GET', FIRST, '<html>edge</html>');
        expect(await page).toBeNull();
        page = service.listNotes();
        failPmdApiOffline(http, 'GET', FIRST);
        expect(await page).toBeNull();
    });

    it('gives up after the comments’ own timeout', async () => {
        vi.useFakeTimers();
        const { service, http } = build();
        const page = service.listNotes();
        const request = http.expectOne({ method: 'GET', url: FIRST });
        await vi.advanceTimersByTimeAsync(WIKI_COMMENTS.requestTimeoutMs);
        expect(await page).toBeNull();
        expect(request.cancelled).toBe(true);
    });

    it('walks every page of releases for the filter, and asks only once', async () => {
        const { service, answer } = build();
        const walk = service.listReleases();
        answer(WALK, { body: { items: [note('a'), note('b')], nextCursor: 'c-2', hasMore: true } });
        await flushAsync();
        answer(notesUrl(PATCH_NOTE_LIMITS.pageMax, 'c-2'), onePage(note('c')));

        expect((await walk)?.map(n => n.tag)).toEqual(['a', 'b', 'c']);
        // Kept: the second ask sends nothing (`verify()` after the test).
        expect((await service.listReleases())?.map(n => n.tag)).toEqual(['a', 'b', 'c']);
    });

    it('stops walking at the balance bound, however long the server says there is more', async () => {
        const { service, http } = build();
        const walk = service.listReleases();
        let pages = 0;
        for (; pages < WIKI_COMMENTS.releaseFilterMaxPages; pages++) {
            const url = notesUrl(PATCH_NOTE_LIMITS.pageMax, pages === 0 ? undefined : 'more');
            answerPmdApi(http, 'GET', url, { body: { items: [note('x')], nextCursor: 'more', hasMore: true } });
            await flushAsync();
        }
        const releases = await walk;
        // One request a page, and none past the bound (`verify()` after the test).
        expect(pages).toBe(WIKI_COMMENTS.releaseFilterMaxPages);
        expect(releases).toHaveLength(WIKI_COMMENTS.releaseFilterMaxPages);
    });

    it('does not keep a failure, so the next ask tries again', async () => {
        const { service, answer } = build();
        let walk = service.listReleases();
        answer(WALK, { status: 503, body: {} });
        expect(await walk).toBeNull();
        walk = service.listReleases();
        answer(WALK, onePage(note('a')));
        expect((await walk)?.map(n => n.tag)).toEqual(['a']);
    });

    describe('the first page', () => {
        it('is read once and then kept for the life of the page, in hand synchronously', async () => {
            const { service, answer } = build();
            expect(service.firstPageInHand()).toBeNull();

            const both = Promise.all([service.listNotes(), service.listNotes()]);
            answer(FIRST, onePage(note('a')));
            const [first, alsoFirst] = await both;
            expect(first?.items.map(n => n.tag)).toEqual(['a']);
            expect(alsoFirst).toBe(first);
            expect(service.firstPageInHand()).toBe(first);
            // Answered from memory: no second request (`verify()` after the test).
            expect(await service.listNotes(null)).toBe(first);
        });

        it('does not keep a failure, so the next ask tries again', async () => {
            const { service, answer } = build();
            let page = service.listNotes();
            answer(FIRST, { status: 503, body: {} });
            expect(await page).toBeNull();
            expect(service.firstPageInHand()).toBeNull();

            page = service.listNotes();
            answer(FIRST, onePage(note('a')));
            expect((await page)?.items.map(n => n.tag)).toEqual(['a']);
            expect(service.firstPageInHand()?.items.map(n => n.tag)).toEqual(['a']);
        });

        it('never keeps a later page: a cursor is always read', async () => {
            const { service, answer } = build();
            const later = notesUrl(PATCH_NOTE_LIMITS.pageDefault, 'c-2');
            let page = service.listNotes('c-2');
            answer(later, onePage(note('b')));
            await page;
            page = service.listNotes('c-2');
            answer(later, onePage(note('b')));
            await page;
            expect(service.firstPageInHand()).toBeNull();
        });

        it('is served from the release walk once the walk has read its own first page', async () => {
            const { service, answer } = build();
            const walk = service.listReleases();
            answer(WALK, { body: { items: [note('a'), note('b')], nextCursor: 'c-2', hasMore: true } });
            await flushAsync();
            answer(notesUrl(PATCH_NOTE_LIMITS.pageMax, 'c-2'), onePage(note('c')));
            await walk;

            const first = await service.listNotes();

            // The walk's first page, verbatim: its real keyset cursor, no read of its own.
            expect(first?.items.map(n => n.tag)).toEqual(['a', 'b']);
            expect(first?.nextCursor).toBe('c-2');
            expect(first?.hasMore).toBe(true);
            expect(service.firstPageInHand()).toBe(first);
        });

        it('shares a release walk already in flight rather than asking twice', async () => {
            const { service, answer } = build();

            const releases = service.listReleases();
            const first = service.listNotes();
            // The one request: the walk's.
            answer(WALK, onePage(note('a')));
            await Promise.all([releases, first]);

            expect((await first)?.items.map(n => n.tag)).toEqual(['a']);
        });
        it('takes a vote’s tally into the kept page, so the next visit draws the server’s count', async () => {
            const { service, answer } = build();
            const page = service.listNotes();
            answer(FIRST, onePage(note('a'), note('b')));
            await page;

            service.recordVotes('b', { up: 3, down: 1, mine: 'up' });

            const kept = service.firstPageInHand()!;
            expect(kept.items.find(n => n.tag === 'b')?.votes).toEqual({
                up: 3,
                down: 1,
                mine: 'up',
            });
            expect(kept.items.find(n => n.tag === 'a')?.votes).toBeUndefined();
            expect(await service.listNotes()).toBe(kept);
        });

        it('ignores a tally for a note that is not on the kept page, or with no page kept', () => {
            const { service } = build();
            expect(() => service.recordVotes('a', { up: 1, down: 0, mine: 'up' })).not.toThrow();
            expect(service.firstPageInHand()).toBeNull();
        });

        it('is kept for one viewer: signing in, out or into another account reads it again', async () => {
            const { service, answer, signedIn, user } = build();
            let page = service.listNotes();
            answer(FIRST, onePage(note('a')));
            const asGuest = await page;
            expect(service.firstPageInHand()).toBe(asGuest);

            signedIn.set(true);
            expect(service.firstPageInHand()).toBeNull();
            page = service.listNotes();
            answer(FIRST, onePage(note('a')));
            const asAccount = await page;

            // The profile landing a round trip later is the same viewer, not a new one.
            user.set({ id: 7 });
            expect(service.firstPageInHand()).toBe(asAccount);

            user.set({ id: 8 });
            expect(service.firstPageInHand()).toBeNull();

            signedIn.set(false);
            user.set(null);
            page = service.listNotes();
            answer(FIRST, onePage(note('a')));
            await page;
        });

        it('does not keep a page whose reader signed in while it was on its way', async () => {
            const { service, http, signedIn } = build();
            const guestRead = service.listNotes();

            signedIn.set(true);
            // Not the guest's read in flight: a read of the account's own.
            const accountRead = service.listNotes();
            const [guest, account] = http.match({ method: 'GET', url: FIRST });
            expect(account).toBeDefined();
            account.flush(pageOf(note('fresh')));
            guest.flush(pageOf(note('stale')));

            expect((await guestRead)?.items.map(n => n.tag)).toEqual(['stale']);
            expect((await accountRead)?.items.map(n => n.tag)).toEqual(['fresh']);
            expect(service.firstPageInHand()?.items.map(n => n.tag)).toEqual(['fresh']);
        });
    });
});
