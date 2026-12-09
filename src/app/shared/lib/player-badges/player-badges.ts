import { isPlayerBadge, type PlayerBadge } from '@singularity/pmd-contracts';
import type { LibIconName } from '@singularity/ngx-ui';

/**
 * How one player-card badge reads (#6137): the words that carry its meaning
 * and the icon beside them, which is only decoration. A badge is never told
 * apart by its color.
 */
export interface PlayerBadgeView {
    id: PlayerBadge;
    icon: LibIconName;
    /** "SOS Rescuer": the badge's name, shown in words. */
    nameKey: string;
    /** One sentence on what the badge means, behind its info button. */
    aboutKey: string;
}

/** Every badge this client shows (`PLAYER_BADGES`), keyed by id. */
export const PLAYER_BADGE_VIEWS: Readonly<Record<PlayerBadge, PlayerBadgeView>> = {
    'sos-rescuer': {
        id: 'sos-rescuer',
        icon: 'medical_services',
        nameKey: 'story.player-card.badges.sos-rescuer.name',
        aboutKey: 'story.player-card.badges.sos-rescuer.about',
    },
    helper: {
        id: 'helper',
        icon: 'handyman',
        nameKey: 'story.player-card.badges.helper.name',
        aboutKey: 'story.player-card.badges.helper.about',
    },
    playtester: {
        id: 'playtester',
        icon: 'videogame_asset',
        nameKey: 'story.player-card.badges.playtester.name',
        aboutKey: 'story.player-card.badges.playtester.about',
    },
};

/**
 * The badges a card shows, in the order to show them.
 *
 * `badges` is a server card's list (`PlayerCard.badges`), in the server's
 * order. Only the ids in `PLAYER_BADGES` are shown: an id this client does
 * not know (a badge added after this build) is skipped, never an error, and
 * an absent list (an api-time from before badges) is no badges. A repeated
 * id shows once.
 *
 * `helper` is the Helper standing a card learns some other way: the
 * player's own `MyPlayerCard.helper`, or presence `helper`. It is the same
 * badge as the `helper` id, so Helper shows once whichever says it, and a
 * Helper only the flag knows of goes last.
 */
export function playerBadgesOf(badges: readonly unknown[] | null | undefined, helper = false): PlayerBadgeView[] {
    const ids: PlayerBadge[] = [];
    for (const id of Array.isArray(badges) ? badges : []) {
        if (typeof id === 'string' && isPlayerBadge(id) && !ids.includes(id)) ids.push(id);
    }
    if (helper && !ids.includes('helper')) ids.push('helper');
    return ids.map(id => PLAYER_BADGE_VIEWS[id]);
}
