import { GIFT_ERRORS, GIFT_ERROR_CODES, type GiftErrorCode } from '@singularity/pmd-contracts';
import { slotScopedKey } from '../save-slots/save-slot-pointer';

/**
 * Player gifts' client rules (#2662), as pure functions: how a refusal is
 * read and said, and the one local record the accept flow keeps. Angular-free
 * like `grant-space.ts`, so the rules are tested without a service around them.
 */

/**
 * Why an accept, a decline or a reply did not happen. The ones this client
 * decides — `signed-out`, `roster-full`, `save-unsettled`, `reply-invalid` —
 * never reach the network.
 */
export type GiftRefusal =
    | 'signed-out'
    | 'offline'
    | 'unavailable'
    | 'save-unsettled'
    | 'roster-full'
    | 'withdrawn'
    | 'unknown'
    | 'already-accepted'
    /** A reply to a gift that did not ask for one. */
    | 'reply-not-requested'
    /** A second reply: the player writes back once. */
    | 'already-replied'
    /** Past the per-player reply throttle; worth trying again later. */
    | 'reply-rate-limited'
    /** Empty, too long or not plain text (`GiftReplyBodySchema`). */
    | 'reply-invalid'
    | 'failed';

/**
 * The keyed code out of an error body. api-time answers `{ statusCode,
 * message: '<code>' }` for a bare `HttpException('<code>')` and `{ statusCode,
 * code, message }` when it throws an object, so both are read, as the
 * acquisition protocol's `parseAcquisitionCode` does.
 */
export function parseGiftCode(body: unknown): GiftErrorCode | null {
    if (typeof body !== 'object' || body === null) return null;
    const fields = body as Record<string, unknown>;
    for (const value of [fields['code'], fields['message']]) {
        const known = GIFT_ERROR_CODES.find(code => code === value);
        if (known) return known;
    }
    return null;
}

/** A refused 4xx → the refusal the player is told. An unknown code is `failed`. */
export function giftRefusalFromBody(body: unknown): GiftRefusal {
    switch (parseGiftCode(body)) {
        case GIFT_ERRORS.unknown:
            return 'unknown';
        case GIFT_ERRORS.withdrawn:
            return 'withdrawn';
        case GIFT_ERRORS.rosterFull:
            return 'roster-full';
        case GIFT_ERRORS.alreadyAccepted:
            return 'already-accepted';
        case GIFT_ERRORS.replyNotRequested:
            return 'reply-not-requested';
        case GIFT_ERRORS.alreadyReplied:
            return 'already-replied';
        case GIFT_ERRORS.replyRateLimited:
            return 'reply-rate-limited';
        default:
            return 'failed';
    }
}

/**
 * Does this refusal take the gift out of the mailbox? A withdrawn gift is
 * gone, an unknown one was never ours, and an already-accepted one arrives
 * through the save, not through here.
 */
export function refusalEndsGift(reason: GiftRefusal): boolean {
    return reason === 'withdrawn' || reason === 'unknown' || reason === 'already-accepted';
}

/**
 * The line for a refusal. Written out rather than built from the value:
 * `validate:story-keys` reads the SOURCE for keys, and a key assembled by
 * concatenation is one it cannot check.
 */
export function giftRefusalKey(reason: GiftRefusal): string {
    switch (reason) {
        case 'signed-out':
            return 'story.gift.refusal.signedOut';
        case 'offline':
            return 'story.gift.refusal.offline';
        case 'unavailable':
            return 'story.gift.refusal.unavailable';
        case 'save-unsettled':
            return 'story.gift.refusal.saveUnsettled';
        case 'roster-full':
            return 'story.gift.refusal.rosterFull';
        case 'withdrawn':
            return 'story.gift.refusal.withdrawn';
        case 'unknown':
            return 'story.gift.refusal.unknown';
        case 'already-accepted':
            return 'story.gift.refusal.alreadyAccepted';
        case 'reply-not-requested':
            return 'story.gift.refusal.replyNotRequested';
        case 'already-replied':
            return 'story.gift.refusal.alreadyReplied';
        case 'reply-rate-limited':
            return 'story.gift.refusal.replyRateLimited';
        case 'reply-invalid':
            return 'story.gift.refusal.replyInvalid';
        default:
            return 'story.gift.refusal.failed';
    }
}

// ── the accept ledger ───────────────────────────────────────────────────────

/**
 * Accepts sent whose Pokémon has not reached the roster yet.
 *
 * The accept is the server's, the roster entry is this save's, and nothing
 * joins the two writes. A tab that dies between them leaves a gift the server
 * calls accepted — so the mailbox no longer lists it — and a roster without
 * it. Recording the accept BEFORE it is sent closes that window: the next
 * load replays it, and the server's accept is idempotent (a replay answers
 * with the same register row, `alreadyAccepted: true`), so the replay places
 * the Pokémon instead of minting a second one.
 *
 * localStorage, not RxDB, for the same reason as `last-synced.ts`: it is
 * outside the save, so a restore that swaps the save cannot take it, and an
 * entry costs nothing to lose — at worst a replay is not made.
 */
export const GIFT_ACCEPT_LEDGER_KEY = 'pmd.gifts.accepting';
// Per save slot (`slotScopedKey`): a replay places the gift in the roster of
// the save that accepted it, never in the other slot's. Slot 1 keeps this key.

export interface AcceptLedgerEntry {
    readonly giftId: string;
    /** The account it was sent under, when known; null is "any". */
    readonly userId: number | null;
}

export function readAcceptLedger(): AcceptLedgerEntry[] {
    try {
        const raw: unknown = JSON.parse(localStorage.getItem(slotScopedKey(GIFT_ACCEPT_LEDGER_KEY)) ?? '[]');
        if (!Array.isArray(raw)) return [];
        return raw.flatMap((row: unknown): AcceptLedgerEntry[] => {
            const fields = (row ?? {}) as Record<string, unknown>;
            if (typeof fields['giftId'] !== 'string' || !fields['giftId']) return [];
            const userId = typeof fields['userId'] === 'number' ? fields['userId'] : null;
            return [{ giftId: fields['giftId'], userId }];
        });
    } catch {
        return [];
    }
}

function writeAcceptLedger(entries: readonly AcceptLedgerEntry[]): void {
    try {
        if (entries.length === 0) localStorage.removeItem(slotScopedKey(GIFT_ACCEPT_LEDGER_KEY));
        else localStorage.setItem(slotScopedKey(GIFT_ACCEPT_LEDGER_KEY), JSON.stringify(entries));
    } catch {
        /* storage full or disabled: the accept still happens, just unguarded */
    }
}

export function recordAccept(giftId: string, userId: number | null): void {
    const entries = readAcceptLedger().filter(entry => entry.giftId !== giftId);
    writeAcceptLedger([...entries, { giftId, userId }]);
}

export function clearAccept(giftId: string): void {
    const entries = readAcceptLedger();
    const kept = entries.filter(entry => entry.giftId !== giftId);
    if (kept.length !== entries.length) writeAcceptLedger(kept);
}

/** The entries `userId` may replay: its own, and any written before it was known. */
export function acceptsFor(userId: number | null): string[] {
    return readAcceptLedger()
        .filter(entry => entry.userId === null || userId === null || entry.userId === userId)
        .map(entry => entry.giftId);
}
