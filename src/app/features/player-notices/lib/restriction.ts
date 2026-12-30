import { OnlineStandingSchema, type PlayerNotice } from '@singularity/pmd-contracts';
import { z } from 'zod';

/**
 * The restriction in force on an account, as `GET /pmd/online/standing`
 * answers it. Absent, never null, when there is none.
 *
 * - `since`: when it began; null when that was not recorded.
 * - `noticeId`: the notice in `notices` that explains it; null when it was
 *   set without one.
 *
 * pmd-contracts names it as `OnlineRestrictionSchema`, newer than the
 * release this repository pins, whose `OnlineStandingSchema` would drop the
 * key. Once the pin has it, this and `PlayerStandingSchema` can go.
 */
const RestrictionSchema = z.object({
    since: z.iso.datetime().nullable(),
    noticeId: z.guid().nullable(),
});

export const PlayerStandingSchema = OnlineStandingSchema.extend({
    restriction: RestrictionSchema.optional(),
});
export type PlayerStanding = z.infer<typeof PlayerStandingSchema>;

/**
 * What api-time writes after the reason in every restriction's notice
 * (`RESTRICTION_NOTICE` there), in English. The game says the same in the
 * player's language (`player_notices.restriction`), so it is cut from the
 * summary. A summary that ends in anything else is shown whole.
 */
const SERVER_CLOSED_TEXT =
    'Until you accept a correction, these are closed to you: rankings, Spar, the market, prizes, guild changes, ' +
    'and gifts, sends and trades to others. You can still play, save, chat, rescue and join friends. ' +
    'Nothing was deleted. To accept a correction, or to appeal, write to us on Discord.';

/** The reason alone: a restriction notice's summary without what api-time adds to it. */
export function restrictionReason(summary: string): string {
    return summary.endsWith(SERVER_CLOSED_TEXT)
        ? summary.slice(0, -SERVER_CLOSED_TEXT.length).trimEnd()
        : summary;
}

/** The notice that explains the restriction in force, or null: none is, or it was set without one. */
export function restrictionNotice(standing: PlayerStanding): PlayerNotice | null {
    const id = standing.restriction?.noticeId;
    return id ? (standing.notices.find(notice => notice.id === id) ?? null) : null;
}
