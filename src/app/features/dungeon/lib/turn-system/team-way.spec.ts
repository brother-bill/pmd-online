import { describe, expect, it } from 'vitest';
import { TrapType } from '../../../../shared/config/trap-table';
import type { GridPosition } from '../../../../shared/types/grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityStatus } from './entity-types';
import { teamWay, type TeamWayInput } from './team-way';

/**
 * What Unstuck counts as a way to the stairs (owner 2027-01-02: "blocked by
 * whatever means we have in the game"). The team stands right of the moat and
 * the stairs are left of it; `=` is rock with the stairs' side behind it.
 */
const MOAT = ['XXXXXXXX', 'XS.~~..X', 'XXXXXXXX'];
const ROCK = ['XXXXXXXX', 'XS.##..X', 'XXXXXXXX'];
const SHELL = ['XXXXXXXX', 'XS.XX..X', 'XXXXXXXX'];
const HERE: GridPosition = { x: 5, y: 1 };

const body = (speciesName: string, over: Partial<DungeonEntity> = {}): DungeonEntity => ({
    id: 'player', speciesName, position: { ...HERE }, moves: ['Tackle'], statuses: [],
    stats: createEntityStats(speciesName, 30), isPlayer: true, isAlly: false, ...over,
}) as unknown as DungeonEntity;
const mate = (speciesName: string, over: Partial<DungeonEntity> = {}) =>
    body(speciesName, { id: 'ally', isPlayer: false, isAlly: true, position: { x: 6, y: 1 }, ...over });

const ask = (rows: readonly string[], leader: DungeonEntity, over: Partial<TeamWayInput> = {}) => teamWay({
    leader, mates: [], matesMayLead: true, bag: [], stairs: [{ x: 1, y: 1 }], seenTraps: [], secondary: 'water',
    tileAt: (x, y) => {
        const ch = rows[y]?.[x];
        if (ch === undefined) return undefined;
        return { type: '#X'.includes(ch) ? 0 : ch === '~' ? 1 : 2, breakable: ch === '#', impassable: ch === 'X' };
    },
    ppOf: () => 5,
    fizzles: () => false,
    ...over,
});
const bag = (...itemKeys: string[]) => ({ bag: itemKeys.map(itemKey => ({ itemKey, count: 1 })) });

describe('teamWay', () => {
    it('a team of walkers with nothing has none', () => {
        expect(ask(MOAT, body('Machop'), { mates: [mate('Rattata')] })).toEqual({ kind: 'none' });
        expect(ask(ROCK, body('Machop'), { mates: [mate('Rattata')] })).toEqual({ kind: 'none' });
    });

    it('a floor with no stairs is no question at all', () => {
        expect(ask(MOAT, body('Machop'), { stairs: [] })).toEqual({ kind: 'no-stairs' });
    });

    it.each([['Squirtle', MOAT], ['Pidgey', MOAT], ['Gastly', MOAT], ['Gastly', ROCK]])(
        'a %s leads the way itself', (species, rows) => {
            expect(ask(rows, body(species))).toEqual({ kind: 'leader' });
        });

    it('any one partner that can get there is a way, even where the lead cannot change hands', () => {
        const swimmer = mate('Squirtle');
        for (const matesMayLead of [true, false]) {
            expect(ask(MOAT, body('Machop'), { mates: [swimmer], matesMayLead })).toEqual({ kind: 'member', body: swimmer });
        }
    });

    it('a Ghost shut in rock by Exposed has its way back once that wears off', () => {
        const exposed = [{ type: 'exposed', turnsLeft: 5 } as EntityStatus];
        expect(ask(ROCK, body('Gastly', { statuses: exposed }))).toEqual({ kind: 'leader' });
    });

    it('a Slip that is on counts; the same walker without it does not', () => {
        const slip = [{ type: 'slip', turnsLeft: -1 } as EntityStatus];
        expect(ask(MOAT, body('Machop', { statuses: slip }))).toEqual({ kind: 'leader' });
    });

    it.each([
        ['warp_seed', MOAT], ['slip_seed', MOAT], ['tunnel_wand', ROCK], ['via_seed', SHELL], ['warp_seed', SHELL],
    ])('%s in the bag, or in a hand that can let go of it', (itemKey, rows) => {
        const lookalike = itemKey === 'slip_seed' || itemKey === 'via_seed';
        const way = { kind: 'item', itemKey: lookalike ? null : itemKey };
        expect(ask(rows, body('Machop'), bag(itemKey))).toEqual(way);
        expect(ask(rows, body('Machop', { heldItem: itemKey }))).toEqual(way);
        expect(ask(rows, body('Machop'), { mates: [mate('Rattata', { heldItem: itemKey })] })).toEqual(way);
        expect(ask(rows, body('Machop', { heldItem: itemKey, heldItemSticky: true }))).toEqual({ kind: 'none' });
    });

    it.each([['slip_seed', ROCK], ['tunnel_wand', MOAT], ['tunnel_wand', SHELL], ['warp_orb', MOAT], ['oran_berry', MOAT]])(
        '%s is no help there', (itemKey, rows) => {
            expect(ask(rows, body('Machop'), bag(itemKey))).toEqual({ kind: 'none' });
        });

    it.each([['Rock Smash', ROCK], ['Explosion', ROCK], ['Teleport', MOAT]])('%s, while it has PP', (move, rows) => {
        const leader = body('Machop', { moves: ['Tackle', move] });
        expect(ask(rows, leader)).toEqual({ kind: 'move', body: leader, move });
        expect(ask(rows, leader, { ppOf: (_, name) => (name === move ? 0 : 5) })).toEqual({ kind: 'none' });
    });

    it('Rock Smash needs a cast for each wall; rain or Damp puts an explosion out', () => {
        expect(ask(ROCK, body('Machop', { moves: ['Rock Smash'] }), { ppOf: () => 1 })).toEqual({ kind: 'none' });
        expect(ask(ROCK, body('Machop', { moves: ['Explosion'] }), { fizzles: () => true })).toEqual({ kind: 'none' });
    });

    it('a partner\'s moves count only where it could be handed the lead', () => {
        const smasher = mate('Machop', { moves: ['Rock Smash'] });
        expect(ask(ROCK, body('Rattata'), { mates: [smasher] })).toEqual({ kind: 'move', body: smasher, move: 'Rock Smash' });
        expect(ask(ROCK, body('Rattata'), { mates: [smasher], matesMayLead: false })).toEqual({ kind: 'none' });
    });

    it('a Mega that flies: its stone in hand, or in the bag', () => {
        const pinsir = body('Pinsir', { heldItem: 'pinsirite' });
        expect(ask(MOAT, pinsir)).toEqual({ kind: 'mega', body: pinsir });
        expect(ask(MOAT, body('Pinsir'), bag('pinsirite'))).toEqual({ kind: 'item', itemKey: 'pinsirite' });
        expect(ask(MOAT, body('Machop'), bag('pinsirite'))).toEqual({ kind: 'none' });
    });

    it('a Warp or Pitfall Trap they can see and walk to; not one across the moat, nor another kind', () => {
        const leader = body('Machop');
        const at = (x: number, trapType: string) => ({ seenTraps: [{ x, y: 1, trapType }] });
        expect(ask(MOAT, leader, at(6, TrapType.Warp))).toEqual({ kind: 'trap', body: leader });
        expect(ask(MOAT, leader, at(6, TrapType.Pitfall))).toEqual({ kind: 'trap', body: leader });
        expect(ask(MOAT, leader, at(2, TrapType.Warp))).toEqual({ kind: 'none' });
        expect(ask(MOAT, leader, at(6, TrapType.Gust))).toEqual({ kind: 'none' });
    });

    it('a Suction Cups body is moved by no warp', () => {
        const held = body('Octillery');
        held.stats = { ...createEntityStats('Machop', 30), ability: 'Suction Cups' };
        expect(ask(MOAT, held, bag('warp_seed'))).toEqual({ kind: 'none' });
    });

    it('a sealed staircase still counts as stairs when it is the only one', () => {
        expect(ask(['XXXX', 'XS.X', 'XXXX'], body('Machop', { position: { x: 2, y: 1 } }), {
            stairs: [{ x: 1, y: 1, sealed: true }],
        })).toEqual({ kind: 'leader' });
    });
});
