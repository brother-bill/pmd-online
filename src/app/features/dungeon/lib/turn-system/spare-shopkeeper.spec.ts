import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the package comes from the one
// shared factory (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { aimedOnlyAtCalmShopkeeper, allyHoldsForShopkeeper } from './spare-shopkeeper';
import { RangeResolver } from './range-resolver';
import type { DungeonEntity } from './entity-types';
import { KEEPER_AWAY, shopkeeperBoard, type ShopkeeperBoardOptions } from '../../../../../testing/shopkeeper-board';

/** Would the ally (or the body `as` makes of it) reach the keeper, and only him, with `move`? */
function asks(
    move: string,
    board: Partial<ShopkeeperBoardOptions> = {},
    as: Partial<DungeonEntity> = {},
    direction: DungeonEntity['direction'] = 'right',
): boolean {
    const { ally, engine } = shopkeeperBoard({ moves: [move], foeAt: null, ...board });
    return allyHoldsForShopkeeper(Object.assign(ally, as), move, direction, engine);
}

const FOE = { x: 6, y: 5 };

describe('an attack that would reach only the calm shopkeeper', () => {
    it('a room move: with him alone in the room, and not once a foe is in it', () => {
        expect(asks('Blizzard')).toBe(true);
        expect(asks('Blizzard', { keeperAt: KEEPER_AWAY })).toBe(false);
        expect(asks('Blizzard', { foeAt: FOE })).toBe(false);
        // Surf washes over the leader in the room as well, so not only him.
        expect(asks('Surf')).toBe(false);
    });

    it('a burst: beside the ally, not two tiles off', () => {
        expect(asks('Shell Trap', { keeperAt: { x: 4, y: 4 } })).toBe(true);
        expect(asks('Shell Trap', { keeperAt: { x: 5, y: 7 } })).toBe(false);
    });

    it('a line: down the way it is aimed, unless a foe stands in front of him', () => {
        const down = { x: 8, y: 5 };
        expect(asks('Ice Beam', { keeperAt: down })).toBe(true);
        expect(asks('Ice Beam', { keeperAt: down, foeAt: FOE })).toBe(false);
        expect(asks('Ice Beam', { keeperAt: down }, {}, 'left')).toBe(false);
    });

    it('a move for the team or the user never does', () => {
        for (const move of ['Heal Pulse', 'Swords Dance', 'Helping Hand']) {
            expect(asks(move, { keeperAt: FOE }), move).toBe(false);
        }
        expect(asks('Not A Move')).toBe(false);
    });

    it('is held by the allies this client walks, a mission escort included, and nobody else', () => {
        expect(asks('Blizzard', {}, { id: 'escort-client' })).toBe(true);
        expect(asks('Blizzard', {}, { isPlayer: true, isAlly: false })).toBe(false);
        expect(asks('Blizzard', {}, { isRemotePeer: true })).toBe(false);
        expect(asks('Blizzard', {}, { isDecoy: true })).toBe(false);
        expect(asks('Surf', {}, { isAlly: false })).toBe(false);
    });

    it('a keeper who has turned hostile is a foe like any other', () => {
        expect(asks('Blizzard', { keeperCalm: false })).toBe(false);
    });

    it('puts the facing back', () => {
        const { ally, engine } = shopkeeperBoard({ moves: ['Ice Beam'], keeperAt: { x: 3, y: 5 }, foeAt: null });
        expect(aimedOnlyAtCalmShopkeeper(ally, 'Ice Beam', 'left', engine)).toBe(true);
        expect(ally.direction).toBe('right');
    });
});

describe('the calm shopkeeper is nobody’s target', () => {
    it('an area move catches the foe beside him and not him, until the shop turns', () => {
        for (const keeperCalm of [true, false]) {
            const { ally, foe, keeper, engine } = shopkeeperBoard({ moves: ['Blizzard'], keeperCalm });
            const caught = RangeResolver.findTargetsInRange(ally, 'Blizzard', engine);
            expect(caught).toContain(foe);
            expect(caught.includes(keeper)).toBe(!keeperCalm);
        }
    });

    it('a confused swing and a wild Pokémon’s pass him by too', () => {
        const { ally, foe, keeper, engine } = shopkeeperBoard({ moves: ['Tackle'], keeperAt: { x: 7, y: 5 } });
        foe.direction = 'right';
        expect(RangeResolver.findTargetsInRange(foe, 'Tackle', engine, true)).toEqual([]);
        const washed = RangeResolver.findTargetsInRange(foe, 'Surf', engine);
        expect(washed).toContain(ally);
        expect(washed).not.toContain(keeper);
    });
});
