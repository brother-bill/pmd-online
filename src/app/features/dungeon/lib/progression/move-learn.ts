import { EGG_MOVE_POOL, learnsetHas, levelUpLearnset, moveInForme, movesLearnedAt, pmdGenerations } from '../../../../shared/lib/pokemon-data';
import type { AddMessage } from '../../../../shared/lib/log-line/log-line';
import type { DungeonEntity } from '../turn-system/entity-types';
import { moveRankPpBonus } from '../turn-system/body-move-ranks';
import { who } from '../turn-system/log-ref';
import { filterImplementedMoves } from '../turn-system/move-support';
import type { PPTracker } from '../turn-system/pp-tracker';

/**
 * Level-up moves a species learns at exactly the given level (doc 03 §5),
 * from its modern level-up list (`levelUpLearnset`, the newest generation
 * that teaches it anything by level, #6785). TM/egg/tutor moves never
 * appear, and unimplemented moves are never offered (no-mislabel rule).
 * Level 0 is "on evolving", which a level-up never reaches, so those rows
 * are never taught here: `evolutionMoves` has them.
 */
export async function movesLearnedAtLevel(
    speciesName: string,
    level: number,
    genNum = 9,
): Promise<string[]> {
    if (level < 1) return [];
    try {
        return filterImplementedMoves(movesLearnedAt(await levelUpLearnset(speciesName, genNum), level), genNum);
    } catch {
        return [];
    }
}

/**
 * The moves a species learns on evolving INTO it: the level-0 rows of its
 * level-up list (Sylveon's Disarming Voice, Vaporeon's Water Gun), the ones
 * this engine implements. The Luminous Spring offers them as it evolves a
 * Pokémon (doc 12). Many lists have none (Ninetales, Starmie): their moves
 * are all rows at level 1, which the relearner gives back.
 */
export async function evolutionMoves(speciesName: string, genNum = 9): Promise<string[]> {
    try {
        return filterImplementedMoves(movesLearnedAt(await levelUpLearnset(speciesName, genNum), 0), genNum);
    } catch {
        return [];
    }
}

/** @pkmn's `toID`: the identity a move name is compared by. */
function moveId(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/** First occurrence wins, compared by move id (order preserved). */
function dedupe(names: string[]): string[] {
    const seen = new Set<string>();
    return names.filter(name => {
        const id = moveId(name);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
    });
}

/**
 * Every level-up move this Pokémon could already have learned — the move
 * relearner's stock (doc 30 §1.5).
 *
 * "Could already have learned" is the whole rule and it is the EoS one:
 * Electivire gives back what the level-up table ALREADY offered at or below
 * the Pokémon's current level. Nothing from a TM, nothing from an egg (that
 * is `eggMovesFor`, a separate page at a separate price), and nothing it has
 * not reached the level for — the relearner is a second chance, never a
 * shortcut past the curve.
 *
 * Same source as `movesLearnedAtLevel` above: the species' modern level-up
 * list, every row at or below the level, evolution rows (level 0) included,
 * since a Pokémon that evolved already passed them. De-duplicated (a list
 * can teach one move at two levels) and filtered to moves this engine
 * implements, so the counter can never sell a move that would print
 * "doesn't have an effect yet" the first time it is cast. Ordering is
 * ascending learn level, which is the order the player learned them in.
 *
 * It offers, and never takes away: a move a Pokémon learned from an older
 * list (a saved Charmander's Dragon Rage, from the Explorers table) stays in
 * its moveset, and simply is not for sale here.
 */
export async function relearnableMoves(
    speciesName: string,
    level: number,
    genNum = 9,
): Promise<string[]> {
    try {
        const list = await levelUpLearnset(speciesName, genNum);
        const names = list.filter(([lv]) => lv <= level).map(([, name]) => name);
        return filterImplementedMoves(dedupe(names), genNum);
    } catch {
        return [];
    }
}

/**
 * Is this species COMPATIBLE with this move at all — the TM question
 * (doc 03 §5).
 *
 * Deliberately every source the dex lists (level-up, TM, tutor, egg) and not
 * just the level-up table: a TM's whole point is teaching something the
 * curve never offers, so `relearnableMoves`' "could already have known" rule
 * is the wrong one here. A form with no list of its own (Deoxys-Attack,
 * Rotom-Wash) learns its base species' moves too (`learnsetHas`).
 *
 * Both the bag's target picker and `ItemUseHandler.teachMove` ask through
 * this one function, so the row that says "can't learn it" and the engine
 * that refuses the disc can never disagree. Any failure — unknown species, a
 * dex read that throws — reads as "no", never as an exception: a TM that
 * cannot be verified must not be spent.
 */
export async function canLearnMove(
    speciesName: string,
    moveName: string,
    genNum = 9,
): Promise<boolean> {
    try {
        return await learnsetHas(speciesName, moveName, genNum);
    } catch {
        return false;
    }
}

/** Who a TM is taught to: the species the learnset is read by, and its moves. */
export interface TmLearner {
    speciesName: string;
    moves: readonly string[];
    /**
     * The form a body is in (`DungeonEntity.formeSpecies`). A fused one takes
     * the move under its form's name (`moveInForme`, doc 113 §2); the learnset
     * is still asked for the move on the disc, by its species.
     */
    formeSpecies?: string;
}

/**
 * What a TM did, or why it did nothing. `learned` carries the moveset
 * after it (the forgotten move's slot replaced IN PLACE, which keeps move
 * links pointing at the gaps the player arranged; an append otherwise).
 * Every other outcome leaves the disc unspent.
 */
export type TmTeachOutcome =
    | { kind: 'knows' }
    | { kind: 'cannot' }
    | { kind: 'kept' }
    | { kind: 'learned'; moves: string[]; forgot: string | null };

/**
 * The TM rule (doc 03 §5), asked once for both places a TM is used: the
 * dungeon's `ItemUseHandler.teachMove` and the town's item use. A move
 * already known is refused, then the learnset (`canLearnMove`, the same
 * predicate the bag's picker greys a row with), then a full moveset asks
 * `chooseForget` which move to give up. A null, an unknown move or a move
 * the learner no longer has is "kept": nothing learned, nothing spent.
 *
 * Pure: it writes nothing. Each caller applies `learned` to what it owns
 * (the live entity and its PP tracker, or the roster entry).
 */
export async function teachMoveFromTm(
    learner: TmLearner,
    move: string,
    chooseForget: () => Promise<string | null | undefined>,
): Promise<TmTeachOutcome> {
    const taught = moveInForme(move, learner.formeSpecies);
    if (learner.moves.includes(taught)) return { kind: 'knows' };
    if (!(await canLearnMove(learner.speciesName, move))) return { kind: 'cannot' };
    const moves = [...learner.moves];
    if (moves.length < 4) {
        moves.push(taught);
        return { kind: 'learned', moves, forgot: null };
    }
    const forget = (await chooseForget()) ?? null;
    const index = forget ? moves.indexOf(forget) : -1;
    if (!forget || index === -1) return { kind: 'kept' };
    moves[index] = taught;
    return { kind: 'learned', moves, forgot: forget };
}

/**
 * The roster entry's PP after a TM, parallel to its new moves (`pp` absent
 * stays absent: fully rested). A replaced slot starts at the new move's
 * own PP, as the dungeon's `PPTracker.replaceMove` does (the town's item use and
 * a TM taught to a Pit copy write it); an appended slot is
 * left off the end, which every reader takes as full.
 */
export function ppAfterTm(
    pp: readonly number[] | undefined,
    forgotIndex: number,
    newMovePp: number,
): number[] | undefined {
    if (!pp) return undefined;
    const next = [...pp];
    if (forgotIndex >= 0 && forgotIndex < next.length) next[forgotIndex] = newMovePp;
    return next;
}

/**
 * Every egg move this Pokémon can be taught (doc 30 §1.5, doc 91 §5.1):
 * Explorers of Sky's list and the main series' together, no move twice
 * (owner, 2026-12-25). Electivire's egg page and the wiki read it.
 *
 * `EGG_MOVE_POOL` (`egg-moves.generated.ts`) is the one table behind this and
 * `hatchEggMovesFor`. A species on neither list has no egg moves.
 *
 * The rule is the one EoS's Eggs follow: egg moves belong to the BASE form
 * of a line, so an evolved Pokémon is looked up through its `prevo` chain
 * (a Charizard is asked about Charmander). `eggMoveBaseSpecies` is exported
 * because the dialog says whose list it is showing.
 *
 * Filtered to implemented moves for the same reason as `relearnableMoves`,
 * and sorted by name: an egg-move list has no order of its own.
 */
export function eggMovesFor(speciesName: string, genNum = 9): string[] {
    const row = eggMoveRow(speciesName, genNum);
    return row ? teachableEggMoves([...row.hatch, ...row.taught], genNum) : [];
}

/**
 * The egg moves this Pokémon can HATCH with (doc 91 §5.1): Explorers of
 * Sky's list for a species it has, the owner's for a newer one or a regional
 * form. The main series' other egg moves are only taught (`eggMovesFor`).
 * The hatch draws from it, and so does the rule for which newer species an
 * Egg can hold, so growing the taught list changes no Egg.
 */
export function hatchEggMovesFor(speciesName: string, genNum = 9): string[] {
    return teachableEggMoves(eggMoveRow(speciesName, genNum)?.hatch ?? [], genNum);
}

function eggMoveRow(speciesName: string, genNum: number): (typeof EGG_MOVE_POOL)[string] | undefined {
    const id = pmdGenerations.get(genNum).species.get(eggMoveBaseSpecies(speciesName, genNum))?.id;
    return id ? EGG_MOVE_POOL[id] : undefined;
}

function teachableEggMoves(names: readonly string[], genNum: number): string[] {
    return filterImplementedMoves([...names].sort((a, b) => a.localeCompare(b)), genNum);
}

/**
 * Walk a line back to the form the dex files its egg moves under. Falls back
 * to the species itself — an unknown name, or a line the dex has no `prevo`
 * for, must read as "no egg moves", never throw.
 */
export function eggMoveBaseSpecies(speciesName: string, genNum = 9): string {
    const gen = pmdGenerations.get(genNum);
    let current = speciesName;
    // Bounded rather than `while (true)`: the longest mainline chain is three,
    // and a data cycle must not hang the dialog that asks.
    for (let step = 0; step < 4; step++) {
        const prevo = gen.species.get(current)?.prevo;
        if (!prevo) break;
        current = String(prevo);
    }
    return current;
}

/** What learning a move touches besides the entity's own move list. */
export interface LevelUpMoveDeps {
    ppTracker?: Pick<PPTracker, 'addMove' | 'replaceMove'>;
    addMessage: AddMessage;
    /**
     * Keep-4 flow (doc 03 §5): which move to forget for `newMove`, or null
     * to keep the four it has.
     */
    promptMoveReplace(entity: DungeonEntity, newMove: string): Promise<string | null>;
    /** A move went into a NEW slot (the engine keeps each party member's links). */
    onMoveAppended?(entity: DungeonEntity): void;
}

/**
 * The ONE level-up learnset walk (doc 03 §5): every level from
 * `oldLevel + 1` to `newLevel`, each move the species learns there, in
 * order. A move it knows is skipped, a free slot takes it, and a full
 * moveset asks the keep-4 prompt once per move.
 *
 * Every way a level is gained in a dungeon goes through here: experience
 * (`TurnEngine.grantPartyExperience`) and a level-raising item (a Joy Seed,
 * a Golden Seed's five levels at once, through
 * `TurnEngineContext.learnLevelUpMoves`). Before 2026-12-05 the item path
 * raised the stats and learned nothing: a Tentacool fed a Golden Seed went
 * up five levels with the moves of the first (Discord report).
 *
 * A body in a fused form learns under the form's name (`moveInForme`, doc 113
 * §2): a level-80 Black Kyurem's Glaciate is Freeze Shock.
 */
export async function learnLevelUpMoves(
    entity: DungeonEntity,
    oldLevel: number,
    newLevel: number,
    deps: LevelUpMoveDeps,
): Promise<void> {
    for (let level = oldLevel + 1; level <= newLevel; level++) {
        const learned = await movesLearnedAtLevel(entity.speciesName, level);
        for (const moveName of learned.map(move => moveInForme(move, entity.formeSpecies))) {
            if (entity.moves.includes(moveName)) continue;
            if (entity.moves.length < 4) {
                entity.moves.push(moveName);
                deps.ppTracker?.addMove(entity.id, moveName, moveRankPpBonus(entity, moveName));
                deps.onMoveAppended?.(entity);
                deps.addMessage('dungeon.log.move.learned', {
                    name: who(entity),
                    move: moveName,
                });
                continue;
            }
            const forget = await deps.promptMoveReplace(entity, moveName);
            if (forget && entity.moves.includes(forget)) {
                entity.moves[entity.moves.indexOf(forget)] = moveName;
                deps.ppTracker?.replaceMove(entity.id, forget, moveName, moveRankPpBonus(entity, moveName));
                if (entity.isPlayer && 'defaultMoveName' in entity) {
                    // keep the quick-attack binding valid
                    (entity as { defaultMoveName?: string }).defaultMoveName = entity.moves[0];
                }
                deps.addMessage('dungeon.log.move.replaced', {
                    name: who(entity),
                    forgot: forget,
                    move: moveName,
                });
            } else {
                deps.addMessage('dungeon.log.move.kept', { name: who(entity) });
            }
        }
    }
}
