import { Injectable, inject } from '@angular/core';
import { PmdPatchNotesService, PmdWikiService, PmdWikiVoteValue } from '@singularity/contracts/angular';
import { WIKI_VOTE_ERROR_CODES, WikiVoteTallySchema } from '@singularity/pmd-contracts';
import type { WikiVoteErrorCode, WikiVoteTally, WikiVoteValue } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { WIKI_COMMENTS } from '../../../shared/config/balance.config';
import { pmdCall } from '../../../shared/lib/http/pmd-call';
import type { PmdCallSend } from '../../../shared/lib/http/pmd-call';
import { isRecord } from '../../../shared/lib/util/is-record';
import type { PmdRequestRefused } from '../../../shared/lib/http/pmd-request';

/**
 * What a vote is ON. The contract has two targets and the same verbs on each
 * (`wiki-votes.ts`'s header), so the transport takes either and the control
 * never knows which it is drawing for: the patch notes wire it in by passing
 * `{ kind: 'patch_note', tag }`.
 */
export type WikiVoteTarget =
    | { readonly kind: 'comment'; readonly id: string }
    | { readonly kind: 'patch_note'; readonly tag: string };

/**
 * Why a vote did not land, in ONE union the control switches on.
 *
 * The contract's codes travel through as the server spelled them. Added are
 * the refusals the server has no code for because they are not its answer:
 * no session (`signed_out`), the throttle (`throttled`), no answer at all
 * (`offline`, a timeout included) and an answer this build cannot name
 * (`failed`: a 500, or a tally it cannot read).
 */
export type WikiVoteRefusal = WikiVoteErrorCode | 'signed_out' | 'throttled' | 'offline' | 'failed';

export type WikiVoteWrite =
    | { ok: true; tally: WikiVoteTally }
    | { ok: false; reason: WikiVoteRefusal };

/**
 * Every refusal, and the line the player reads for it.
 *
 * A table of LITERAL keys, as `REFUSAL_KEYS` is for comments, so that
 * `validate:story-keys` sees every one of them; a key built from the reason
 * would be invisible to it and ship raw the first time a code was added.
 */
export const WIKI_VOTE_REFUSAL_KEYS: Readonly<Record<WikiVoteRefusal, string>> = {
    vote_target_not_found: 'story.wiki.votes.error.gone',
    vote_own_comment: 'story.wiki.votes.error.own',
    vote_target_deleted: 'story.wiki.votes.error.gone',
    signed_out: 'story.wiki.votes.error.signedOut',
    throttled: 'story.wiki.votes.error.throttled',
    offline: 'story.wiki.votes.error.offline',
    failed: 'story.wiki.votes.error.failed',
};

/**
 * Thumbs up / down on the wiki (#4263, complaint 3), against the contract's
 * `PUT|DELETE …/vote` routes, through the generated client
 * (`PmdWikiService` for a comment, `PmdPatchNotesService` for a note) and
 * `pmdCall`, with the session renewed once on a 401.
 *
 * **Server-authoritative.** Both writes answer the target's tally as it
 * stands after the write, counting the viewer's own vote, and that tally is
 * the only thing the caller draws. Nothing here predicts a count: one vote
 * per account per target is the server's rule, and a client that added one
 * on a press would show a number the server never had the moment two tabs,
 * or two players, voted at once.
 *
 * Never throws: every way a write ends is a {@link WikiVoteWrite}.
 */
@Injectable({ providedIn: 'root' })
export class WikiVotesService {
    private readonly auth = inject(PmdAuthService);
    private readonly wiki = inject(PmdWikiService);
    private readonly patchNotes = inject(PmdPatchNotesService);

    /** Does this player have an account to vote with? A guest cannot. */
    get signedIn(): boolean {
        return this.auth.isSignedIn();
    }

    /** Cast a vote, or change it: a second `PUT` replaces the first. */
    cast(target: WikiVoteTarget, value: WikiVoteValue): Promise<WikiVoteWrite> {
        const pmdCastWikiVote = { value: WIRE_VOTE[value] };
        return this.write(
            target.kind === 'comment'
                ? ctx => this.wiki.pmdVoteOnWikiComment({ id: target.id, pmdCastWikiVote }, 'response', false, { context: ctx })
                : ctx => this.patchNotes.pmdVoteOnPatchNote({ tag: target.tag, pmdCastWikiVote }, 'response', false, { context: ctx }),
        );
    }

    /** Take the viewer's vote back. Removing a vote never cast still succeeds. */
    remove(target: WikiVoteTarget): Promise<WikiVoteWrite> {
        return this.write(
            target.kind === 'comment'
                ? ctx => this.wiki.pmdRemoveWikiCommentVote({ id: target.id }, 'response', false, { context: ctx })
                : ctx => this.patchNotes.pmdRemovePatchNoteVote({ tag: target.tag }, 'response', false, { context: ctx }),
        );
    }

    private async write(send: PmdCallSend): Promise<WikiVoteWrite> {
        // Refused here rather than at the server: the player needs to be
        // told to sign in, and a request with no session cannot say more.
        if (!this.auth.isSignedIn()) return { ok: false, reason: 'signed_out' };
        const result = await pmdCall(send, {
            schema: WikiVoteTallySchema,
            timeoutMs: WIKI_COMMENTS.requestTimeoutMs,
            session: this.auth,
        });
        return result.ok ? { ok: true, tally: result.data } : { ok: false, reason: refusalOf(result) };
    }
}

/** A vote as the generated client spells it. */
const WIRE_VOTE: Readonly<Record<WikiVoteValue, PmdWikiVoteValue>> = {
    up: PmdWikiVoteValue.Up,
    down: PmdWikiVoteValue.Down,
};

/**
 * What the server just refused with.
 *
 * In the wiki family the code IS the exception message, so the body's
 * `message` (a string, or nest's validation array of them) is searched for a
 * code this build knows, with api-time's `{ code }` read too. A refusal it
 * cannot name is `failed`, never a guess.
 */
function refusalOf(result: PmdRequestRefused): WikiVoteRefusal {
    switch (result.refusal) {
        case 'signed-out':
            return 'signed_out';
        case 'rate-limited':
            return 'throttled';
        case 'offline':
        case 'timeout':
        case 'aborted':
            return 'offline';
        case 'unavailable':
        case 'malformed':
            return 'failed';
        case 'refused':
            return codeIn(result.body) ?? 'failed';
    }
}

function codeIn(body: unknown): WikiVoteErrorCode | null {
    if (!isRecord(body)) return null;
    const { message, code } = body;
    const codes: readonly string[] = WIKI_VOTE_ERROR_CODES;
    for (const part of [...(Array.isArray(message) ? message : [message]), code]) {
        if (typeof part === 'string' && codes.includes(part)) return part as WikiVoteErrorCode;
    }
    return null;
}
