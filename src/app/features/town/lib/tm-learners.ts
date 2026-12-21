/**
 * Which of the player's own Pokémon can learn a TM's move (Discord, 12-11:
 * "I'd like to be able to see if any pokemon I have can learn it from
 * shop"; owner-approved 2026-12-19). The purple Kecleon's counter marks a
 * disc somebody can learn and lists who in its Buy panel, and Electivire's
 * TM page lists who else could be taught the move under the cursor.
 *
 * The answer is the one the disc itself gives: `canLearnMove`, the predicate
 * the bag's picker greys a row with and the engine refuses a disc by, so the
 * shop can never say "can learn it" of a Pokémon the TM then refuses. One
 * learnset read per SPECIES, never per Pokémon, so a register of two hundred
 * with forty species costs forty (`TownItemUseService.learnability`'s rule).
 *
 * The whole roster, not only the party: the request is "any pokemon I have",
 * and a disc bought today is often for somebody waiting in the Friend Areas.
 * Listed in `rosterPickerOrder` (the party first, then by species), the order
 * every "who gets it?" picker uses, so the names here are the rows the player
 * then finds when they use the disc.
 *
 * Pure apart from the dex's lazy learnset read: no Angular, no save.
 */
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { getItemDef } from '../../../shared/config/item-registry';
import { rosterPickerOrder } from '../../../shared/lib/team/roster-picker-order';
import { pokemonName } from '../../../shared/lib/team/pokemon-nickname';
import { canLearnMove } from '../../dungeon/lib/progression';

/** Who of the player's Pokémon a move is for, each list in `rosterPickerOrder`. */
export interface TmLearners {
    /** Compatible, and not knowing it yet: who the disc would teach. */
    readonly can: readonly PmdRosterEntry[];
    /** Already know it (whether or not the dex lists it any more). */
    readonly knows: readonly PmdRosterEntry[];
}

/** The learnset question, injectable so a spec need not load the dex. */
export type LearnCheck = (species: string, move: string) => Promise<boolean>;

/** The move a TM teaches, or null for anything that is not a TM still sold. */
export function tmMoveOf(itemId: string): string | null {
    const item = getItemDef(itemId);
    if (!item || item.category !== 'tm' || item.retired) return null;
    return item.effect.kind === 'teach-move' ? item.effect.move : null;
}

/**
 * Who among `roster` can learn `move`, and who already knows it. A failed
 * learnset read is "cannot" (`canLearnMove`'s own rule), so the shop never
 * promises a move the disc would refuse.
 *
 * `cache` is the species answers already read for this move, shared across
 * calls so a dialog that asks again (a refreshed shelf) reads nothing twice.
 */
export async function tmLearners(
    move: string,
    roster: readonly PmdRosterEntry[],
    canLearn: LearnCheck = canLearnMove,
    cache = new Map<string, Promise<boolean>>(),
): Promise<TmLearners> {
    const ordered = rosterPickerOrder(roster);
    const answers = await Promise.all(
        ordered.map(entry => {
            if (entry.moves.includes(move)) return Promise.resolve('knows' as const);
            const key = `${entry.species}\u0000${move}`;
            let read = cache.get(key);
            if (!read) {
                read = canLearn(entry.species, move).catch(() => false);
                cache.set(key, read);
            }
            return read.then(ok => (ok ? ('can' as const) : ('cannot' as const)));
        }),
    );
    return {
        can: ordered.filter((_, i) => answers[i] === 'can'),
        knows: ordered.filter((_, i) => answers[i] === 'knows'),
    };
}

/** How many names a learner line spells out before it says "and N more". */
export const TM_LEARNERS_NAMED = 5;

export type LearnersTranslate = (key: string, params?: Record<string, string | number>) => string;

/**
 * The names in a learner line: the first `TM_LEARNERS_NAMED`, joined with
 * the pack's separator, then "and N more" for the rest.
 */
export function learnerNames(entries: readonly PmdRosterEntry[], t: LearnersTranslate): string {
    const shown = entries.slice(0, TM_LEARNERS_NAMED).map(entry => pokemonName(entry));
    const names = shown.join(t('story.shop.tm-learners.separator'));
    const more = entries.length - shown.length;
    return more > 0 ? t('story.shop.tm-learners.and-more', { names, more }) : names;
}

/**
 * The Buy panel's line about who can learn the disc ("Can learn it:
 * Pikachu, Eevee."), with who already knows it after. `undefined` is the
 * learnsets still being read.
 */
export function tmLearnersLine(learners: TmLearners | undefined, t: LearnersTranslate): string {
    if (!learners) return t('story.shop.tm-learners.checking');
    const { can, knows } = learners;
    const parts: string[] = [];
    if (can.length > 0) {
        parts.push(t('story.shop.tm-learners.can', { names: learnerNames(can, t) }));
    } else {
        parts.push(t(knows.length > 0 ? 'story.shop.tm-learners.none-other' : 'story.shop.tm-learners.none'));
    }
    if (knows.length > 0) {
        parts.push(t('story.shop.tm-learners.knows', { names: learnerNames(knows, t) }));
    }
    return parts.join(' ');
}

/**
 * The few words a focused cell adds to its label, the screen reader's half
 * of the tile's ✓ (WCAG 1.4.1: the mark is never the only signal). Empty
 * while the learnsets are still being read.
 */
export function tmLearnersCellPhrase(learners: TmLearners | undefined, t: LearnersTranslate): string {
    if (!learners) return '';
    return learners.can.length > 0
        ? t('story.shop.tm-learners.cell', { count: learners.can.length })
        : t('story.shop.tm-learners.cell-none');
}

/**
 * Electivire's TM page's line under the move's details: who ELSE of the
 * player's Pokémon could be taught the move under the cursor, the chosen
 * member left out of `learners` by the caller. Same shape as the shop's
 * line; only the opening words differ, since the page is already one
 * Pokémon's.
 */
export function tmOtherLearnersLine(learners: TmLearners | undefined, t: LearnersTranslate): string {
    if (!learners) return t('story.shop.tm-learners.checking');
    const { can, knows } = learners;
    const parts = [
        can.length > 0
            ? t('story.relearner.tm-others', { names: learnerNames(can, t) })
            : t('story.shop.tm-learners.none-other'),
    ];
    if (knows.length > 0) {
        parts.push(t('story.shop.tm-learners.knows', { names: learnerNames(knows, t) }));
    }
    return parts.join(' ');
}

/** `learners` without one Pokémon: the TM page's member, who the page is already for. */
export function withoutMember(learners: TmLearners, memberId: string): TmLearners {
    return {
        can: learners.can.filter(entry => entry.id !== memberId),
        knows: learners.knows.filter(entry => entry.id !== memberId),
    };
}
