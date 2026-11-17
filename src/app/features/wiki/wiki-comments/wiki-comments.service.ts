import { Injectable, inject } from '@angular/core';
import { PmdWikiService } from '@singularity/contracts/angular';
import {
    GameVersionSchema,
    WIKI_COMMENT_ERRORS,
    WIKI_COMMENT_ERROR_CODES,
    WIKI_COMMENT_LIMITS,
    WikiCommentBodySchema,
    WikiCommentPageSchema,
    WikiCommentSchema,
} from '@singularity/pmd-contracts';
import type { WikiComment, WikiCommentErrorCode, WikiCommentPage } from '@singularity/pmd-contracts';
import { WIKI_COMMENTS } from '../../../shared/config/balance.config';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import {
    BuildVersionService,
    DEV_BUILD_VERSION,
} from '../../../core/services/build-version/build-version.service';
import { pmdCall } from '../../../shared/lib/http/pmd-call';
import type { PmdCallSend } from '../../../shared/lib/http/pmd-call';
import type { PmdRequestRefused } from '../../../shared/lib/http/pmd-request';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * Why a write did not happen, in ONE union the UI switches on.
 *
 * The contract's own codes (`comment_cap_reached` and friends) travel through
 * unchanged — they are the server's words and re-spelling them here would be a
 * second table to keep in step. What is added are the three refusals the
 * server has no code for because they are not its answer: a request that never
 * arrived (`offline`), an answer this client cannot name (`failed`, e.g. a
 * 500), and the throttle (`throttled`), which is a status and not a body.
 *
 * `empty`/`too_long` come from checking the contract's own body rule BEFORE
 * sending. That check is not a substitute for the server's — the server runs
 * the same schema — it is so that a player who pasted 3,000 characters is told
 * so by the box they are typing in rather than by a round trip.
 */
export type WikiCommentRefusal =
    | WikiCommentErrorCode
    | 'throttled'
    | 'signed_out'
    | 'empty'
    | 'too_long'
    | 'failed'
    | 'offline';

export type WikiCommentWrite =
    | { ok: true; comment: WikiComment }
    | { ok: false; reason: WikiCommentRefusal };

/**
 * The wiki's comment transport (owner, 2026-09-21; api-time #73).
 *
 * Four rules shape it, and they are the reasons every method looks the way
 * it does:
 *
 * 1. **Reading is public, writing is not.** Both `GET`s are `@Public()` on
 *    the server, so a signed-out visitor reads the whole thread list. The
 *    session cookies still go with a read (as with every api-time call),
 *    because `isMine` — which
 *    is what the Edit/Delete affordances render from — is computed per viewer
 *    and is false without it.
 * 2. **A read never throws and never blocks the page.** `null` is the single
 *    "no answer" (offline, timed out, refused, or a body that does not match
 *    the contract) and the wiki renders its own line for it. A deployment
 *    skew must degrade to "comments are unavailable", never to half a comment.
 * 3. **A write answers with a named refusal, not a boolean.** The whole point
 *    of the ticket's `comment_cap_reached` is that the player is TOLD what
 *    happened, and a transport that collapsed every failure into `null` could
 *    not tell a cap from a typo.
 * 4. **Bodies go through the contract's schema on the way out.** Only the
 *    fields `PostWikiCommentSchema`/`EditWikiCommentSchema` name can reach the
 *    wire, and the plain-text rule is enforced where the player can act on it.
 */
@Injectable({ providedIn: 'root' })
export class WikiCommentsService {
    private readonly auth = inject(PmdAuthService);
    private readonly build = inject(BuildVersionService);
    private readonly api = inject(PmdWikiService);

    /** Does this player have an account to post with? */
    get signedIn(): boolean {
        return this.auth.isSignedIn();
    }

    // ─── reads ───

    /**
     * Top-level comments, newest first. `null` = the server did not answer.
     *
     * `patch` narrows the list to one release's window (`?patch=<tag>`) — by
     * when a comment was POSTED, not by the `gameVersion` it carries; the
     * contract's `WikiCommentListQuerySchema` says why. `null` is every patch.
     */
    listComments(
        cursor: string | null = null,
        patch: string | null = null,
    ): Promise<WikiCommentPage | null> {
        return this.readPage(ctx =>
            this.api.pmdListWikiComments(
                { ...pageQuery(cursor), ...(patch ? { patch } : {}) },
                'response',
                false,
                { context: ctx },
            ),
        );
    }

    /**
     * One thread, flat and oldest first — every descendant of `rootId`, not
     * only its direct answers, which is what makes it read as a conversation.
     */
    listReplies(rootId: string, cursor: string | null = null): Promise<WikiCommentPage | null> {
        return this.readPage(ctx =>
            this.api.pmdListWikiCommentReplies({ rootId, ...pageQuery(cursor) }, 'response', false, {
                context: ctx,
            }),
        );
    }

    // ─── writes ───

    /** Leave a comment, or (with `parentId`) answer one — including your own. */
    async postComment(body: string, parentId?: string): Promise<WikiCommentWrite> {
        const refusal = checkBody(body);
        if (refusal) return { ok: false, reason: refusal };
        const gameVersion = this.gameVersion();
        const pmdPostWikiComment = {
            body: body.trim(),
            ...(parentId ? { parentId } : {}),
            ...(gameVersion ? { gameVersion } : {}),
        };
        return this.write(ctx =>
            this.api.pmdPostWikiComment({ pmdPostWikiComment }, 'response', false, { context: ctx }),
        );
    }

    /** Rewrite your own comment; the answer carries the new `editedAt`. */
    async editComment(id: string, body: string): Promise<WikiCommentWrite> {
        const refusal = checkBody(body);
        if (refusal) return { ok: false, reason: refusal };
        const pmdEditWikiComment = { body: body.trim() };
        return this.write(ctx =>
            this.api.pmdEditWikiComment({ id, pmdEditWikiComment }, 'response', false, { context: ctx }),
        );
    }

    /**
     * Delete your own comment. The answer is the TOMBSTONE, not a 204: the
     * page takes the row away (a player never sees a deleted comment), and
     * the tombstone's `id`/`rootId` say where it was.
     */
    deleteComment(id: string): Promise<WikiCommentWrite> {
        return this.write(ctx =>
            this.api.pmdDeleteWikiComment({ id }, 'response', false, { context: ctx }),
        );
    }

    /**
     * The build this player is running, for the comment's version chip — or
     * nothing. A local build (`dev`) says nothing, because "dev" groups no
     * one's comments with anyone's. A stamp that does not match the
     * contract's `GameVersionSchema` says nothing either: the server would
     * refuse the WHOLE comment over it, and a version label is never worth a
     * player's words.
     */
    private gameVersion(): string | null {
        const version = this.build.version();
        if (version === DEV_BUILD_VERSION) return null;
        return GameVersionSchema.safeParse(version).success ? version : null;
    }

    // ─── transport ───

    /**
     * A read through `pmdCall`: the session goes with it, and is renewed on
     * a 401, only when there is one. A guest's read is one plain request.
     */
    private async readPage(send: PmdCallSend): Promise<WikiCommentPage | null> {
        const result = await pmdCall(send, {
            schema: WikiCommentPageSchema,
            timeoutMs: WIKI_COMMENTS.requestTimeoutMs,
            ...(this.auth.isSignedIn() ? { session: this.auth } : {}),
        });
        return result.ok ? result.data : null;
    }

    private async write(send: PmdCallSend): Promise<WikiCommentWrite> {
        // Refused here rather than at the server, because the player
        // needs to be told to sign in again.
        if (!this.auth.isSignedIn()) return { ok: false, reason: 'signed_out' };
        const result = await pmdCall(send, {
            schema: WikiCommentSchema,
            timeoutMs: WIKI_COMMENTS.requestTimeoutMs,
            session: this.auth,
        });
        // A 2xx whose body this build cannot read (`malformed`) is still a
        // comment the server stored, so it is not `offline` — but it cannot
        // be drawn, and inventing a row from the request would put a comment
        // on screen that may differ from the one that was saved.
        return result.ok ? { ok: true, comment: result.data } : { ok: false, reason: refusalFor(result) };
    }
}

/** The page size every read asks for, and the cursor when there is one. */
function pageQuery(cursor: string | null): { limit: number; cursor?: string } {
    return { limit: WIKI_COMMENT_LIMITS.pageDefault, ...(cursor ? { cursor } : {}) };
}

/**
 * The contract's body rule, run before the request.
 *
 * The three outcomes are separated because a player can act on each one
 * differently: write something, shorten it, or take the markup out.
 */
function checkBody(body: string): WikiCommentRefusal | null {
    const parsed = WikiCommentBodySchema.safeParse(body);
    if (parsed.success) return null;
    if (parsed.error.issues.some(issue => issue.message === WIKI_COMMENT_ERRORS.html)) {
        return WIKI_COMMENT_ERRORS.html;
    }
    return body.trim().length === 0 ? 'empty' : 'too_long';
}

/**
 * What the server just refused with.
 *
 * The code IS the exception message in this family (`WIKI_COMMENT_ERRORS`'
 * header), so the body is searched for a code we know rather than matched on
 * prose — nest wraps a message as a string, and its validation pipe as an
 * array of them. A refusal we cannot name is `failed`, never a guess: telling
 * a player they hit the 100-comment cap when the server fell over would be a
 * dead end with no action behind it.
 */
function refusalFor(result: PmdRequestRefused): WikiCommentRefusal {
    switch (result.refusal) {
        case 'rate-limited':
            return 'throttled';
        case 'signed-out':
            return 'signed_out';
        case 'offline':
        case 'timeout':
        case 'aborted':
            return 'offline';
        case 'malformed':
            return 'failed';
        case 'refused':
        case 'unavailable':
            return codeIn(result.body) ?? 'failed';
    }
}

function codeIn(body: unknown): WikiCommentErrorCode | null {
    if (!isRecord(body)) return null;
    const { message } = body;
    const codes: readonly string[] = WIKI_COMMENT_ERROR_CODES;
    for (const part of Array.isArray(message) ? message : [message]) {
        if (typeof part === 'string' && codes.includes(part)) {
            return part as WikiCommentErrorCode;
        }
    }
    return null;
}
