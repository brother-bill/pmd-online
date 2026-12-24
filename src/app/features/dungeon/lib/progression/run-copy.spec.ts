import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PmdPitPartyMember, PmdRosterEntry } from '../../../../core/services/database/database.service';
import { PIT_ENTRY_LEVEL } from '../../../../shared/config/pit-config';
import { applyLevelSync } from '../dojo/level-sync';
import { firstClearEntrant } from './first-clear-cap';
import { toggleMoveLink } from './move-links';
import { writePitMovePick } from './pit-move-picks';
import { keptPitMoves, pausedPitTeam, pickedPitMoves, pitCopyOf, runCopyMoveLinks } from './run-copy';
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

    it('resumes a parked copy as the species it was, after its member evolved in town', async () => {
        const parked: PmdPitPartyMember = {
            rosterId: 'charmander-1', species: 'Charmander', dexNo: 4, level: 9, xp: 300, moves: ['Scratch'],
        };
        const evolved = rosterEntry({ species: 'Charmeleon', dexNo: 5 });
        expect(await pitCopyOf(evolved, parked, levelFiveMoveset)).toMatchObject({ species: 'Charmander', dexNo: 4, level: 9 });
        expect(evolved).toMatchObject({ species: 'Charmeleon', dexNo: 5 });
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

describe('a Pit run parked with dex number 0 (`ownDexNo`)', () => {
    const parked: PmdPitPartyMember = {
        rosterId: 'tranquill', species: 'Tranquill', dexNo: 0, level: 9, xp: 400, moves: ['Gust'],
    };

    it('resumes under its species’ own number, on the roster or off it', async () => {
        const own = rosterEntry({ id: 'tranquill', species: 'Tranquill', dexNo: 520 });
        expect((await pitCopyOf(own, parked, levelFiveMoveset)).dexNo).toBe(520);
        expect(pausedPitTeam([parked], []).map(member => member.dexNo)).toEqual([520]);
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

/**
 * The moves picked at the gate (doc 97 §4). The order: the parked copy, a
 * valid pick, the player's own moves, the level's default.
 */
describe('a Pit copy with moves picked at the gate', () => {
    const LEARNABLE = ['Quick Attack', 'Detect', 'Metal Claw', 'Counter', 'Force Palm', 'Feint'];
    const learnableBy = async (_species: string, _level: number) => [...LEARNABLE];
    const lucario = (moves: string[], moveLinks: boolean[] = []) =>
        rosterEntry({ id: 'lucario-1', species: 'Lucario', dexNo: 448, moves, moveLinks });
    const enter = (entry: PmdRosterEntry, pick: string[] | null, parked?: PmdPitPartyMember) =>
        pitCopyOf(entry, parked, levelFiveMoveset, PIT_ENTRY_LEVEL, learnableBy, () => pick);

    afterEach(() => vi.restoreAllMocks());

    it('1. a parked copy resumes its own moves, whatever is picked now', async () => {
        const parked: PmdPitPartyMember = {
            rosterId: 'lucario-1',
            species: 'Lucario',
            dexNo: 448,
            level: 8,
            xp: 200,
            moves: ['Feint', 'Counter'],
            moveLinks: [true],
        };
        const copy = await enter(lucario(['Detect']), ['Metal Claw'], parked);
        expect(copy.moves).toEqual(['Feint', 'Counter']);
        expect(copy.moveLinks).toEqual([true]);
        expect(copy.level).toBe(8);
    });

    it('2. a valid pick comes before the player moves, in the slots picked and unlinked', async () => {
        const copy = await enter(lucario(['Detect', 'Counter'], [true]), ['Feint', 'Metal Claw', 'Detect']);
        expect(copy.moves).toEqual(['Feint', 'Metal Claw', 'Detect']);
        expect(copy.moveLinks).toEqual([false, false]);
        expect(copy.level).toBe(PIT_ENTRY_LEVEL);
        expect(copy.xp).toBe(0);
    });

    it('2. a valid pick comes before the default too, when the player moves cannot be kept', async () => {
        const copy = await enter(lucario(['Close Combat']), ['Feint']);
        expect(copy.moves).toEqual(['Feint']);
    });

    it('3. with no valid pick, the player moves are kept with their links', async () => {
        for (const pick of [null, ['Feint', 'Close Combat']]) {
            const copy = await enter(lucario(['Detect', 'Counter'], [true]), pick);
            expect(copy.moves).toEqual(['Detect', 'Counter']);
            expect(copy.moveLinks).toEqual([true]);
        }
    });

    it('4. with neither, the level default stands whole: no picked move is mixed in', async () => {
        for (const pick of [null, ['Feint', 'Close Combat']]) {
            const copy = await enter(lucario(['Close Combat']), pick);
            expect(copy.moves).toEqual(LEVEL_5_MOVES);
        }
    });

    it('keeps the links only when the pick is the roster moves in the same slots', async () => {
        const entry = lucario(['Detect', 'Counter', 'Feint'], [true, false]);
        expect((await enter(entry, ['Detect', 'Counter', 'Feint'])).moveLinks).toEqual([true, false]);
        expect((await enter(entry, ['Counter', 'Detect', 'Feint'])).moveLinks).toEqual([false, false]);
    });

    it('refuses a pick that is empty, too long, repeated or not learnable, and compares by move id', () => {
        expect(pickedPitMoves(null, LEARNABLE)).toBeNull();
        expect(pickedPitMoves([], LEARNABLE)).toBeNull();
        expect(pickedPitMoves(LEARNABLE.slice(0, 5), LEARNABLE)).toBeNull();
        expect(pickedPitMoves(['Quick Attack', 'quick-attack'], LEARNABLE)).toBeNull();
        expect(pickedPitMoves(['Feint', 'Close Combat'], LEARNABLE)).toBeNull();
        expect(pickedPitMoves(['quick attack', 'Metal-Claw'], LEARNABLE)).toEqual(['quick attack', 'Metal-Claw']);
    });

    it('falls back when the species changed to one that cannot know the pick, against the real learnsets', async () => {
        // Eevee knows both moves from the start and Snivy knows neither: the
        // same roster id, now a species the pick was not made for.
        const picked = ['Tail Whip', 'Growl'];
        const eevee = rosterEntry({ id: 'mon-1', species: 'Eevee', dexNo: 133, moves: ['Bite'], moveLinks: [] });
        const real = (entry: PmdRosterEntry) =>
            pitCopyOf(entry, undefined, levelFiveMoveset, PIT_ENTRY_LEVEL, relearnableMoves, () => picked);
        const learnable = await relearnableMoves('Eevee', PIT_ENTRY_LEVEL);
        expect(learnable).toEqual(expect.arrayContaining(picked));
        expect((await real(eevee)).moves).toEqual(picked);
        expect((await real({ ...eevee, species: 'Snivy', dexNo: 495 })).moves).toEqual(LEVEL_5_MOVES);
    });

    it('reads the pick stored on this device when none is handed in, by roster id', async () => {
        // What a teammate following a leader in gets: no gate, their own pick.
        writePitMovePick('lucario-1', ['Feint', 'Detect'], ['lucario-1', 'other']);
        const stored = (entry: PmdRosterEntry) =>
            pitCopyOf(entry, undefined, levelFiveMoveset, PIT_ENTRY_LEVEL, learnableBy);
        expect((await stored(lucario(['Counter']))).moves).toEqual(['Feint', 'Detect']);
        expect((await stored({ ...lucario(['Counter']), id: 'other' })).moves).toEqual(['Counter']);
    });

    it('enters by the rule for no pick when storage is blocked', async () => {
        writePitMovePick('lucario-1', ['Feint'], ['lucario-1']);
        const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('blocked');
        });
        const copy = await pitCopyOf(lucario(['Counter']), undefined, levelFiveMoveset, PIT_ENTRY_LEVEL, learnableBy);
        expect(read).toHaveBeenCalled();
        expect(copy.moves).toEqual(['Counter']);
    });

    it('never asks for a pick without a learnable list', async () => {
        const pickOf = vi.fn(() => ['Feint']);
        const copy = await pitCopyOf(lucario(['Counter']), undefined, levelFiveMoveset, PIT_ENTRY_LEVEL, undefined, pickOf);
        expect(pickOf).not.toHaveBeenCalled();
        expect(copy.moves).toEqual(LEVEL_5_MOVES);
    });

    it('never changes the roster entry or the pick', async () => {
        const entry = lucario(['Detect', 'Counter'], [true]);
        const before = structuredClone(entry);
        const pick = ['Feint', 'Detect'];
        const copy = await enter(entry, pick);
        copy.moves.push('Metal Claw');
        expect(entry).toEqual(before);
        expect(pick).toEqual(['Feint', 'Detect']);
    });
});
