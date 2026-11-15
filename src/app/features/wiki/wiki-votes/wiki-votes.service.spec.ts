import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { WIKI_VOTE_ERRORS } from '@singularity/pmd-contracts';
import type { WikiVoteTally } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { WIKI_COMMENTS } from '../../../shared/config/balance.config';
import { enText } from '../../../../testing/en-pack';
import { WIKI_VOTE_REFUSAL_KEYS, WikiVotesService, votePath } from './wiki-votes.service';
import type { WikiVoteRefusal } from './wiki-votes.service';

/**
 * The vote transport, against a stubbed `fetch`: the routes and verbs the
 * contract names for both targets, the tally as the only answer, and every
 * refusal named rather than collapsed.
 */

const tally: WikiVoteTally = { up: 3, down: 1, mine: 'up' };
const comment = { kind: 'comment', id: 'c/1' } as const;
const note = { kind: 'patch_note', tag: '2026.11.15+abc1234' } as const;

describe('WikiVotesService', () => {
    let fetchMock: Mock<(url: string, init: RequestInit) => Promise<Response>>;
    let signedIn: boolean;
    let renewSession: Mock<() => Promise<boolean>>;

    function service(): WikiVotesService {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [{ provide: PmdAuthService, useValue: { isSignedIn: () => signedIn, renewSession } }],
        });
        return TestBed.inject(WikiVotesService);
    }

    beforeEach(() => {
        signedIn = true;
        renewSession = vi.fn(async () => false);
        fetchMock = vi.fn(async () => Response.json(tally));
        vi.stubGlobal('fetch', fetchMock);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    const initOf = (call = 0) => fetchMock.mock.calls[call][1];

    it('casts with a PUT of the value and answers the server’s tally', async () => {
        expect(await service().cast(comment, 'up')).toEqual({ ok: true, tally });
        expect(fetchMock).toHaveBeenCalledWith('/api/pmd/wiki/comments/c%2F1/vote', expect.objectContaining({
            method: 'PUT',
            credentials: 'include',
        }));
        expect(initOf().body).toBe('{"value":"up"}');
        expect(new Headers(initOf().headers).get('Content-Type')).toBe('application/json');
    });

    it('removes with a bodiless DELETE', async () => {
        const after = { up: 2, down: 1, mine: null };
        fetchMock.mockResolvedValueOnce(Response.json(after));
        expect(await service().remove(comment)).toEqual({ ok: true, tally: after });
        expect(initOf().method).toBe('DELETE');
        expect(initOf().body).toBeUndefined();
    });

    it('takes a patch note the same way, its tag encoded', async () => {
        await service().cast(note, 'down');
        expect(fetchMock.mock.calls[0][0]).toBe('/api/pmd/patch-notes/2026.11.15%2Babc1234/vote');
        expect(votePath(note)).toBe('/pmd/patch-notes/2026.11.15%2Babc1234/vote');
    });

    it('refuses a guest before any request', async () => {
        signedIn = false;
        expect(await service().cast(comment, 'up')).toEqual({ ok: false, reason: 'signed_out' });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('renews the session once on a 401, and names it when that fails', async () => {
        fetchMock.mockResolvedValue(Response.json({ message: 'Unauthorized' }, { status: 401 }));
        expect(await service().cast(comment, 'up')).toEqual({ ok: false, reason: 'signed_out' });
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
        fetchMock.mockResolvedValue(Response.json(body, { status }));
        expect(await service().cast(comment, 'up')).toEqual({ ok: false, reason });
    });

    it('calls a tally it cannot read failed, not a vote', async () => {
        fetchMock.mockResolvedValue(Response.json({ up: -1, down: 0, mine: null }));
        expect(await service().cast(comment, 'up')).toEqual({ ok: false, reason: 'failed' });
    });

    it('calls no answer offline', async () => {
        fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
        expect(await service().cast(comment, 'up')).toEqual({ ok: false, reason: 'offline' });
    });

    it('gives up after the comments’ own timeout', async () => {
        vi.useFakeTimers();
        fetchMock.mockImplementation(() => new Promise(() => undefined));
        const pending = service().cast(comment, 'up');
        await vi.advanceTimersByTimeAsync(WIKI_COMMENTS.requestTimeoutMs);
        expect(await pending).toEqual({ ok: false, reason: 'offline' });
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
