import type { Mock } from 'vitest';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { WIKI_VOTE_ERRORS } from '@singularity/pmd-contracts';
import type { WikiVoteTally } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { WIKI_COMMENTS } from '../../../shared/config/balance.config';
import { enText } from '../../../../testing/en-pack';
import { answerPmdApi, answerPmdApiUnreadable, failPmdApiOffline } from '../../../../testing/pmd-api-testing';
import { WIKI_VOTE_REFUSAL_KEYS, WikiVotesService } from './wiki-votes.service';
import type { WikiVoteRefusal } from './wiki-votes.service';

/**
 * The vote transport, through the generated client (`PmdWikiService`,
 * `PmdPatchNotesService`) and `pmdCall`, answered by `HttpTestingController`:
 * the routes and verbs the contract names for both targets, the tally as the
 * only answer, and every refusal named rather than collapsed.
 */

const tally: WikiVoteTally = { up: 3, down: 1, mine: 'up' };
const comment = { kind: 'comment', id: 'c/1' } as const;
const note = { kind: 'patch_note', tag: '2026.11.15+abc1234' } as const;
/** The routes, ids and tags encoded: a tag carries a `+`. */
const COMMENT_VOTE = '/api/pmd/wiki/comments/c%2F1/vote';
const NOTE_VOTE = '/api/pmd/patch-notes/2026.11.15%2Babc1234/vote';

describe('WikiVotesService', () => {
    let http: HttpTestingController;
    let signedIn: boolean;
    let renewSession: Mock<() => Promise<boolean>>;

    function service(): WikiVotesService {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [{ provide: PmdAuthService, useValue: { isSignedIn: () => signedIn, renewSession } }],
        });
        http = TestBed.inject(HttpTestingController);
        return TestBed.inject(WikiVotesService);
    }

    beforeEach(() => {
        signedIn = true;
        renewSession = vi.fn(async () => false);
    });
    afterEach(() => {
        vi.useRealTimers();
        TestBed.inject(HttpTestingController).verify();
    });

    it('casts with a PUT of the value and answers the server’s tally', async () => {
        const vote = service().cast(comment, 'up');
        const request = answerPmdApi(http, 'PUT', COMMENT_VOTE, { body: tally });
        expect(await vote).toEqual({ ok: true, tally });
        expect(request.request.withCredentials).toBe(true);
        expect(request.request.body).toEqual({ value: 'up' });
        expect(request.request.headers.get('Content-Type')).toBe('application/json');
    });

    it('removes with a bodiless DELETE', async () => {
        const after = { up: 2, down: 1, mine: null };
        const vote = service().remove(comment);
        const request = answerPmdApi(http, 'DELETE', COMMENT_VOTE, { body: after });
        expect(await vote).toEqual({ ok: true, tally: after });
        expect(request.request.body).toBeNull();
    });

    it('takes a patch note the same way, its tag encoded', async () => {
        const votes = service();
        const cast = votes.cast(note, 'down');
        expect(answerPmdApi(http, 'PUT', NOTE_VOTE, { body: tally }).request.body).toEqual({ value: 'down' });
        expect(await cast).toEqual({ ok: true, tally });

        const remove = votes.remove(note);
        expect(answerPmdApi(http, 'DELETE', NOTE_VOTE, { body: tally }).request.body).toBeNull();
        expect(await remove).toEqual({ ok: true, tally });
    });

    it('refuses a guest before any request', async () => {
        signedIn = false;
        expect(await service().cast(comment, 'up')).toEqual({ ok: false, reason: 'signed_out' });
        // `verify()` after the test: nothing was sent.
    });

    it('renews the session once on a 401, and names it when that fails', async () => {
        const vote = service().cast(comment, 'up');
        answerPmdApi(http, 'PUT', COMMENT_VOTE, { status: 401, body: { message: 'Unauthorized' } });
        expect(await vote).toEqual({ ok: false, reason: 'signed_out' });
        expect(renewSession).toHaveBeenCalledTimes(1);
    });

    it.each([
        [404, { message: WIKI_VOTE_ERRORS.targetNotFound }, 'vote_target_not_found'],
        [403, { message: WIKI_VOTE_ERRORS.ownComment }, 'vote_own_comment'],
        [409, { message: [WIKI_VOTE_ERRORS.targetDeleted] }, 'vote_target_deleted'],
        [409, { code: WIKI_VOTE_ERRORS.targetDeleted }, 'vote_target_deleted'],
        [400, { message: 'something else' }, 'failed'],
        [429, {}, 'throttled'],
        [503, {}, 'failed'],
    ] as const)('names a %i %j as %s', async (status, body, reason) => {
        const vote = service().cast(comment, 'up');
        answerPmdApi(http, 'PUT', COMMENT_VOTE, { status, body });
        expect(await vote).toEqual({ ok: false, reason });
    });

    it('calls a tally it cannot read failed, not a vote', async () => {
        const votes = service();
        let vote = votes.cast(comment, 'up');
        answerPmdApi(http, 'PUT', COMMENT_VOTE, { body: { up: -1, down: 0, mine: null } });
        expect(await vote).toEqual({ ok: false, reason: 'failed' });

        vote = votes.cast(comment, 'up');
        answerPmdApiUnreadable(http, 'PUT', COMMENT_VOTE, '<html>edge</html>');
        expect(await vote).toEqual({ ok: false, reason: 'failed' });
    });

    it('calls no answer offline', async () => {
        const vote = service().cast(comment, 'up');
        failPmdApiOffline(http, 'PUT', COMMENT_VOTE);
        expect(await vote).toEqual({ ok: false, reason: 'offline' });
    });

    it('gives up after the comments’ own timeout', async () => {
        vi.useFakeTimers();
        const pending = service().cast(comment, 'up');
        const request = http.expectOne({ method: 'PUT', url: COMMENT_VOTE });
        await vi.advanceTimersByTimeAsync(WIKI_COMMENTS.requestTimeoutMs);
        expect(await pending).toEqual({ ok: false, reason: 'offline' });
        expect(request.cancelled).toBe(true);
    });

    it('has an English line for every refusal', () => {
        const reasons: WikiVoteRefusal[] = [
            ...Object.values(WIKI_VOTE_ERRORS), 'signed_out', 'throttled', 'offline', 'failed',
        ];
        for (const reason of reasons) {
            expect(enText(WIKI_VOTE_REFUSAL_KEYS[reason])).not.toBe(WIKI_VOTE_REFUSAL_KEYS[reason]);
        }
    });
});
