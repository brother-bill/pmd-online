/**
 * What the player's own team can learn (doc 101 §8, ticket 12), for the move
 * list's "My team". `speciesMoves` says what a species learns in this game;
 * this asks it about one Pokémon, with the answers a TM and Electivire's
 * counter give that Pokémon:
 *
 * - a move it already knows is refused by both, so it is `knows` and never
 *   something it can learn, on its species' list or not;
 * - a level it has passed teaches nothing more. Electivire gives that move
 *   back (`relearnableMoves`' rule), while his relearn page is on;
 * - it has hatched, so an egg move comes from Electivire's egg page alone.
 *   The page wants a rank; below it the move stays, marked, as his counter
 *   shows the locked page rather than hiding it.
 *
 * The team is read by its species' own learnset, not from the finder's list,
 * which leaves out some forms (Kyurem-Black). Pure: no Angular, no save.
 */
import { BALANCE } from '../../../shared/config/balance.config';
import { moveByName, speciesMoves, type MoveFacts } from './move-facts';
import type { LearnWay } from './move-filter';

/** One Pokémon on the team: what its roster entry says of it. */
export interface TeamMember {
    readonly id: string;
    readonly species: string;
    /** What the player calls it (`pokemonName`). */
    readonly name: string;
    readonly level: number;
    readonly moves: readonly string[];
}

/** How one team member stands with one move: it knows it (and no way is given), or at least one of the ways holds. */
export interface TeamLearner {
    readonly member: TeamMember;
    readonly knows: boolean;
    /** The levels still ahead that teach it, ascending. */
    readonly levels: readonly number[];
    /** Electivire gives it back: a level-up move at or below its level. */
    readonly relearn: boolean;
    /** A TM this game sells teaches it. */
    readonly tm: boolean;
    /** Electivire's egg page teaches it. */
    readonly egg: boolean;
}

/** The team, and by `MoveFacts.id` who on it can learn or knows each move, in the team's order. */
export interface TeamMoves {
    readonly members: readonly TeamMember[];
    /** The team's rank does not open Electivire's egg page yet. */
    readonly eggPageLocked: boolean;
    readonly learners: ReadonlyMap<string, readonly TeamLearner[]>;
}

export async function teamMoves(members: readonly TeamMember[], rankTier: number): Promise<TeamMoves> {
    const lists = await Promise.all(members.map(member => speciesMoves(member.species)));
    const learners = new Map<string, TeamLearner[]>();
    const add = (move: MoveFacts, learner: TeamLearner): void => {
        const list = learners.get(move.id);
        if (list) list.push(learner);
        else learners.set(move.id, [learner]);
    };
    members.forEach((member, i) => {
        for (const name of member.moves) {
            const move = moveByName(name);
            if (move) add(move, { member, knows: true, levels: [], relearn: false, tm: false, egg: false });
        }
        for (const { move, levels, tm, egg } of lists[i]) {
            if (member.moves.includes(move.name)) continue;
            const learner: TeamLearner = {
                member,
                knows: false,
                levels: levels.filter(level => level > member.level),
                relearn: BALANCE.moveRelearnerEnabled && levels.some(level => level <= member.level),
                tm,
                egg: egg && BALANCE.eggMovesEnabled,
            };
            if (canLearn(learner)) add(move, learner);
        }
    });
    return { members, eggPageLocked: rankTier < BALANCE.eggMoveRankTier, learners };
}

/** True when the Pokémon can still be given the move, `how` or in any way. */
export function canLearn(learner: TeamLearner, how: LearnWay | '' = ''): boolean {
    if (learner.knows) return false;
    const byLevel = learner.levels.length > 0 || learner.relearn;
    if (how === 'level') return byLevel;
    return how ? learner[how] : byLevel || learner.tm || learner.egg;
}

/** The "Learned by" value for the whole team. No species is spelled with a colon. */
export const MY_TEAM = 'team:';

/** The "Learned by" value for one team member. */
export function teamMemberValue(member: TeamMember): string {
    return `${MY_TEAM}${member.id}`;
}

/** True when the "Learned by" value asks about the team and not a species. */
export function asksTeam(learnedBy: string): boolean {
    return learnedBy.startsWith(MY_TEAM);
}

/** The moves the team, or the one member `learnedBy` names, can still learn, in the order given. */
export function filterTeamMoves(
    moves: readonly MoveFacts[],
    team: TeamMoves,
    learnedBy: string,
    how: LearnWay | '',
): readonly MoveFacts[] {
    return moves.filter(move => (team.learners.get(move.id) ?? []).some(learner =>
        (learnedBy === MY_TEAM || learnedBy === teamMemberValue(learner.member)) && canLearn(learner, how)));
}
