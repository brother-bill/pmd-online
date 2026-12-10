import { afterEach, describe, expect, it } from 'vitest';
import { signal } from '@angular/core';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SKIP_SESSION_REFRESH } from '@singularity/ngx-auth';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { PATCH_NOTE_LIMITS } from '@singularity/pmd-contracts';
import type { PatchNote } from '@singularity/pmd-contracts';
import { PatchNotesService } from './patch-notes.service';
import { WIKI_REQUESTS } from '../../../shared/config/balance.config';
import { answerPmdApi, answerPmdApiUnreadable, failPmdApiOffline } from '../../../../testing/pmd-api-testing';
import type { PmdApiAnswer } from '../../../../testing/pmd-api-testing';

/**
 * The patch notes transport, through its route definition
 * (`pmdPatchNotes.pmdListPatchNotes`) and `pmdRoute`, answered by
 * `HttpTestingController`: public reads with no session to renew, `null` for
 * every no-answer, and a first page kept for one viewer.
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

    it('gives up after the wiki’s request timeout', async () => {
        vi.useFakeTimers();
        const { service, http } = build();
        const page = service.listNotes();
        const request = http.expectOne({ method: 'GET', url: FIRST });
        await vi.advanceTimersByTimeAsync(WIKI_REQUESTS.requestTimeoutMs);
        expect(await page).toBeNull();
        expect(request.cancelled).toBe(true);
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
