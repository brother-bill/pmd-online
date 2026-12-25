import { hashString, parseDayKey, type GuildCard, type PlayerCard } from '@singularity/pmd-contracts';
import { DEFAULT_TEAM_NAME } from '../../../../shared/lib/team/team-name';

/**
 * Who stands in the player's Guild's corner of the Lampkeepers' hall
 * (doc 102 §4 idea 1): up to four guildmates' lead Pokémon under the Guild's
 * banner, a new four each game day. Pure: what it is given is what
 * `GET /pmd/guilds/mine` answered and what this player hides, so a spec
 * reads the rules straight off it.
 */

/** How many stand-ins the corner has room for. */
export const GUILD_CORNER_SIZE = 4;

/** One guildmate standing in the corner today. */
export interface CornerGuildmate {
    /** Which of the corner's spots they stand on, 0 to `GUILD_CORNER_SIZE - 1`. */
    readonly spot: number;
    readonly player: PlayerCard & { readonly leaderSpecies: string };
}

export interface CornerAsk {
    readonly guild: Pick<GuildCard, 'id' | 'members'>;
    /** The game day, `YYYY-MM-DD`. */
    readonly day: string;
    /** The player's own account: never one of their own four. */
    readonly selfId: number;
    /** A guildmate this player never sees here (blocked or muted). */
    readonly hidden: (player: PlayerCard) => boolean;
}

/**
 * Today's guildmates, each on a spot. The Guild keeps one fixed order and the
 * four in it move on by four a day, round and round, so everyone gets the
 * same share of days and a Guild of any size works. With four or fewer the
 * same guildmates stand there every day, on other spots.
 *
 * Nobody is left out for how they play: only a card with no lead Pokémon
 * (nothing to draw), the player, and whoever the player hides.
 */
export function cornerGuildmates(ask: CornerAsk): CornerGuildmate[] {
    const day = parseDayKey(ask.day);
    if (!day) return [];
    const turn = Math.round(day.getTime() / 86_400_000);
    const order = ask.guild.members
        .map(member => member.player)
        .filter(hasLead)
        .filter(player => player.userId !== ask.selfId && !ask.hidden(player))
        .map(player => ({ player, rank: hashString(`${ask.guild.id}|${player.userId}`) }))
        .sort((a, b) => a.rank - b.rank || a.player.userId - b.player.userId);
    const count = Math.min(GUILD_CORNER_SIZE, order.length);
    return Array.from({ length: count }, (_, i) => ({
        spot: (turn + i) % GUILD_CORNER_SIZE,
        player: order[(turn * GUILD_CORNER_SIZE + i) % order.length].player,
    }));
}

function hasLead(player: PlayerCard): player is PlayerCard & { leaderSpecies: string } {
    return !!player.leaderSpecies;
}

/**
 * Is this guildmate really standing in the hall, in the player's party? Then
 * they take the place of their stand-in. A party-mate is known by their team
 * name and their Pokémon, not by an account, so both are read: the name
 * alone is enough unless it is the one every new team starts with.
 */
export function isCornerGuildmateHere(
    player: Pick<PlayerCard, 'teamName' | 'leaderSpecies'>,
    partyHere: readonly { readonly name: string; readonly species: string }[],
): boolean {
    if (!player.teamName) return false;
    return partyHere.some(peer =>
        peer.name === player.teamName && (player.teamName !== DEFAULT_TEAM_NAME || peer.species === player.leaderSpecies));
}
