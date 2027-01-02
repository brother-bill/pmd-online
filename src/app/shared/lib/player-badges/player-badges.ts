import type { LibIconName } from '@singularity/ngx-ui';
import { PLAYER_BADGES, isPlayerBadge, type PlayerBadge } from '@singularity/pmd-contracts';

/**
 * The badges a client knows how to show on a player card (#6137, doc 100 §6)
 * are the contract's list, so a badge the pin adds needs its view here
 * (`PLAYER_BADGE_VIEWS` is keyed by every id, and `tsc` says which is missing).
 */
export { PLAYER_BADGES, isPlayerBadge, type PlayerBadge };

/** A player card with its badges: the card, plus its optional badge ids. */
export type CardWithBadges<C extends object> = C & { badges?: readonly string[] };

/**
 * A card's badge ids, or undefined when it carries none (an api-time, or a
 * pinned contract, from before badges). Reads any card shape, so a caller
 * passes the contract's typed card whether or not its type names `badges`.
 */
export function cardBadges(card: object | null | undefined): readonly unknown[] | undefined {
    if (!card || !('badges' in card)) return undefined;
    const badges = card.badges;
    return Array.isArray(badges) ? (badges as readonly unknown[]) : undefined;
}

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
    // Reads "Staff" on screen, as the Discord role does (owner, 2026-12-23).
    // The id stays `helper`: api-time and older clients send it.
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
    'rescue-regular': {
        id: 'rescue-regular',
        icon: 'verified',
        nameKey: 'story.player-card.badges.rescue-regular.name',
        aboutKey: 'story.player-card.badges.rescue-regular.about',
    },
    'board-regular': {
        id: 'board-regular',
        icon: 'assignment',
        nameKey: 'story.player-card.badges.board-regular.name',
        aboutKey: 'story.player-card.badges.board-regular.about',
    },
    'raid-veteran': {
        id: 'raid-veteran',
        icon: 'shield',
        nameKey: 'story.player-card.badges.raid-veteran.name',
        aboutKey: 'story.player-card.badges.raid-veteran.about',
    },
    // The Weekly Trial's (doc 87 §10.2). api-time sends the deepest of the
    // first three only, so a card never shows two of them.
    'trial-explorer': {
        id: 'trial-explorer',
        icon: 'flag',
        nameKey: 'story.player-card.badges.trial-explorer.name',
        aboutKey: 'story.player-card.badges.trial-explorer.about',
    },
    'trial-expert': {
        id: 'trial-expert',
        icon: 'star',
        nameKey: 'story.player-card.badges.trial-expert.name',
        aboutKey: 'story.player-card.badges.trial-expert.about',
    },
    'trial-master': {
        id: 'trial-master',
        icon: 'auto_awesome',
        nameKey: 'story.player-card.badges.trial-master.name',
        aboutKey: 'story.player-card.badges.trial-master.about',
    },
    'trial-veteran': {
        id: 'trial-veteran',
        icon: 'event_repeat',
        nameKey: 'story.player-card.badges.trial-veteran.name',
        aboutKey: 'story.player-card.badges.trial-veteran.about',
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
