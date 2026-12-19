/**
 * Who on the roster can learn a TM's move (Discord, 2026-12-11; owner
 * decision 2026-12-19, epic #85): "I'd like to be able to see if any pokemon
 * I have can learn it from shop."
 *
 * The purple Kecleon's counter asks it of every disc on the shelf, and
 * Electivire's TM page asks it of the move under the cursor. Both read the
 * same answer from here, so the shop and the tutor cannot name different
 * Pokémon.
 *
 * ## The rule
 *
 * A Pokémon "can learn it" when the disc would teach it today:
 *
 * - its species is compatible (`moveCompatibility`, which IS `canLearnMove`,
 *   the predicate the bag's picker greys a row with and the disc refuses
 *   by), and
 * - it does not know the move already (`teachMoveFromTm`'s first refusal).
 *
 * "Your Pokémon" is the whole roster, not the two on the team, because a TM
 * is taught in town to anyone on it (`TownItemUseService`). The team comes
 * first in the list (leader, then partner), then the rest by name, so the
 * Pokémon a player is most likely to mean is never one of the "more".
 *
 * Pure apart from the dex's lazy learnset read (once per species on the
 * roster, never once per disc): no Angular, no save.
 */
import { moveCompatibility } from '../../dungeon/lib/progression';
import { pokemonName } from '../../../shared/lib/team/pokemon-nickname';

/** The roster fields the answer reads (`PmdRosterEntry` satisfies it). */
export interface TmLearnerCandidate {
    readonly id: string;
    readonly species: string;
    readonly nickname?: string | null;
    readonly moves: readonly string[];
    /** 0 the leader, 1 the partner, -1 in storage. */
    readonly partySlot: number;
}

/**
 * What the roster says about one move.
 *
 * - `learners`: who could be taught it now, team first.
 * - `known`: every compatible Pokémon already knows it (so "nobody can" would
 *   be wrong, and a disc bought for one of them would be refused).
 * - `none`: no Pokémon on the roster is compatible.
 */
export type TmLearnersAnswer =
    | { readonly kind: 'learners'; readonly learners: readonly TmLearnerCandidate[] }
    | { readonly kind: 'known' }
    | { readonly kind: 'none' };

/** The roster, read against the dex once, ready to answer any move. */
export interface TmLearnerIndex {
    learnersOf(move: string): TmLearnersAnswer;
}

/** Team first (by slot), then storage by name, so the list never reshuffles. */
function rosterOrder(a: TmLearnerCandidate, b: TmLearnerCandidate): number {
    const slotA = a.partySlot >= 0 ? a.partySlot : Number.POSITIVE_INFINITY;
    const slotB = b.partySlot >= 0 ? b.partySlot : Number.POSITIVE_INFINITY;
    if (slotA !== slotB) return slotA - slotB;
    return pokemonName(a).localeCompare(pokemonName(b)) || a.id.localeCompare(b.id);
}

/**
 * Read every species on `roster` once and answer from memory after that.
 * A species whose learnset cannot be read answers "no" to every move, the
 * way the disc itself would refuse it.
 */
export async function loadTmLearnerIndex(roster: readonly TmLearnerCandidate[]): Promise<TmLearnerIndex> {
    const ordered = [...roster].sort(rosterOrder);
    const species = [...new Set(ordered.map(entry => entry.species))];
    const checks = await Promise.all(species.map(name => moveCompatibility(name)));
    const compatible = new Map(species.map((name, i) => [name, checks[i]]));
    return {
        learnersOf(move) {
            const able = ordered.filter(entry => compatible.get(entry.species)?.(move) ?? false);
            if (able.length === 0) return { kind: 'none' };
            const learners = able.filter(entry => !entry.moves.includes(move));
            return learners.length > 0 ? { kind: 'learners', learners } : { kind: 'known' };
        },
    };
}

/** How many names a line spells out before it says "and N more". */
export const TM_LEARNER_NAMES_SHOWN = 3;

export type TmLearnersTranslate = (key: string, params?: Record<string, string | number>) => string;

/**
 * The answer in words, for a cell's label, the shop's Buy panel and the
 * tutor's page: "Can learn it: Pikachu, Eevee ×2 and 4 more", "None of your
 * Pokémon can learn it", or "Your Pokémon that can learn it already know
 * it". Two Pokémon called the same (two Eevees with no nickname) are one
 * name with a count, so the line names as many different Pokémon as it can.
 *
 * `exceptId` leaves one Pokémon out (the tutor's own pupil, who is already
 * the subject of its page): the line is then about the OTHERS, and says
 * nothing at all when there are none, since "nobody else" is not news there.
 */
export function tmLearnersLine(
    answer: TmLearnersAnswer,
    t: TmLearnersTranslate,
    exceptId?: string,
): string {
    const others = exceptId !== undefined;
    if (answer.kind !== 'learners') {
        if (others) return '';
        return t(answer.kind === 'none' ? 'story.shop.tm_learners.none' : 'story.shop.tm_learners.known');
    }
    const learners = answer.learners.filter(entry => entry.id !== exceptId);
    if (learners.length === 0) return '';
    const groups = new Map<string, number>();
    for (const entry of learners) {
        const name = pokemonName(entry);
        groups.set(name, (groups.get(name) ?? 0) + 1);
    }
    const shown = [...groups].slice(0, TM_LEARNER_NAMES_SHOWN);
    const names = shown
        .map(([name, count]) => (count > 1 ? t('story.shop.tm_learners.count', { name, count }) : name))
        .join(t('story.shop.tm_learners.separator'));
    const more = learners.length - shown.reduce((sum, [, count]) => sum + count, 0);
    if (more > 0) {
        const key = others ? 'story.shop.tm_learners.also_more' : 'story.shop.tm_learners.some_more';
        return t(key, { names, count: more });
    }
    return t(others ? 'story.shop.tm_learners.also' : 'story.shop.tm_learners.some', { names });
}

/**
 * The tile's corner marker for a disc: a check when someone can be taught
 * it. The words are always the label's and the panel's (WCAG 1.4.1); the
 * mark is only there to be seen across the grid.
 */
export const TM_LEARNER_MARK = '✓';
