import { afterEach, describe, expect, it } from 'vitest';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SKIP_SESSION_REFRESH } from '@singularity/ngx-auth';
import { WIKI_COMMENT_ERRORS, WIKI_COMMENT_LIMITS } from '@singularity/pmd-contracts';
import type { WikiComment } from '@singularity/pmd-contracts';
import { WikiCommentsService } from './wiki-comments.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { BuildVersionService } from '../../../core/services/build-version/build-version.service';
import { WIKI_COMMENTS } from '../../../shared/config/balance.config';
import {
    answerPmdApi,
    answerPmdApiUnreadable,
    failPmdApiOffline,
} from '../../../../testing/pmd-api-testing';

/**
 * The comment transport, through the generated client (`PmdWikiService`)
 * and `pmdCall`, answered by `HttpTestingController`.
 *
 * The three things asserted here are the three the UI cannot check for
 * itself: that a READ works signed out (the wiki's comments are public, and a
 * transport that required a session would show a visitor an empty page rather
 * than the list), that a WRITE names its refusal (a boolean could not tell the
 * 100-comment cap from a typo), and that the contract's body rule runs before
 * the request rather than only at the server.
 */

const comment: WikiComment = {
    id: '4b3f7b1e-0000-4000-8000-00000000abcd',
    topicId: null,
    parentId: null,
    rootId: null,
    authorName: 'Jolly Riolu #1337',
    authorAvatar: 'Riolu',
    isMine: true,
    body: 'Noted.',
    deleted: false,
    replyCount: 0,
    createdAt: '2026-09-20T12:00:00.000Z',
    editedAt: null,
};

const emptyPage = { items: [], nextCursor: null, hasMore: false };
const LIMIT = `limit=${WIKI_COMMENT_LIMITS.pageDefault}`;
const LIST = `/api/pmd/wiki/comments?${LIMIT}`;
const POST = '/api/pmd/wiki/comments';
const ONE = `/api/pmd/wiki/comments/${comment.id}`;

/**
 * `version` is what `BuildVersionService` reads — `dev` unless a test says
 * otherwise, which is what an unstamped local build reports.
 */
function build(
    signedIn: boolean,
    version = 'dev',
): {
    service: WikiCommentsService;
    http: HttpTestingController;
    renewSession: ReturnType<typeof vi.fn>;
} {
    const renewSession = vi.fn(async () => false);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: PmdAuthService,
                useValue: { isSignedIn: () => signedIn, renewSession },
            },
            { provide: BuildVersionService, useValue: { version: () => version } },
        ],
    });
    return {
        service: TestBed.inject(WikiCommentsService),
        http: TestBed.inject(HttpTestingController),
        renewSession,
    };
}

/** Lets a renewal's promise settle and its retry, if any, go out. */
const flushAsync = () => new Promise<void>(resolve => setTimeout(resolve, 0));

describe('WikiCommentsService', () => {
    afterEach(() => {
        vi.useRealTimers();
        TestBed.inject(HttpTestingController).verify();
    });

    describe('reading', () => {
        it('reads the list signed out, and asks for the contract’s page size', async () => {
            const { service, http, renewSession } = build(false);
            const page = service.listComments();

            const request = answerPmdApi(http, 'GET', LIST, { body: { ...emptyPage, items: [comment] } });

            expect((await page)?.items[0].authorName).toBe('Jolly Riolu #1337');
            expect(request.request.headers.has('Authorization')).toBe(false);
            expect(request.request.context.get(SKIP_SESSION_REFRESH)).toBe(true);
            expect(renewSession).not.toHaveBeenCalled();
        });

        it('a guest’s 401 renews nothing: one plain request, and no answer', async () => {
            const { service, http, renewSession } = build(false);
            const page = service.listComments();
            answerPmdApi(http, 'GET', LIST, { status: 401, body: { message: 'Unauthorized' } });
            expect(await page).toBeNull();
            expect(renewSession).not.toHaveBeenCalled();
        });

        it('carries the cookie session when there is one — `isMine` is computed per viewer', async () => {
            const { service, http } = build(true);
            const page = service.listComments('cursor-2');

            const request = answerPmdApi(http, 'GET', `/api/pmd/wiki/comments?cursor=cursor-2&${LIMIT}`, {
                body: emptyPage,
            });

            expect(await page).toEqual(emptyPage);
            expect(request.request.withCredentials).toBe(true);
            expect(request.request.headers.has('Authorization')).toBe(false);
        });

        it('renews a signed-in reader’s session once on a 401 and reads again', async () => {
            const { service, http, renewSession } = build(true);
            renewSession.mockResolvedValue(true);
            const page = service.listComments();

            answerPmdApi(http, 'GET', LIST, { status: 401, body: { message: 'Unauthorized' } });
            await flushAsync();
            answerPmdApi(http, 'GET', LIST, { body: { ...emptyPage, items: [comment] } });

            expect((await page)?.items).toEqual([comment]);
            expect(renewSession).toHaveBeenCalledTimes(1);
        });

        it('narrows the list to one patch with ?patch=<tag>, cursor and all', async () => {
            const { service, http } = build(false);
            const tag = encodeURIComponent('2026.09.04+37431dc');

            const first = service.listComments(null, '2026.09.04+37431dc');
            answerPmdApi(http, 'GET', `/api/pmd/wiki/comments?patch=${tag}&${LIMIT}`, { body: emptyPage });
            await first;

            const second = service.listComments('cursor-2', '2026.09.04+37431dc');
            answerPmdApi(http, 'GET', `/api/pmd/wiki/comments?patch=${tag}&cursor=cursor-2&${LIMIT}`, {
                body: emptyPage,
            });
            await second;
        });

        it('reads one thread by its root', async () => {
            const { service, http } = build(false);
            const page = service.listReplies('root-id');
            answerPmdApi(http, 'GET', `/api/pmd/wiki/comments/root-id/replies?${LIMIT}`, { body: emptyPage });
            expect(await page).toEqual(emptyPage);
        });

        it('answers null for every no-answer, rather than half a page', async () => {
            const { service, http } = build(false);

            let page = service.listComments();
            answerPmdApi(http, 'GET', LIST, { status: 500, body: { statusCode: 500 } });
            expect(await page).toBeNull();

            // A body the contract does not recognise is a deployment skew, and
            // the wiki must degrade to "unavailable", never to half a comment.
            page = service.listComments();
            answerPmdApi(http, 'GET', LIST, { body: { items: [{ id: 1 }] } });
            expect(await page).toBeNull();

            page = service.listComments();
            answerPmdApiUnreadable(http, 'GET', LIST, '<html>edge</html>');
            expect(await page).toBeNull();

            page = service.listComments();
            failPmdApiOffline(http, 'GET', LIST);
            expect(await page).toBeNull();
        });

        it('gives up after the comments’ own timeout', async () => {
            vi.useFakeTimers();
            const { service, http } = build(false);
            const page = service.listComments();
            const request = http.expectOne({ method: 'GET', url: LIST });
            await vi.advanceTimersByTimeAsync(WIKI_COMMENTS.requestTimeoutMs);
            expect(await page).toBeNull();
            expect(request.cancelled).toBe(true);
        });
    });

    describe('writing', () => {
        it('checks the contract’s body rule before spending a request', async () => {
            const { service, http } = build(true);

            expect(await service.postComment('   ')).toEqual({ ok: false, reason: 'empty' });
            expect(await service.postComment('x'.repeat(WIKI_COMMENT_LIMITS.bodyMax + 1))).toEqual({
                ok: false,
                reason: 'too_long',
            });
            expect(await service.postComment('<b>bold</b>')).toEqual({
                ok: false,
                reason: WIKI_COMMENT_ERRORS.html,
            });
            // …and not at the cost of the things players actually write.
            const write = service.postComment('a < b, and I <3 this game');
            answerPmdApi(http, 'POST', POST, { body: comment });
            expect((await write).ok).toBe(true);
            // `verify()` after the test: that one POST is the only request.
        });

        it('sends a reply as its parent’s answer, trimmed', async () => {
            const { service, http } = build(true);
            const write = service.postComment('  thanks!  ', 'parent-id');

            const request = answerPmdApi(http, 'POST', POST, { body: comment });

            expect(request.request.body).toEqual({ body: 'thanks!', parentId: 'parent-id' });
            expect(request.request.headers.get('Content-Type')).toBe('application/json');
            expect(await write).toEqual({ ok: true, comment });
        });

        it('sends the build it is running as gameVersion, on a comment and on a reply', async () => {
            const { service, http } = build(true, '2026.09.23+abc1234');

            const first = service.postComment('On this build.');
            expect(answerPmdApi(http, 'POST', POST, { body: comment }).request.body).toEqual({
                body: 'On this build.',
                gameVersion: '2026.09.23+abc1234',
            });
            await first;
            const second = service.postComment('And a reply.', 'parent-id');
            expect(answerPmdApi(http, 'POST', POST, { body: comment }).request.body).toEqual({
                body: 'And a reply.',
                parentId: 'parent-id',
                gameVersion: '2026.09.23+abc1234',
            });
            await second;
        });

        it('omits gameVersion for a dev build, and for a stamp the contract would refuse', async () => {
            for (const version of ['dev', 'not-a-version', '2026.09.23']) {
                const { service, http } = build(true, version);
                const write = service.postComment('Hello.');
                expect(answerPmdApi(http, 'POST', POST, { body: comment }).request.body, version).toEqual({
                    body: 'Hello.',
                });
                await write;
            }
        });

        it('refuses to write at all signed out, rather than asking anonymously', async () => {
            const { service } = build(false);
            expect(await service.postComment('hello')).toEqual({ ok: false, reason: 'signed_out' });
            // `verify()` after the test: nothing was sent.
        });

        it('names the server’s refusal, and only one it knows', async () => {
            const { service, http } = build(true);

            let write = service.postComment('one more');
            answerPmdApi(http, 'POST', POST, { status: 403, body: { message: WIKI_COMMENT_ERRORS.capReached } });
            expect(await write).toEqual({
                ok: false,
                reason: WIKI_COMMENT_ERRORS.capReached,
            });

            // The validation pipe answers with an array of messages.
            write = service.postComment('plain words');
            answerPmdApi(http, 'POST', POST, {
                status: 400,
                body: { message: ['body: ' + WIKI_COMMENT_ERRORS.html, WIKI_COMMENT_ERRORS.html] },
            });
            expect(await write).toEqual({
                ok: false,
                reason: WIKI_COMMENT_ERRORS.html,
            });

            // Prose is never matched on: an unnamed refusal is `failed`, never
            // a guess at which one it was.
            write = service.postComment('plain words');
            answerPmdApi(http, 'POST', POST, { status: 500, body: { message: 'Internal server error' } });
            expect(await write).toEqual({
                ok: false,
                reason: 'failed',
            });

            // …and a refusal with no JSON body at all is `failed` too.
            write = service.postComment('plain words');
            answerPmdApi(http, 'POST', POST, { status: 502, body: '<html>Bad gateway</html>' });
            expect(await write).toEqual({ ok: false, reason: 'failed' });
        });

        it('reads the throttle off the status, where it lives', async () => {
            const { service, http } = build(true);
            const write = service.postComment('again');
            answerPmdApi(http, 'POST', POST, { status: 429, body: { message: 'ThrottlerException' } });
            expect(await write).toEqual({ ok: false, reason: 'throttled' });
        });

        it('treats an expired session as signed out rather than as a failure, after one renewal', async () => {
            const { service, http, renewSession } = build(true);
            const write = service.postComment('hello');
            answerPmdApi(http, 'POST', POST, { status: 401, body: { message: 'Unauthorized' } });
            expect(await write).toEqual({
                ok: false,
                reason: 'signed_out',
            });
            expect(renewSession).toHaveBeenCalledTimes(1);
        });

        it('edits and deletes by id, and takes the tombstone the delete answers with', async () => {
            const { service, http } = build(true);
            const edit = service.editComment(comment.id, ' fixed ');
            const patch = answerPmdApi(http, 'PATCH', ONE, { body: { ...comment, body: 'fixed' } });
            expect(patch.request.body).toEqual({ body: 'fixed' });
            expect(await edit).toEqual({
                ok: true,
                comment: { ...comment, body: 'fixed' },
            });

            const tombstone = {
                ...comment,
                deleted: true,
                body: '',
                authorName: '',
                authorAvatar: null,
                isMine: false,
            };
            const remove = service.deleteComment(comment.id);
            const request = answerPmdApi(http, 'DELETE', ONE, { body: tombstone });
            expect(request.request.body).toBeNull();
            expect(await remove).toEqual({
                ok: true,
                comment: tombstone,
            });
        });

        it('does not invent a comment from a 2xx it cannot read', async () => {
            const { service, http } = build(true);

            let write = service.postComment('hello');
            answerPmdApi(http, 'POST', POST, { body: { id: 7 } });
            expect(await write).toEqual({ ok: false, reason: 'failed' });

            write = service.postComment('hello');
            answerPmdApiUnreadable(http, 'POST', POST, '<html>edge</html>');
            expect(await write).toEqual({ ok: false, reason: 'failed' });
        });

        it('is offline, not refused, when nothing answered', async () => {
            const { service, http } = build(true);
            const write = service.postComment('hello');
            failPmdApiOffline(http, 'POST', POST);
            expect(await write).toEqual({ ok: false, reason: 'offline' });
        });

        it('is offline when the comments’ own timeout runs out', async () => {
            vi.useFakeTimers();
            const { service, http } = build(true);
            const write = service.postComment('hello');
            http.expectOne({ method: 'POST', url: POST });
            await vi.advanceTimersByTimeAsync(WIKI_COMMENTS.requestTimeoutMs);
            expect(await write).toEqual({ ok: false, reason: 'offline' });
        });
    });
});
