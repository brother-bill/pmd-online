import type { RescueThanksGift } from '@singularity/pmd-contracts';

// The send outcome lives apart from RescueThanksService so the reward dialog
// can name it without importing the service that opens that dialog.

/** The refusals the thank-you endpoint can answer with. `frozen`: the account is restricted. */
export type RescueThanksRefusal = 'already-thanked' | 'bad-gift' | 'not-rescued' | 'not-your-job' | 'frozen';

/**
 * - `sent`        — the server holds the gift and it has left the bag/purse.
 * - `refused`     — the server said no; nothing was taken.
 * - `unavailable` — no answer (offline, signed out, a 5xx). Nothing was
 *                   taken; the intent is kept and the next town visit asks
 *                   the server whether it landed (`recoverSends`).
 * - `not-owned`   — the gift is no longer in the bag or purse to give.
 */
export type RescueThanksSendOutcome =
    | { kind: 'sent'; gift: RescueThanksGift }
    | { kind: 'refused'; code: RescueThanksRefusal }
    | { kind: 'unavailable' }
    | { kind: 'not-owned' };
