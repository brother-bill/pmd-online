import type { IceRoute } from './connection-diagnostics';

/** Whether the player was signed in when TURN was last asked for (`MpEventLogService.turnCredentials`). */
export type TurnAccount = 'signed-in' | 'signed-out';

/**
 * The four facts every party connectivity report carries under the same
 * tag names, whichever issue it lands in (a failed join, a dropped link, a
 * degraded one, a player's own report), so one Sentry query groups them all
 * the same way (the 2026-12-07 party failure report):
 *
 *  - `turn_offered`: did the room hold TURN credentials (`yes`, `no`,
 *    `unknown` before any join said).
 *  - `turn_used`: was the link on a relayed pair (`yes`, `no`; `none` when
 *    no link was made, a failed join; `unknown` when its route was never
 *    read).
 *  - `party_role`: `host` for the device that created the party, `guest`
 *    for one that joined it (`unknown` with no attempt). The FLOOR host is
 *    another thing, and has its own tags (`floor.host`, `was_host`).
 *  - `account`: `signed-in` or `signed-out`, as the last TURN fetch was
 *    made (`unknown` when none ran). Since 2026-12-06 a signed-out player
 *    gets TURN too, on a short guest set, so this is not `turn_offered`.
 *
 * Enums only: never a URL, an address, a peer id or a share code.
 */
export interface TurnReportFacts {
    /** Whether the room held TURN credentials; null when unknown. */
    offered: boolean | null;
    /** The link's route; `none` when no link was made, null when unknown. */
    route: IceRoute | 'none' | null;
    /** How the attempt began; null with no attempt. */
    intent: 'create' | 'join' | null;
    /** Whether the last TURN fetch was a signed-in one; null when none ran. */
    account: TurnAccount | null;
}

export type TurnReportTags = Record<'turn_offered' | 'turn_used' | 'party_role' | 'account', string>;

export function turnReportTags(facts: TurnReportFacts): TurnReportTags {
    return {
        turn_offered: facts.offered === null ? 'unknown' : facts.offered ? 'yes' : 'no',
        turn_used: turnUsed(facts.route),
        party_role: facts.intent === 'create' ? 'host' : facts.intent === 'join' ? 'guest' : 'unknown',
        account: facts.account ?? 'unknown',
    };
}

function turnUsed(route: TurnReportFacts['route']): string {
    if (route === 'none') return 'none';
    if (route === null || route === 'unknown') return 'unknown';
    return route === 'relayed' ? 'yes' : 'no';
}
