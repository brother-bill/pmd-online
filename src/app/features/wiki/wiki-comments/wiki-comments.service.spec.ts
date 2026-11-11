import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { WIKI_COMMENT_ERRORS, WIKI_COMMENT_LIMITS } from '@singularity/pmd-contracts';
import type { WikiComment } from '@singularity/pmd-contracts';
import { WikiCommentsService } from './wiki-comments.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { BuildVersionService } from '../../../core/services/build-version/build-version.service';

/**
 * The comment transport, against a stubbed `fetch`.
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

function answer(body: unknown, init: { status?: number; ok?: boolean } = {}): Response {
    const status = init.status ?? 200;
    return {
        ok: init.ok ?? status < 400,
        status,
        json: async () => body,
    } as Response;
}

/**
 * `version` is what `BuildVersionService` reads — `dev` unless a test says
 * otherwise, which is what an unstamped local build reports.
 */
function build(
    signedIn: boolean,
    version = 'dev',
): {
    service: WikiCommentsService;
    fetch: ReturnType<typeof vi.fn>;
} {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: PmdAuthService,
                useValue: {
                    isSignedIn: () => signedIn,
                    renewSession: async () => false,
                },
            },
            { provide: BuildVersionService, useValue: { version: () => version } },
        ],
    });
    return { service: TestBed.inject(WikiCommentsService), fetch: fetchMock };
}

describe('WikiCommentsService', () => {
    beforeEach(() => vi.useRealTimers());
    afterEach(() => vi.unstubAllGlobals());

    describe('reading', () => {
        it('reads the list signed out, and asks for the contract’s page size', async () => {
            const { service, fetch } = build(false);
            fetch.mockResolvedValue(answer({ ...emptyPage, items: [comment] }));

            const page = await service.listComments();

            expect(page?.items[0].authorName).toBe('Jolly Riolu #1337');
            const [url, init] = fetch.mock.calls[0];
            expect(url).toBe(`/api/pmd/wiki/comments?limit=${WIKI_COMMENT_LIMITS.pageDefault}`);
            expect(new Headers(init.headers).has('Authorization')).toBe(false);
        });

        it('carries the cookie session when there is one — `isMine` is computed per viewer', async () => {
            const { service, fetch } = build(true);
            fetch.mockResolvedValue(answer(emptyPage));

            await service.listComments('cursor-2');

            const [url, init] = fetch.mock.calls[0];
            expect(url).toContain('cursor=cursor-2');
            expect(init.credentials).toBe('include');
            expect(new Headers(init.headers).has('Authorization')).toBe(false);
        });

        it('narrows the list to one patch with ?patch=<tag>, cursor and all', async () => {
            const { service, fetch } = build(false);
            fetch.mockResolvedValue(answer(emptyPage));

            await service.listComments(null, '2026.09.04+37431dc');
            await service.listComments('cursor-2', '2026.09.04+37431dc');

            const first = new URL(fetch.mock.calls[0][0], 'http://x');
            expect(first.searchParams.get('patch')).toBe('2026.09.04+37431dc');
            const second = new URL(fetch.mock.calls[1][0], 'http://x');
            expect(second.searchParams.get('patch')).toBe('2026.09.04+37431dc');
            expect(second.searchParams.get('cursor')).toBe('cursor-2');
        });

        it('reads one thread by its root', async () => {
            const { service, fetch } = build(false);
            fetch.mockResolvedValue(answer(emptyPage));
            await service.listReplies('root-id');
            expect(fetch.mock.calls[0][0]).toContain('/pmd/wiki/comments/root-id/replies?');
        });

        it('answers null for every no-answer, rather than half a page', async () => {
            const { service, fetch } = build(false);

            fetch.mockResolvedValue(answer({ statusCode: 500 }, { status: 500 }));
            expect(await service.listComments()).toBeNull();

            // A body the contract does not recognise is a deployment skew, and
            // the wiki must degrade to "unavailable", never to half a comment.
            fetch.mockResolvedValue(answer({ items: [{ id: 1 }] }));
            expect(await service.listComments()).toBeNull();

            fetch.mockRejectedValue(new Error('offline'));
            expect(await service.listComments()).toBeNull();
        });
    });

    describe('writing', () => {
        it('checks the contract’s body rule before spending a request', async () => {
            const { service, fetch } = build(true);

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
            fetch.mockResolvedValue(answer(comment));
            expect((await service.postComment('a < b, and I <3 this game')).ok).toBe(true);
            expect(fetch).toHaveBeenCalledTimes(1);
        });

        it('sends a reply as its parent’s answer, trimmed', async () => {
            const { service, fetch } = build(true);
            fetch.mockResolvedValue(answer(comment));

            await service.postComment('  thanks!  ', 'parent-id');

            const [url, init] = fetch.mock.calls[0];
            expect(url).toBe('/api/pmd/wiki/comments');
            expect(init.method).toBe('POST');
            expect(JSON.parse(init.body)).toEqual({ body: 'thanks!', parentId: 'parent-id' });
        });

        it('sends the build it is running as gameVersion, on a comment and on a reply', async () => {
            const { service, fetch } = build(true, '2026.09.23+abc1234');
            fetch.mockResolvedValue(answer(comment));

            await service.postComment('On this build.');
            await service.postComment('And a reply.', 'parent-id');

            expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
                body: 'On this build.',
                gameVersion: '2026.09.23+abc1234',
            });
            expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
                body: 'And a reply.',
                parentId: 'parent-id',
                gameVersion: '2026.09.23+abc1234',
            });
        });

        it('omits gameVersion for a dev build, and for a stamp the contract would refuse', async () => {
            for (const version of ['dev', 'not-a-version', '2026.09.23']) {
                const { service, fetch } = build(true, version);
                fetch.mockResolvedValue(answer(comment));
                await service.postComment('Hello.');
                expect(JSON.parse(fetch.mock.calls[0][1].body), version).toEqual({ body: 'Hello.' });
            }
        });

        it('refuses to write at all signed out, rather than asking anonymously', async () => {
            const { service, fetch } = build(false);
            expect(await service.postComment('hello')).toEqual({ ok: false, reason: 'signed_out' });
            expect(fetch).not.toHaveBeenCalled();
        });

        it('names the server’s refusal, and only one it knows', async () => {
            const { service, fetch } = build(true);

            fetch.mockResolvedValue(
                answer({ message: WIKI_COMMENT_ERRORS.capReached }, { status: 403 }),
            );
            expect(await service.postComment('one more')).toEqual({
                ok: false,
                reason: WIKI_COMMENT_ERRORS.capReached,
            });

            // The validation pipe answers with an array of messages.
            fetch.mockResolvedValue(
                answer(
                    { message: ['body: ' + WIKI_COMMENT_ERRORS.html, WIKI_COMMENT_ERRORS.html] },
                    { status: 400 },
                ),
            );
            expect(await service.postComment('plain words')).toEqual({
                ok: false,
                reason: WIKI_COMMENT_ERRORS.html,
            });

            // Prose is never matched on: an unnamed refusal is `failed`, never
            // a guess at which one it was.
            fetch.mockResolvedValue(answer({ message: 'Internal server error' }, { status: 500 }));
            expect(await service.postComment('plain words')).toEqual({
                ok: false,
                reason: 'failed',
            });
        });

        it('reads the throttle off the status, where it lives', async () => {
            const { service, fetch } = build(true);
            fetch.mockResolvedValue(answer({ message: 'ThrottlerException' }, { status: 429 }));
            expect(await service.postComment('again')).toEqual({ ok: false, reason: 'throttled' });
        });

        it('treats an expired session as signed out rather than as a failure', async () => {
            const { service, fetch } = build(true);
            fetch.mockResolvedValue(answer({ message: 'Unauthorized' }, { status: 401 }));
            expect(await service.postComment('hello')).toEqual({
                ok: false,
                reason: 'signed_out',
            });
        });

        it('edits and deletes by id, and takes the tombstone the delete answers with', async () => {
            const { service, fetch } = build(true);
            fetch.mockResolvedValue(answer({ ...comment, body: 'fixed' }));
            expect(await service.editComment(comment.id, 'fixed')).toEqual({
                ok: true,
                comment: { ...comment, body: 'fixed' },
            });
            expect(fetch.mock.calls[0][1].method).toBe('PATCH');

            fetch.mockClear();
            const tombstone = {
                ...comment,
                deleted: true,
                body: '',
                authorName: '',
                authorAvatar: null,
                isMine: false,
            };
            fetch.mockResolvedValue(answer(tombstone));
            expect(await service.deleteComment(comment.id)).toEqual({
                ok: true,
                comment: tombstone,
            });
            const [url, init] = fetch.mock.calls[0];
            expect(url).toBe(`/api/pmd/wiki/comments/${comment.id}`);
            expect(init.method).toBe('DELETE');
            expect(init.body).toBeUndefined();
        });

        it('does not invent a comment from a 2xx it cannot read', async () => {
            const { service, fetch } = build(true);
            fetch.mockResolvedValue(answer({ id: 7 }));
            expect(await service.postComment('hello')).toEqual({ ok: false, reason: 'failed' });
        });

        it('is offline, not refused, when nothing answered', async () => {
            const { service, fetch } = build(true);
            fetch.mockRejectedValue(new Error('network'));
            expect(await service.postComment('hello')).toEqual({ ok: false, reason: 'offline' });
        });
    });
});
