import { CANON_MOVE_RANGES } from './pmd-canon-ranges';
import { CHOSEN_MOVE_RANGES } from './pmd-chosen-ranges';
import { getPMDMove, moveDetails, pmdGenerations } from './pmd-move-adapter';
import { PMD_MOVE_OVERRIDES } from './pmd-move-overrides';
import type { PMDMoveRange, PMDMoveTarget } from './pmd-types';

/**
 * The 40 ranges the owner chose on 2026-12-24 (docs/audit/
 * move-ranges-without-md.md §1, "All four groups"), Hyper Voice's
 * (2026-12-30) and the 18 of 2026-12-31 (docs/audit/
 * move-ranges-against-the-games.md, "What I would change"), written out here
 * by move name, so a change to the table, the rules or the resolution order
 * that moves one of them fails by name.
 */
type Reach = readonly [range: PMDMoveRange, target: PMDMoveTarget, cutsCorners: boolean];

const LINE: Reach = ['front-10', 'enemy', true];
const FRONT: Reach = ['front-1', 'enemy', false];
const FRONT_CUTS_CORNERS: Reach = ['front-1', 'enemy', true];
const AROUND: Reach = ['around-1', 'enemy', true];
const TEAMMATE: Reach = ['front-1', 'ally', true];

const CHOSEN: Readonly<Record<string, Reach>> = {
    // A: too short, now ranged
    'Pyro Ball': LINE,
    'Spirit Shackle': LINE,
    'Flower Trick': LINE,
    'Dragon Darts': LINE,
    'Barb Barrage': LINE,
    'Scale Shot': LINE,
    'Twin Beam': LINE,
    'Terrain Pulse': LINE,
    'Tar Shot': LINE,
    // B: Mystery Dungeon's own range
    Moonblast: FRONT,
    Psyshock: FRONT,
    Hurricane: FRONT,
    Inferno: FRONT,
    'Freeze-Dry': FRONT,
    'Volt Switch': FRONT,
    'Mystical Fire': FRONT,
    'Fiery Dance': FRONT,
    Psystrike: FRONT,
    'Secret Sword': FRONT,
    'Fire Pledge': FRONT,
    'Grass Pledge': FRONT,
    'Water Pledge': FRONT,
    Round: FRONT,
    'Noble Roar': FRONT,
    Confide: FRONT,
    'Toxic Thread': LINE,
    // C: too long, now as the nearest Mystery Dungeon move
    'Electro Drift': ['front-2', 'enemy', false],
    'Expanding Force': FRONT,
    'Mystical Power': FRONT,
    'Esper Wing': FRONT,
    'Revelation Dance': FRONT,
    'Thunder Cage': FRONT,
    'Rising Voltage': FRONT,
    'Bitter Malice': FRONT,
    'Strange Steam': FRONT,
    'Scorching Sands': FRONT_CUTS_CORNERS,
    'Apple Acid': FRONT_CUTS_CORNERS,
    'Lumina Crash': ['around-1', 'enemy', true],
    // D: for the teammate in front
    Decorate: TEAMMATE,
    Purify: TEAMMATE,
    // 2026-12-30: the later games' reach, over Explorers' tile in front
    'Hyper Voice': AROUND,
    // 2026-12-31: the same case
    Snore: AROUND,
    Eruption: AROUND,
    // 2026-12-31: as every game that has the move
    "Forest's Curse": FRONT,
    'Topsy-Turvy': ['front-1', 'all', false],
    'Baby-Doll Eyes': FRONT,
    'Clear Smog': FRONT,
    'Draining Kiss': FRONT,
    'Final Gambit': FRONT,
    Hex: FRONT,
    'Icicle Crash': FRONT,
    Infestation: FRONT,
    'Leaf Tornado': FRONT,
    'Play Nice': FRONT,
    Quash: FRONT,
    'Smack Down': FRONT,
    'Stored Power': FRONT,
    'Tearful Look': FRONT,
    Venoshock: FRONT,
};

/** The chosen moves Explorers has too: the choice is over its row. */
const OVER_A_CANON_ROW: ReadonlySet<string> = new Set(['hypervoice', 'snore', 'eruption']);

describe('the owner’s chosen move ranges (2026-12-24 to 2026-12-31)', () => {
    it('are 59 moves, the same 59 as the table', () => {
        const ids = Object.keys(CHOSEN).map(name => pmdGenerations.get(9).moves.get(name)?.id ?? getPMDMove(name).id);
        expect(ids).toHaveLength(59);
        expect(ids.sort()).toEqual(Object.keys(CHOSEN_MOVE_RANGES).sort());
    });

    it.each(Object.entries(CHOSEN))('%s → %s', (name, [range, target, cutsCorners]) => {
        const move = getPMDMove(name);
        // The dex knows it: an unknown name would answer with Tackle's reach.
        expect(move.name).toBe(name);
        expect({ range: move.range, target: move.target, cutsCorners: move.cutsCorners }).toEqual({ range, target, cutsCorners });
    });

    it('each says why, and is the only place its range is set', () => {
        for (const [id, row] of Object.entries(CHOSEN_MOVE_RANGES)) {
            expect(row.reason.trim(), id).not.toBe('');
            expect(id in CANON_MOVE_RANGES, id).toBe(OVER_A_CANON_ROW.has(id));
            const override = PMD_MOVE_OVERRIDES[id];
            expect([override?.range, override?.target, override?.cutsCorners], id).toEqual([undefined, undefined, undefined]);
        }
    });

    it('Hyper Voice hits all around over its Explorers row, which stays the tile in front', () => {
        expect(CANON_MOVE_RANGES['hypervoice']).toEqual({ range: 'front-1', target: 'enemy', cutsCorners: true });
        expect(moveDetails('Hyper Voice').description).toBe('Hits every foe next to the user.');
    });

    it('so do Snore and Eruption, and each says so', () => {
        expect(CANON_MOVE_RANGES['snore']).toEqual({ range: 'front-1', target: 'enemy', cutsCorners: false });
        expect(CANON_MOVE_RANGES['eruption']).toEqual({ range: 'front-1', target: 'enemy', cutsCorners: true });
        for (const name of ['Snore', 'Eruption', 'Water Spout']) {
            expect(getPMDMove(name).range, name).toBe('around-1');
            expect(moveDetails(name).description, name).toMatch(/hits every foe next to the user/i);
        }
    });

    it('corrects two rows of the canon table: Mimic cuts corners, Geomancy helps the user too', () => {
        expect(getPMDMove('Mimic')).toMatchObject({ range: 'front-1', target: 'all', cutsCorners: true });
        expect(getPMDMove('Geomancy')).toMatchObject({ range: 'room', target: 'party' });
        expect(moveDetails('Geomancy').description).toContain('of the user and every teammate in the room');
    });

    it('leaves the three close calls: Frenzy Plant, Solar Beam and Shock Wave', () => {
        expect(getPMDMove('Frenzy Plant')).toMatchObject({ range: 'front-1', target: 'enemy', cutsCorners: true });
        expect(getPMDMove('Solar Beam')).toMatchObject({ range: 'front-1', target: 'enemy', cutsCorners: true });
        expect(getPMDMove('Shock Wave')).toMatchObject({ range: 'front-10', target: 'enemy' });
    });

    it('leaves the three moves the owner kept: Psychic, Dragon Pulse and Snipe Shot', () => {
        expect(getPMDMove('Psychic').range).toBe('front-1');
        expect(getPMDMove('Dragon Pulse').range).toBe('front-1');
        expect(getPMDMove('Snipe Shot').range).toBe('front-10');
    });
});
