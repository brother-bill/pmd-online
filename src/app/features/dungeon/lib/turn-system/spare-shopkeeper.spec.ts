import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the package comes from the one
// shared factory (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { wouldHitCalmShopkeeper } from './spare-shopkeeper';
import type { DungeonEntity } from './entity-types';
import { KEEPER_AWAY, shopkeeperBoard, type ShopkeeperBoardOptions } from '../../../../../testing/shopkeeper-board';

/** Would the ally (or the body `as` makes of it) hit the keeper with `move`? */
function asks(
    move: string,
    board: Partial<ShopkeeperBoardOptions> = {},
    as: Partial<DungeonEntity> = {},
    direction: DungeonEntity['direction'] = 'right',
): boolean {
    const { ally, engine } = shopkeeperBoard({ moves: [move], ...board });
    return wouldHitCalmShopkeeper(Object.assign(ally, as), move, direction, engine);
}

describe('wouldHitCalmShopkeeper', () => {
    it('a room move: anywhere in the room, not in the next one', () => {
        for (const move of ['Blizzard', 'Surf']) {
            expect(asks(move), move).toBe(true);
            expect(asks(move, { keeperAt: KEEPER_AWAY }), move).toBe(false);
        }
    });

    it('a burst: beside the ally, not two tiles off', () => {
        expect(asks('Shell Trap', { keeperAt: { x: 4, y: 4 } })).toBe(true);
        expect(asks('Shell Trap', { keeperAt: { x: 5, y: 7 } })).toBe(false);
    });

    it('a line: down the way it is aimed, unless a foe stands in front of him', () => {
        const behindFoe = { x: 8, y: 5 };
        expect(asks('Ice Beam', { keeperAt: behindFoe, foeAt: null })).toBe(true);
        expect(asks('Ice Beam', { keeperAt: behindFoe })).toBe(false);
        expect(asks('Ice Beam', { keeperAt: behindFoe, foeAt: null }, {}, 'left')).toBe(false);
    });

    it('a move for the team or the user never does', () => {
        for (const move of ['Heal Pulse', 'Swords Dance', 'Helping Hand']) {
            expect(asks(move, { keeperAt: { x: 6, y: 5 }, foeAt: null }), move).toBe(false);
        }
        expect(asks('Not A Move')).toBe(false);
    });

    it('is asked of the allies this client walks, a mission escort included, and nobody else', () => {
        expect(asks('Blizzard', {}, { id: 'escort-client' })).toBe(true);
        expect(asks('Blizzard', {}, { isPlayer: true, isAlly: false })).toBe(false);
        expect(asks('Blizzard', {}, { isRemotePeer: true })).toBe(false);
        expect(asks('Blizzard', {}, { isDecoy: true })).toBe(false);
        // A wild Pokémon's Surf washes over him too.
        expect(asks('Surf', {}, { isAlly: false })).toBe(false);
    });

    it('a keeper who has turned hostile is a foe like any other', () => {
        expect(asks('Blizzard', { keeperCalm: false })).toBe(false);
    });

    it('puts the facing back', () => {
        const { ally, engine } = shopkeeperBoard({ moves: ['Ice Beam'], keeperAt: { x: 3, y: 5 } });
        expect(wouldHitCalmShopkeeper(ally, 'Ice Beam', 'left', engine)).toBe(true);
        expect(ally.direction).toBe('right');
    });
});
