import type { MyGuildMember, WorldGuildPlace } from '@singularity/pmd-contracts';
import { lastOnlineByMember, type LastOnline } from './guild-last-online';

/**
 * The one line the Guild's card says about a member (doc 102 §4, idea 3;
 * owner, 2026-12-24): who is around where that is known, else when they were
 * last online.
 *
 * - `here`: the relay has them around right now, and the word for where.
 * - `week`: they have the Guild channel on and played since Monday.
 *
 * Both are only ever known of members who have the channel on, to a player
 * who has it on too. Neither has an opposite: a member with neither may have
 * it off, so nothing says who has not played.
 */
export type GuildmateStatus =
    | { readonly kind: 'here'; readonly place: WorldGuildPlace }
    | { readonly kind: 'week' }
    | LastOnline;

/** Each member's, by account id, at `now` (ms); a member nothing is known about is left out. */
export function statusByMember(
    members: readonly MyGuildMember[],
    around: ReadonlyMap<number, WorldGuildPlace>,
    now: number,
): ReadonlyMap<number, GuildmateStatus> {
    const status = new Map<number, GuildmateStatus>(lastOnlineByMember(members, now));
    for (const { player, playedThisWeek } of members) {
        const place = around.get(player.userId);
        if (place) status.set(player.userId, { kind: 'here', place });
        else if (playedThisWeek) status.set(player.userId, { kind: 'week' });
    }
    return status;
}
