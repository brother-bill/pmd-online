import { Injectable, inject } from '@angular/core';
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
import { environment } from '../../../../environments/environment';
import { WIKI_COMMENTS } from '../../../shared/config/balance.config';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import {
    BuildVersionService,
    DEV_BUILD_VERSION,
} from '../../../core/services/build-version/build-version.service';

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
 *    the server, so a signed-out visitor reads the whole thread list. A token
 *    is still ATTACHED to a read when there is one, because `isMine` — which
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
        return this.readPage('/pmd/wiki/comments', cursor, patch ? { patch } : {});
    }

    /**
     * One thread, flat and oldest first — every descendant of `rootId`, not
     * only its direct answers, which is what makes it read as a conversation.
     */
    listReplies(rootId: string, cursor: string | null = null): Promise<WikiCommentPage | null> {
        return this.readPage(`/pmd/wiki/comments/${encodeURIComponent(rootId)}/replies`, cursor);
    }

    // ─── writes ───

    /** Leave a comment, or (with `parentId`) answer one — including your own. */
    async postComment(body: string, parentId?: string): Promise<WikiCommentWrite> {
        const refusal = checkBody(body);
        if (refusal) return { ok: false, reason: refusal };
        const gameVersion = this.gameVersion();
        return this.write('POST', '/pmd/wiki/comments', {
            body: body.trim(),
            ...(parentId ? { parentId } : {}),
            ...(gameVersion ? { gameVersion } : {}),
        });
    }

    /** Rewrite your own comment; the answer carries the new `editedAt`. */
    async editComment(id: string, body: string): Promise<WikiCommentWrite> {
        const refusal = checkBody(body);
        if (refusal) return { ok: false, reason: refusal };
        return this.write('PATCH', `/pmd/wiki/comments/${encodeURIComponent(id)}`, {
            body: body.trim(),
        });
    }

    /**
     * Delete your own comment. The answer is the TOMBSTONE, not a 204: the row
     * is still on the page (its replies still hang off it), and the shape the
     * client should now draw is the one the server just sent back.
     */
    deleteComment(id: string): Promise<WikiCommentWrite> {
        return this.write('DELETE', `/pmd/wiki/comments/${encodeURIComponent(id)}`);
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

    private apiUrl(path: string): string {
        return `${environment.apiBaseUrl.replace(/\/+$/, '')}${path}`;
    }

    /**
     * The bearer token, or null — and null is NOT a signed-out player (see
     * `PmdAuthService.getValidAccessToken`). A read sends what it has; a write
     * without one is refused here rather than at the server, because the
     * player needs to be told to sign in again.
     */
    private async token(): Promise<string | null> {
        try {
            return await this.auth.getValidAccessToken();
        } catch {
            return null;
        }
    }

    private async readPage(
        path: string,
        cursor: string | null,
        query: Record<string, string> = {},
    ): Promise<WikiCommentPage | null> {
        const params = new URLSearchParams({
            limit: String(WIKI_COMMENT_LIMITS.pageDefault),
            ...query,
        });
        if (cursor) params.set('cursor', cursor);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), WIKI_COMMENTS.requestTimeoutMs);
        try {
            const token = await this.token();
            const res = await fetch(this.apiUrl(`${path}?${params}`), {
                method: 'GET',
                headers: token ? { Authorization: `Bearer ${token}` } : {},
                signal: controller.signal,
            });
            if (!res.ok) return null;
            const parsed = WikiCommentPageSchema.safeParse(await res.json());
            return parsed.success ? parsed.data : null;
        } catch {
            return null;
        } finally {
            clearTimeout(timer);
        }
    }

    private async write(
        method: 'POST' | 'PATCH' | 'DELETE',
        path: string,
        body?: unknown,
    ): Promise<WikiCommentWrite> {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), WIKI_COMMENTS.requestTimeoutMs);
        try {
            const token = await this.token();
            if (!token) return { ok: false, reason: 'signed_out' };
            const res = await fetch(this.apiUrl(path), {
                method,
                headers: {
                    Authorization: `Bearer ${token}`,
                    ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
                },
                body: body === undefined ? undefined : JSON.stringify(body),
                signal: controller.signal,
            });
            if (!res.ok) return { ok: false, reason: await refusalFor(res) };
            const parsed = WikiCommentSchema.safeParse(await res.json());
            // A 2xx whose body this build cannot read is still a comment the
            // server stored, so it is not `offline` — but it cannot be drawn,
            // and inventing a row from the request would put a comment on
            // screen that may differ from the one that was saved.
            return parsed.success
                ? { ok: true, comment: parsed.data }
                : { ok: false, reason: 'failed' };
        } catch {
            return { ok: false, reason: 'offline' };
        } finally {
            clearTimeout(timer);
        }
    }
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
async function refusalFor(res: Response): Promise<WikiCommentRefusal> {
    if (res.status === 429) return 'throttled';
    if (res.status === 401) return 'signed_out';
    let message: unknown;
    try {
        message = ((await res.json()) as { message?: unknown } | null)?.message;
    } catch {
        return 'failed';
    }
    const codes: readonly string[] = WIKI_COMMENT_ERROR_CODES;
    for (const part of Array.isArray(message) ? message : [message]) {
        if (typeof part === 'string' && codes.includes(part)) {
            return part as WikiCommentErrorCode;
        }
    }
    return 'failed';
}
