import { describe, expect, it, vi } from 'vitest';
import type { PmdPitPartyMember, PmdRosterEntry } from '../../../../core/services/database/database.service';
import { PIT_ENTRY_LEVEL } from '../../../../shared/config/pit-config';
import { applyLevelSync } from '../dojo/level-sync';
import { firstClearEntrant } from './first-clear-cap';
import { toggleMoveLink } from './move-links';
import { keptPitMoves, pitCopyOf, runCopyMoveLinks } from './run-copy';
import { relearnableMoves } from './move-learn';

/**
 * Move links on run copies (doc 30 §1.6; owner 2026-12-04): a copy whose
 * moveset was rebuilt carries none of the roster's links, a copy that keeps
 * the player's moves keeps them, and nothing a copy links reaches the
 * roster.
 */

/** A level-40 Charmander whose first three moves the player chained. */
function rosterEntry(overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id: 'charmander-1',
        dexNo: 4,
        species: 'Charmander',
        level: 40,
        xp: 50_000,
        moves: ['Flamethrower', 'Slash', 'Dragon Rage', 'Scary Face'],
        moveLinks: [true, true, false],
        heldItem: null,
        partySlot: 0,
        ...overrides,
    } as PmdRosterEntry;
}

/** The species default at the Pit's entry level: not the roster's moves. */
const LEVEL_5_MOVES = ['Scratch', 'Growl', 'Ember'];
const levelFiveMoveset = vi.fn(async (_species: string, _level: number) => [...LEVEL_5_MOVES]);

describe('runCopyMoveLinks', () => {
    it('gives a rebuilt moveset no links at all', () => {
        expect(runCopyMoveLinks(rosterEntry(), LEVEL_5_MOVES)).toEqual([false, false]);
    });

    it('keeps the roster links when the copy fights with the same moves', () => {
        const entry = rosterEntry();
        expect(runCopyMoveLinks(entry, [...entry.moves])).toEqual([true, true, false]);
    });

    it('treats the same moves in other slots as a different moveset', () => {
        // The flags belong to gaps between SLOTS: reordered, they would chain
        // different pairs, so they do not carry.
        const entry = rosterEntry();
        const reordered = ['Scary Face', 'Dragon Rage', 'Slash', 'Flamethrower'];
        expect(runCopyMoveLinks(entry, reordered)).toEqual([false, false, false]);
    });

    it('drops the roster links for a promoted leader whose copy moves differ', () => {
        // A Pit leader switch hands the scene the REAL roster entry, and the
        // promoted ally's carry holds the copy's moves without links.
        const promoted = rosterEntry({ id: 'squirtle-1', moves: ['Hydro Pump', 'Bite'], moveLinks: [true] });
        expect(runCopyMoveLinks(promoted, ['Tackle', 'Tail Whip'])).toEqual([false]);
    });
});

describe('pitCopyOf', () => {
    it('starts a fresh Pit copy at the entry level with no links', async () => {
        const copy = await pitCopyOf(rosterEntry(), undefined, levelFiveMoveset);

        expect(levelFiveMoveset).toHaveBeenCalledWith('Charmander', PIT_ENTRY_LEVEL);
        expect(copy.level).toBe(PIT_ENTRY_LEVEL);
        expect(copy.moves).toEqual(LEVEL_5_MOVES);
        expect(copy.moveLinks).toEqual([false, false]);
    });

    it('keeps the links when the level-5 default IS the roster moveset', async () => {
        // A Pokémon that never learned past its starting moves: the flags
        // are the player's own links on these very moves.
        const entry = rosterEntry({ level: 5, moves: [...LEVEL_5_MOVES], moveLinks: [true, false] });
        const copy = await pitCopyOf(entry, undefined, levelFiveMoveset);
        expect(copy.moveLinks).toEqual([true, false]);
    });

    it('resumes a parked copy with the links it made in the run, not the roster ones', async () => {
        const parked: PmdPitPartyMember = {
            rosterId: 'charmander-1',
            species: 'Charmander',
            dexNo: 4,
            level: 9,
            xp: 300,
            moves: ['Scratch', 'Growl', 'Ember', 'Smokescreen'],
            moveLinks: [false, false, true],
        };
        const copy = await pitCopyOf(rosterEntry(), parked, levelFiveMoveset);

        expect(copy.level).toBe(9);
        expect(copy.moves).toEqual(parked.moves);
        expect(copy.moveLinks).toEqual([false, false, true]);
    });

    it('resumes a snapshot parked before links were saved with no links', async () => {
        const parked: PmdPitPartyMember = {
            rosterId: 'charmander-1',
            species: 'Charmander',
            dexNo: 4,
            level: 7,
            xp: 120,
            // The roster's own moves, by coincidence: still no roster links,
            // because a parked copy only ever resumes ITS run's links.
            moves: ['Flamethrower', 'Slash', 'Dragon Rage', 'Scary Face'],
        };
        const copy = await pitCopyOf(rosterEntry(), parked, levelFiveMoveset);
        expect(copy.moveLinks).toEqual([false, false, false]);
    });

    it('never touches the roster entry, so its links are what they were after the run', async () => {
        const entry = rosterEntry();
        const before = structuredClone(entry);

        const copy = await pitCopyOf(entry, undefined, levelFiveMoveset);
        // A Link Box in the Pit links the COPY's first two moves.
        copy.moveLinks = toggleMoveLink(copy.moves, copy.moveLinks ?? [], 0);

        expect(copy.moveLinks).toEqual([true, false]);
        expect(entry).toEqual(before);
        expect(entry.moveLinks).toEqual([true, true, false]);
    });
});

describe('copies that keep the player moves keep the links', () => {
    it('the dojo level sync keeps them', () => {
        const entry = rosterEntry();
        const synced = applyLevelSync(entry, 20);

        expect(synced.level).toBe(20);
        expect(synced.moves).toEqual(entry.moves);
        expect(synced.moveLinks).toEqual([true, true, false]);
        expect(runCopyMoveLinks(entry, synced.moves)).toEqual([true, true, false]);
    });

    it('the first-clear cap keeps them', () => {
        const entry = rosterEntry({ level: 80, xp: 600_000 });
        const capped = firstClearEntrant(entry, 70);

        expect(capped.level).toBe(70);
        expect(capped.moveLinks).toEqual([true, true, false]);
        expect(runCopyMoveLinks(entry, capped.moves)).toEqual([true, true, false]);
    });
});

/**
 * A Pit copy keeps the player's own moves when the species could know every
 * one of them by the entry level (owner 2026-12-19, Discord "First Feedback
 * Post": a species that learns its whole list at level 1 was stuck with the
 * last four rows of it).
 */
describe('a Pit copy that keeps the player moves', () => {
    /** Lucario-like: a dozen moves at level 1 and on evolving. */
    const LEVEL_1_LIST = ['Quick Attack', 'Detect', 'Metal Claw', 'Counter', 'Force Palm', 'Feint', 'Bone Rush', 'Aura Sphere'];
    const learnableBy = vi.fn(async (_species: string, _level: number) => [...LEVEL_1_LIST]);
    const lucario = (moves: string[], moveLinks: boolean[] = []) =>
        rosterEntry({ id: 'lucario-1', species: 'Lucario', dexNo: 448, moves, moveLinks });

    it('keeps them, in their slots and with their links, when all are learnable by level 5', async () => {
        const entry = lucario(['Aura Sphere', 'Quick Attack', 'Detect', 'Force Palm'], [true, false, true]);
        const copy = await pitCopyOf(entry, undefined, levelFiveMoveset, PIT_ENTRY_LEVEL, learnableBy);

        expect(learnableBy).toHaveBeenCalledWith('Lucario', PIT_ENTRY_LEVEL);
        expect(copy.level).toBe(PIT_ENTRY_LEVEL);
        expect(copy.xp).toBe(0);
        expect(copy.moves).toEqual(['Aura Sphere', 'Quick Attack', 'Detect', 'Force Palm']);
        expect(copy.moveLinks).toEqual([true, false, true]);
        expect(copy.moves).not.toBe(entry.moves);
    });

    it('falls back to the whole default when even one move is not learnable by then', async () => {
        // A TM's move: never a mix of the player's and the default.
        const entry = lucario(['Aura Sphere', 'Quick Attack', 'Detect', 'Close Combat'], [true, true, true]);
        const copy = await pitCopyOf(entry, undefined, levelFiveMoveset, PIT_ENTRY_LEVEL, learnableBy);

        expect(copy.moves).toEqual(LEVEL_5_MOVES);
        expect(copy.moveLinks).toEqual([false, false]);
    });

    it('compares moves by id, as the dex does', async () => {
        await expect(keptPitMoves(lucario(['aura sphere', 'Metal-Claw']), 5, learnableBy)).resolves.toEqual([
            'aura sphere',
            'Metal-Claw',
        ]);
    });

    it('keeps nothing from an empty moveset', async () => {
        await expect(keptPitMoves(lucario([]), 5, learnableBy)).resolves.toBeNull();
    });

    it('is off without a learnable list: a seeded run always takes the default', async () => {
        const entry = lucario(['Aura Sphere', 'Quick Attack']);
        const copy = await pitCopyOf(entry, undefined, levelFiveMoveset);
        expect(copy.moves).toEqual(LEVEL_5_MOVES);
    });

    it('a parked copy resumes its own moves, whatever the roster holds', async () => {
        const parked: PmdPitPartyMember = {
            rosterId: 'lucario-1',
            species: 'Lucario',
            dexNo: 448,
            level: 8,
            xp: 200,
            moves: ['Feint', 'Counter'],
        };
        const copy = await pitCopyOf(lucario(['Aura Sphere']), parked, levelFiveMoveset, PIT_ENTRY_LEVEL, learnableBy);
        expect(copy.moves).toEqual(['Feint', 'Counter']);
    });

    it('reads the real learnset: a level-1 move is kept, a level-50 one is not', async () => {
        // Against the dex itself (the relearner's stock), so the wiring is
        // the scene's: Charmander learns Scratch and Growl at 1 and Ember at
        // 4, Flamethrower far later.
        const early = rosterEntry({ moves: ['Ember', 'Scratch'], moveLinks: [true] });
        await expect(keptPitMoves(early, PIT_ENTRY_LEVEL, relearnableMoves)).resolves.toEqual(['Ember', 'Scratch']);
        await expect(keptPitMoves(rosterEntry(), PIT_ENTRY_LEVEL, relearnableMoves)).resolves.toBeNull();
    });
});
