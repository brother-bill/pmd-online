import { isRecord } from '../../../../shared/lib/util/is-record';

/**
 * A1-4's walk from Ampharos's desk to the guild hall (R84), as one map hands
 * it to the next.
 *
 * The owner: "Ampharos scene induction badge should make Ampharos give the
 * player a quick tour of the town (panning the camera on certain stalls and
 * giving a brief description or things that will be unlocked, like the
 * spinda's cafe, marowak dojo, etc). And then can end in the guild building
 * where it takes us to the map where we get badge scene."
 *
 * So the induction is four legs on three maps: the square's stalls (from
 * the desk), the Guild Grounds' places, the square again for the guild's
 * stairs (doc 87 §4: the guild is under the square, east of Ampharos's
 * shop), and the hall, where the induction itself plays and the beat is
 * recorded. Each leg after the first is handed
 * the beat in its transition data, the Long Walk's shape
 * (`region/region-story-handoff.ts`). Only the hall records anything: a tour
 * left halfway records nothing, and the desk offers it again.
 *
 * Its own small file so the square (in the main bundle) can build the data
 * without pulling the hall's staging in with it.
 */

/** The beat the tour ends in. */
export const GUILD_TOUR_BEAT = 'act1.guild-induction';

/**
 * Which leg the hand-off is for: the Guild Grounds' places, the square's
 * stairs on the way back (`stairs`), or the hall's induction.
 */
export type GuildTourLeg = 'grounds' | 'stairs' | 'hall';

export interface GuildTourHandOff {
    beat: typeof GUILD_TOUR_BEAT;
    leg: GuildTourLeg;
}

/** The transition data for a leg: an arrival by `from`'s spawn, carrying the tour. */
export function guildTourHandOffData(leg: GuildTourLeg, from: string): { from: string; guildTour: GuildTourHandOff } {
    return { from, guildTour: { beat: GUILD_TOUR_BEAT, leg } };
}

/**
 * The tour an arrival carries for `leg`, or null: an ordinary visit (a road,
 * a door), another leg's data, or data that is not the hand-off's shape.
 */
export function readGuildTourHandOff(data: unknown, leg: GuildTourLeg): GuildTourHandOff | null {
    if (!isRecord(data) || !isRecord(data['guildTour'])) return null;
    const { beat, leg: carried } = data['guildTour'];
    if (beat !== GUILD_TOUR_BEAT || carried !== leg) return null;
    return { beat, leg };
}
