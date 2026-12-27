import type { PmdRunState } from '../app/core/services/database/database.service';

/**
 * Parked runs as a released build wrote them (`pmdRunState`, schema v27,
 * 2026-12-27), whole: what a player has on their device when an update
 * arrives. Never edited to follow the code: a build that cannot read these
 * loses somebody's run.
 */

/**
 * A Pit run left by Save & leave on B1050F, a trial floor, with one partner,
 * the bag it carried and the Poké it found.
 */
export const RELEASED_PIT_ROW: Readonly<PmdRunState> = {
    id: 'the-pit',
    dungeonId: 'the-pit',
    runSeed: 1_867_201_443,
    publicSeed: 1_867_201_443,
    layoutSource: 'offline',
    floorNumber: 1050,
    belly: 74,
    party: [
        { rosterId: 'hero', hp: 211, maxHp: 268, pp: [11, 14, 9, 20] },
        { rosterId: 'mate', hp: 190, maxHp: 240, pp: [8, 15] },
    ],
    turnCount: 48_212,
    turnsOnFloor: 0,
    shopHostile: false,
    shopTheftValue: 0,
    restedBellyBonus: 0,
    maxBellyRaise: 20,
    storyDescentBeat: null,
    storyGuest: null,
    coatSalt: 991_273_554,
    numberKey: '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e02', // gitleaks:allow (a fixture run number, not a secret)
    lootedTiles: [],
    trapUses: {},
    money: 31_870,
    inventory: [
        { itemKey: 'oran_berry', count: 42, sticky: false },
        { itemKey: 'reviver_seed', count: 7, sticky: false },
        { itemKey: 'max_elixir', count: 12, sticky: false },
    ],
    status: 'active',
    rescueJobId: null,
    mode: 'pit',
    pitOrder: { pitRule: 0 },
    pitParty: [
        {
            rosterId: 'hero', species: 'Charizard', dexNo: 6, level: 100, xp: 1_059_860,
            moves: ['Flamethrower', 'Air Slash', 'Dragon Claw', 'Protect'], moveLinks: [true, false, false], heldItem: 'power_band', tutorMoves: 2,
        },
        {
            rosterId: 'mate', species: 'Venusaur', dexNo: 3, level: 100, xp: 1_059_860,
            moves: ['Giga Drain', 'Sludge Bomb'], moveLinks: [false], heldItem: null,
        },
    ],
    updatedAt: '2026-12-26T21:14:05.120Z',
};

/** An expedition in Mt. Blaze left the same way on B3F. */
export const RELEASED_EXPEDITION_ROW: Readonly<PmdRunState> = {
    id: 'mt-blaze',
    dungeonId: 'mt-blaze',
    runSeed: 733_019_228,
    publicSeed: 733_019_228,
    layoutSource: 'offline',
    floorNumber: 3,
    belly: 61,
    party: [{ rosterId: 'hero', hp: 40, maxHp: 58, pp: [11, 14, 9, 20] }],
    turnCount: 903,
    turnsOnFloor: 12,
    shopHostile: false,
    shopTheftValue: 0,
    restedBellyBonus: 0,
    maxBellyRaise: 0,
    storyDescentBeat: null,
    storyGuest: null,
    coatSalt: 120_004_871,
    lootedTiles: ['12,8'],
    trapUses: {},
    money: 240,
    inventory: [
        { itemKey: 'oran_berry', count: 6, sticky: false },
        { itemKey: 'reviver_seed', count: 2, sticky: false },
    ],
    status: 'active',
    rescueJobId: null,
    updatedAt: '2026-12-26T21:14:05.120Z',
};
