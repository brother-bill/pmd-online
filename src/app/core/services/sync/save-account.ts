import { SAVE_ERRORS, SaveResponseSchema } from '@singularity/pmd-contracts';

/**
 * Whose save an api-time answer is about, the client's half of ticket #4061
 * (contract: `SaveAccountIdSchema` in pmd-contracts' save-schema).
 *
 * Save sync rides on cookies every tab of the browser shares. Another tab
 * signing in moves them to its account, and this tab hears of it one
 * `storage` event later, about a round trip. In between, a PUT built for the
 * account this tab believes it is on goes out under the other account's
 * cookies, and a GET answers the other account's save. So every PUT names
 * the account it is for (`expectedAccountId`; api-time refuses it 409
 * `save.accountMismatch` when the session is another's), and every answer
 * names the account it is about (`accountId`), which the client checks
 * against the one it asked as.
 */

/**
 * The account a save answer says it is about, or null when it does not say
 * (an api-time from before the field, or a body that is not a save answer).
 * Null is trusted as before: there is nothing to compare.
 */
export function answeredAccount(body: unknown): number | null {
    const parsed = SaveResponseSchema.pick({ accountId: true }).safeParse(body ?? {});
    return parsed.success ? (parsed.data.accountId ?? null) : null;
}

/**
 * Is this answer about an account other than `askedAs`, the one the request
 * was sent for? False when either is unknown.
 */
export function isOtherAccount(body: unknown, askedAs: number | null): boolean {
    const answered = answeredAccount(body);
    return answered !== null && askedAs !== null && answered !== askedAs;
}

/**
 * Is this 409 the account refusal (`save.accountMismatch`), rather than the
 * revision or `savedAt` one? Read from `code` or `message`, as every keyed
 * api-time refusal is.
 */
export function isAccountMismatch(body: unknown): boolean {
    if (typeof body !== 'object' || body === null) return false;
    const fields = body as Record<string, unknown>;
    return fields['code'] === SAVE_ERRORS.accountMismatch || fields['message'] === SAVE_ERRORS.accountMismatch;
}
