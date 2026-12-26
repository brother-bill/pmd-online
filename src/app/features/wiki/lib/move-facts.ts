/**
 * What the wiki says about a move, for both wikis: the public pages
 * (`scripts/site-pages/pages/moves/`, `pokemon/` and `open-moves/`) and the
 * game's own (doc 101 §8, ticket 5). Nothing here reads a file or knows a
 * page's address, so it loads in the browser and in Node alike. In the
 * browser the dex must be in first (`loadPmdDex`, which the wiki's route
 * waits for).
 *
 * - `moveFacts()` is every generation-9 move of `pmdGenerations`, the moves
 *   the wiki's Moves section counts (`MOVE_SUPPORT.total`), as the engine
 *   resolves each (`getPMDMove`: the generated Explorers of Sky data under
 *   the hand overrides, then the canon ranges).
 * - `speciesMoves()` is what one Pokémon can learn HERE and how, and
 *   `moveLearners()` the same facts turned round: who learns each move.
 */
import type { TypeName } from '@pkmn/data';

import { BALANCE } from '../../../shared/config/balance.config';
import { getPMDMove, moveDetails, pmdGenerations } from '../../../shared/lib/pokemon-data/pmd-move-adapter';
import { levelUpLearnset } from '../../../shared/lib/pokemon-data/pmd-learnset';
import { moveDamageRule } from '../../../shared/lib/pokemon-data/pmd-move-power';
import type { PMDMoveRange } from '../../../shared/lib/pokemon-data/pmd-types';
import { eggMovesFor } from '../../dungeon/lib/progression/move-learn';
import { isMoveImplemented } from '../../dungeon/lib/turn-system/move-support';
import { tmTutorMoves } from '../../town/lib/tm-tutor';

/** The generation the engine reads moves from (`isMoveImplemented`'s default). */
const GEN = 9;

/** The eighteen types, in the games' usual order: the order of the public type pages. */
export const MOVE_TYPES: readonly TypeName[] = [
    'Normal',
    'Fire',
    'Water',
    'Electric',
    'Grass',
    'Ice',
    'Fighting',
    'Poison',
    'Ground',
    'Flying',
    'Psychic',
    'Bug',
    'Rock',
    'Ghost',
    'Dragon',
    'Dark',
    'Steel',
    'Fairy',
];

/**
 * What each range word means on the grid, from the range comments in
 * `pmd-types.ts` and `RangeResolver`. A line stops at a wall. A mapped `Record`, so a new range
 * does not compile until it has a line here. The word itself is the move
 * card's (`dungeon.hud.moves.range.*`).
 */
export const RANGE_MEANINGS: Readonly<Record<PMDMoveRange, string>> = {
    'front-1': 'the tile in front of the user',
    'front-1-wide': 'the tile in front and the two tiles diagonal to it',
    'front-2': 'a straight line up to two tiles ahead, passing through teammates to the first foe in it',
    'front-area': 'a fan of six tiles ahead: the front three and the row behind them',
    'front-10': 'a straight line up to ten tiles ahead, stopping at the first Pokémon it reaches',
    'front-10-piercing': 'a straight line up to ten tiles ahead, through every Pokémon in it',
    'front-endlessly': 'a straight line until it reaches a wall or a Pokémon',
    'around-1': 'the eight tiles around the user',
    'around-2': 'every tile within two of the user',
    room: 'the whole room the user is in, or the tiles within two of it in a corridor',
    floor: 'the whole floor',
    self: 'the user alone',
};

/**
 * A move's id in the wiki: its name lowercased with everything but letters
 * and digits dropped, which is @pkmn's `toID`. That is the dex id for every
 * move but the seventeen Hidden Power types, which share the id `hiddenpower`
 * (`Hidden Power Bug` is `hiddenpowerbug`).
 */
export function moveAnchor(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/** One move as the wiki shows it. */
export interface MoveFacts {
    /** `moveAnchor(name)`: the anchor of its row on a type page. */
    id: string;
    name: string;
    type: TypeName;
    category: string;
    /** The power cell: a number, `Varies`, `Fixed`, `KO` or `—`. */
    power: string;
    /** `Sure hit` or `<n>%`. */
    accuracy: string;
    pp: number;
    range: PMDMoveRange;
    description: string | undefined;
    implemented: boolean;
    /** Why the game withholds it (`blockedReason`), for a withheld move. */
    withheldReason: string | undefined;
    /** For a move the main games only lend a Pokémon in battle: what they call it. */
    lentAs: 'Max Move' | 'Z-Move' | undefined;
}

/** What the power cell says for a move whose damage follows a rule. */
export const RULE_POWER = { fixed: 'Fixed', ohko: 'KO', other: 'Varies' } as const;

/** The power cell: the move card's number, a rule's word, or a dash for a status move. */
export function powerText(move: { id: string; category: string; basePower: number }): string {
    if (move.category === 'Status') return '—';
    const rule = moveDamageRule(move.id);
    if (rule === 'fixed') return RULE_POWER.fixed;
    if (rule === 'ohko') return RULE_POWER.ohko;
    if (rule) return RULE_POWER.other;
    return move.basePower > 0 ? String(move.basePower) : '—';
}

/** The accuracy cell: 0 is a sure hit. */
export function accuracyText(accuracy: number): string {
    return accuracy === 0 ? 'Sure hit' : `${accuracy}%`;
}

/**
 * Why a move is withheld. The gate is `isMoveImplemented`; these buckets only
 * explain its answer, from the dex entry. The wiki's `BLOCKED_MOVES` table
 * lists the moves by them.
 */
export function blockedReason(move: {
    sideCondition?: unknown;
    terrain?: unknown;
    pseudoWeather?: unknown;
    slotCondition?: unknown;
    selfSwitch?: unknown;
    forceSwitch?: unknown;
    volatileStatus?: unknown;
}): string {
    if (move.sideCondition) return 'Team-wide field effect';
    if (move.terrain || move.pseudoWeather) return 'Battlefield rule';
    if (move.slotCondition) return 'Delayed wish';
    if (move.selfSwitch || move.forceSwitch) return 'Switching a Pokémon out';
    if (move.volatileStatus) return 'A condition the engine has no state for';
    return 'Something else the engine does not model';
}

let allMoves: readonly MoveFacts[] | undefined;
let byName: ReadonlyMap<string, MoveFacts> | undefined;

/** Every move, by name. */
export function moveFacts(): readonly MoveFacts[] {
    if (allMoves) return allMoves;
    allMoves = [...pmdGenerations.get(GEN).moves]
        .map((dex): MoveFacts => {
            const move = getPMDMove(dex.name, GEN);
            const details = moveDetails(dex.name, GEN);
            const implemented = isMoveImplemented(dex.name, GEN);
            return {
                id: moveAnchor(dex.name),
                name: dex.name,
                type: move.type,
                category: move.category,
                power: powerText(move),
                accuracy: accuracyText(move.accuracy),
                pp: move.maxPp,
                range: move.range,
                description: details.description,
                implemented,
                withheldReason: implemented ? undefined : blockedReason(dex),
                lentAs: dex.isMax ? 'Max Move' : dex.isZ ? 'Z-Move' : undefined,
            };
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id));
    return allMoves;
}

/** A move by its name, as the learnsets spell it. */
export function moveByName(name: string): MoveFacts | undefined {
    byName ??= new Map(moveFacts().map(move => [move.name, move]));
    return byName.get(name);
}

/** A type's moves, by name. */
export function typeMoves(type: string): MoveFacts[] {
    return moveFacts().filter(move => move.type === type);
}

/** The "In the game" cell's words. */
export function inGameText(move: Pick<MoveFacts, 'implemented' | 'withheldReason'>): string {
    if (move.implemented) return 'Works';
    return `Withheld: ${move.withheldReason ?? 'Something else the engine does not model'}`;
}

/**
 * Why a move that works has no page of its own: nobody learns it
 * (`moveLearners` over every form in the data has no entry for it).
 */
export function unlearnedText(move: Pick<MoveFacts, 'id' | 'lentAs'>): string {
    const nobody = 'No Pokémon learns it here';
    if (move.lentAs) return `${nobody}: it is a ${move.lentAs}`;
    if (move.id === 'struggle') return `${nobody}: it is what a Pokémon does with no PP left`;
    return nobody;
}

/** What a row says for a move neither description table knows. */
export const NO_DESCRIPTION = 'No description yet.';

// ─── The level-up list ───

/** One row of a species' level-up list. Level 0 is the move learned on evolving. */
export interface LearnedMove {
    level: number;
    move: MoveFacts;
}

export interface Learnset {
    moves: LearnedMove[];
}

/**
 * A species' level-up moves: `levelUpLearnset`, the list of the newest
 * main-series generation that teaches the species anything by level (#6785),
 * in its order, a move listed at two levels shown at both. A move the dex
 * has no generation-9 entry for is left out, as the engine leaves it out.
 * Withheld moves stay in the list: the row says the game skips them.
 */
export async function learnedMoves(speciesName: string): Promise<Learnset> {
    const moves: LearnedMove[] = [];
    for (const [level, name] of await levelUpLearnset(speciesName, GEN)) {
        const move = moveByName(name);
        if (move) moves.push({ level, move });
    }
    return { moves };
}

// ─── Who learns a move, and how ───

/** A page of Electivire's counter on the Guild Grounds (`MoveRelearnerDialogComponent`). */
export type TutorPage = 'relearn' | 'egg' | 'tm';

/** Every way one Pokémon learns one move in this game. At least one of `levels`, `tm` and `egg` holds. */
export interface HowLearned {
    /**
     * The levels its list teaches the move at, ascending; empty for never.
     * Level 0 is "on evolving": no level-up teaches it, but a Pokémon can
     * start with the move, and Electivire gives it back.
     */
    readonly levels: readonly number[];
    /** A TM this game still sells teaches it the move. */
    readonly tm: boolean;
    /**
     * On its line's egg-move list. Only a base form hatches, and only with
     * some of the list (`hatchEggMovesFor`); Electivire's egg page teaches
     * all of it to the whole line.
     */
    readonly egg: boolean;
    /**
     * The pages of Electivire's counter that teach it the move. He is this
     * game's only lasting move tutor and has no list of his own: he gives back
     * level-up moves, and teaches egg moves and, while
     * `BALANCE.tmSupply.tutorEnabled`, any TM's move without the disc.
     */
    readonly tutor: readonly TutorPage[];
}

/** A move one Pokémon can learn, and how. */
export interface SpeciesMove extends HowLearned {
    readonly move: MoveFacts;
}

/** A Pokémon that can learn one move, and how. */
export interface MoveLearner extends HowLearned {
    /** As the caller spelled it. */
    readonly species: string;
}

/**
 * Every move `speciesName` can learn in this game, and how: its level-up
 * moves in its list's order, then the TM moves and the egg moves not already
 * there, each in name order.
 *
 * Each answer is the game's own: the level-up list the engine teaches from
 * (`levelUpLearnset`), the TM moves Electivire's page offers (`tmTutorMoves`:
 * a disc this game sells AND `canLearnMove`, which alone says yes to moves no
 * TM here teaches) and the egg moves his egg page offers (`eggMovesFor`). A
 * withheld move is in none of them, because the game never teaches one.
 */
export async function speciesMoves(speciesName: string): Promise<SpeciesMove[]> {
    const [learnset, tmMoves] = await Promise.all([learnedMoves(speciesName), tmTutorMoves(speciesName)]);
    const found = new Map<MoveFacts, { levels: number[]; tm: boolean; egg: boolean }>();
    const at = (move: MoveFacts): { levels: number[]; tm: boolean; egg: boolean } => {
        let how = found.get(move);
        if (!how) found.set(move, (how = { levels: [], tm: false, egg: false }));
        return how;
    };
    for (const { level, move } of learnset.moves) if (move.implemented) at(move).levels.push(level);
    for (const name of tmMoves) {
        const move = moveByName(name);
        if (move) at(move).tm = true;
    }
    for (const name of eggMovesFor(speciesName, GEN)) {
        const move = moveByName(name);
        if (move) at(move).egg = true;
    }
    return [...found].map(([move, how]) => ({ move, ...how, tutor: tutorPages(how) }));
}

function tutorPages(how: Omit<HowLearned, 'tutor'>): TutorPage[] {
    const pages: TutorPage[] = [];
    if (how.levels.length > 0) pages.push('relearn');
    if (how.egg) pages.push('egg');
    if (how.tm && BALANCE.tmSupply.tutorEnabled) pages.push('tm');
    return pages;
}

/**
 * Who among `species` learns each move, and how, keyed by `MoveFacts.id`,
 * each list in `species`' order. A move none of them learns has no entry.
 *
 * The caller names the species because the two wikis hold different lists:
 * the public one the Pokémon it has a page for (`wikiData().species`), the
 * game's the finder's (`SpawnIndex.species`). Both come from the spawn
 * tables, which this module may not import (they load on demand). It reads
 * every learnset once, about half a second for a thousand species: call it
 * once and keep the answer.
 */
export async function moveLearners(species: readonly string[]): Promise<ReadonlyMap<string, readonly MoveLearner[]>> {
    const learners = new Map<string, MoveLearner[]>();
    const lists = await Promise.all(species.map(name => speciesMoves(name)));
    lists.forEach((moves, i) => {
        for (const { move, ...how } of moves) {
            const list = learners.get(move.id) ?? [];
            list.push({ species: species[i], ...how });
            learners.set(move.id, list);
        }
    });
    return learners;
}
