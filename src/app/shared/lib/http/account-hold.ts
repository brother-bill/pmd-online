import { ONLINE_STANDING_ERRORS, type MarketErrorCode } from '@singularity/pmd-contracts';

/**
 * Why api-time will not let this account earn, trade or send (doc 100 §4.4):
 * `banned` is an online ban in force, `frozen` an account under review.
 */
export type AccountHold = 'banned' | 'frozen';

const FROZEN_CODE: MarketErrorCode = 'frozen';

/**
 * The hold a refusal's body names, or null when it is about something else.
 * Guild writes, both travel sends and the raid claim answer it as a 403
 * `{ code, message }`, where `message` is a sentence for a log, so only
 * `code` is read. The Post's own `409 frozen` is the market's to read.
 */
export function accountHoldIn(body: unknown): AccountHold | null {
    switch ((body as { code?: unknown } | null | undefined)?.code) {
        case ONLINE_STANDING_ERRORS.banned:
            return 'banned';
        case FROZEN_CODE:
            return 'frozen';
        default:
            return null;
    }
}
