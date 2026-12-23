import { isRecord } from '../util/is-record';

/**
 * Which of `pmdMintEgg`'s two 409s this is (doc 91 §2.1, doc 93 §5.3): the
 * account already holds `REGISTER_CONFIG.rosterCap` active rows, or the Egg
 * is not due yet. Both change nothing and the Egg waits, but only the first
 * has a remedy the player can act on (Set free), so the hatch says so.
 *
 * api-time sends neither with a stable `code` (a plain `ConflictException`,
 * `pmd.service.ts` `mintEgg`), so this reads the message it does send:
 * "the roster is full (1000); the Egg waits until there is room", against
 * "the Egg from mission … hatches at …". Anything that does not name a full
 * roster stays `not-yet`, which is what every 409 read as before.
 */
export function isEggRosterFullRefusal(body: unknown): boolean {
    if (!isRecord(body)) return false;
    const messages = Array.isArray(body['message']) ? body['message'] : [body['message']];
    return messages.some(message => typeof message === 'string' && /\broster is full\b/i.test(message));
}
