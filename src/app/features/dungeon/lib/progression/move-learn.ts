import { pmdGenerations, pmdLevelUpMoves, pmdMovesLearnedAt } from '../../../../shared/lib/pokemon-data';
import type { AddMessage } from '../../../../shared/lib/log-line/log-line';
import type { DungeonEntity } from '../turn-system/entity-types';
import { moveRankPpBonus } from '../turn-system/body-move-ranks';
import { who } from '../turn-system/log-ref';
import { filterImplementedMoves } from '../turn-system/move-support';
import type { PPTracker } from '../turn-system/pp-tracker';

/**
 * Level-up moves a species learns at exactly the given level (doc 03 §5).
 * TM/egg/tutor moves never appear — same source filter as spawn movesets.
 */
export async function movesLearnedAtLevel(
    speciesName: string,
    level: number,
    genNum = 9,
): Promise<string[]> {
    // PMD-authentic learnset (gen 1-4) wins; null → fall back to @pkmn (gen 5+).
    // Unimplemented moves are never offered for learning (no-mislabel rule).
    const eos = pmdMovesLearnedAt(speciesName, level);
    if (eos !== null) return filterImplementedMoves(eos, genNum);

    const gen = pmdGenerations.get(genNum);

    try {
        const learnset = await gen.learnsets.get(speciesName);
        if (!learnset?.learnset) return [];

        const learned: string[] = [];
        for (const [moveId, sources] of Object.entries(learnset.learnset)) {
            for (const source of sources) {
                const match = source.match(/^\d+L(\d+)$/);
                if (match && parseInt(match[1], 10) === level) {
                    const moveData = gen.moves.get(moveId);
                    if (moveData) learned.push(moveData.name);
                    break;
                }
            }
        }
        return filterImplementedMoves(learned, genNum);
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
 * Same source order as `movesLearnedAtLevel` above: the PMD-authentic EoS
 * table wins where it has the species (gen 1–4), @pkmn fills in gen 5+.
 * De-duplicated (the EoS table relists moves a species already knows —
 * Cascoon learns Harden four times) and filtered to moves this engine
 * implements, so the counter can never sell a move that would print
 * "doesn't have an effect yet" the first time it is cast. Ordering is
 * ascending learn level, which is the order the player learned them in.
 */
export async function relearnableMoves(
    speciesName: string,
    level: number,
    genNum = 9,
): Promise<string[]> {
    const eos = pmdLevelUpMoves(speciesName);
    if (eos) {
        const names = eos.filter(([lv]) => lv <= level).map(([, name]) => name);
        return filterImplementedMoves(dedupe(names), genNum);
    }

    const gen = pmdGenerations.get(genNum);
    try {
        const learnset = await gen.learnsets.get(speciesName);
        if (!learnset?.learnset) return [];

        const found: { level: number; name: string }[] = [];
        for (const [id, sources] of Object.entries(learnset.learnset)) {
            let earliest: number | null = null;
            for (const source of sources) {
                const match = source.match(/^\d+L(\d+)$/);
                if (!match) continue;
                const learnLevel = parseInt(match[1], 10);
                if (learnLevel <= level && (earliest === null || learnLevel < earliest)) {
                    earliest = learnLevel;
                }
            }
            if (earliest === null) continue;
            const name = gen.moves.get(id)?.name;
            if (name) found.push({ level: earliest, name });
        }
        found.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
        return filterImplementedMoves(dedupe(found.map(entry => entry.name)), genNum);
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
 * is the wrong one here.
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
        const gen = pmdGenerations.get(genNum);
        const learnset = await gen.learnsets.get(speciesName);
        if (!learnset?.learnset) return false;
        return moveId(moveName) in learnset.learnset;
    } catch {
        return false;
    }
}

/** Who a TM is taught to: the species the learnset is read by, and its moves. */
export interface TmLearner {
    speciesName: string;
    moves: readonly string[];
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
    if (learner.moves.includes(move)) return { kind: 'knows' };
    if (!(await canLearnMove(learner.speciesName, move))) return { kind: 'cannot' };
    const moves = [...learner.moves];
    if (moves.length < 4) {
        moves.push(move);
        return { kind: 'learned', moves, forgot: null };
    }
    const forget = (await chooseForget()) ?? null;
    const index = forget ? moves.indexOf(forget) : -1;
    if (!forget || index === -1) return { kind: 'kept' };
    moves[index] = move;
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
 * The egg moves this Pokémon can be taught (doc 30 §1.5).
 *
 * Explorers of Sky has no egg moves at all, so there is no EoS table to
 * prefer here and nothing to be authentic to — the source is the mainline
 * dex, and the rule is the mainline one: egg moves belong to the BASE form
 * of the line, so an evolved Pokémon is looked up through its `prevo` chain
 * (a Charizard is asked about Charmander). `eggMoveBaseSpecies` is exported
 * because the dialog says whose list it is showing.
 *
 * Filtered to implemented moves for the same reason as `relearnableMoves`,
 * and sorted by name — an egg learnset has no order of its own.
 */
export async function eggMovesFor(speciesName: string, genNum = 9): Promise<string[]> {
    const gen = pmdGenerations.get(genNum);
    const base = eggMoveBaseSpecies(speciesName, genNum);
    try {
        const learnset = await gen.learnsets.get(base);
        if (!learnset?.learnset) return [];

        const names: string[] = [];
        for (const [id, sources] of Object.entries(learnset.learnset)) {
            if (!sources.some(source => /^\d+E$/.test(source))) continue;
            const name = gen.moves.get(id)?.name;
            if (name) names.push(name);
        }
        names.sort((a, b) => a.localeCompare(b));
        return filterImplementedMoves(names, genNum);
    } catch {
        return [];
    }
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
 */
export async function learnLevelUpMoves(
    entity: DungeonEntity,
    oldLevel: number,
    newLevel: number,
    deps: LevelUpMoveDeps,
): Promise<void> {
    for (let level = oldLevel + 1; level <= newLevel; level++) {
        const learned = await movesLearnedAtLevel(entity.speciesName, level);
        for (const moveName of learned) {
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
