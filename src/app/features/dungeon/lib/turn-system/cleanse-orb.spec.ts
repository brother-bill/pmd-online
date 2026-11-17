import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the real bundle can't boot under
// jsdom, so the package comes from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { ItemUseHandler } from './item-use-handler';
import { DungeonTurnStore } from './dungeon-turn.store';
import { getItemDef } from '../../../../shared/config/item-registry';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';

/**
 * Cleanse Orb (doc 30 §1.4) — the only answer to a Sticky Trap, driven
 * through the REAL store and the real effect executor, because the whole
 * point is that the orb and the sticky flag agree about what "stuck" means.
 */
function makeEntity(): DungeonEntity {
    return {
        id: 'p1',
        speciesName: 'Testmon',
        position: { x: 1, y: 1 },
        direction: 'down',
        stats: { hp: 20, maxHp: 20 },
        moves: [],
        isPlayer: true,
        isAlly: false,
    } as unknown as DungeonEntity;
}

function makeContext(messages: string[]): TurnEngineContext {
    return {
        addMessage: pushLog(messages),
        getAllEnemies: () => [],
    } as unknown as TurnEngineContext;
}

describe('Cleanse Orb (doc 30 §1.4)', () => {
    let store: InstanceType<typeof DungeonTurnStore>;
    let handler: ItemUseHandler;
    let messages: string[];
    let context: TurnEngineContext;

    beforeEach(() => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(16);
        handler = new ItemUseHandler(store);
        messages = [];
        context = makeContext(messages);
    });

    it('is an orb that stocks and drops like the others', () => {
        const def = getItemDef('cleanse_orb');
        expect(def).toBeDefined();
        expect(def!.category).toBe('orb');
        expect(def!.effect).toEqual({ kind: 'cleanse-sticky' });
        // Every other orb plays a particle on use; a silent orb reads as a
        // no-op, so this is part of the item, not polish
        expect(def!.particle).toBeTruthy();
        expect(def!.shopWeight).toBeGreaterThan(0);
    });

    it('unsticks the whole bag and is consumed', async () => {
        store.addToInventory('oran_berry', 4);
        store.addToInventory('reviver_seed', 1);
        store.addToInventory('cleanse_orb', 1);
        // Pinned to the first CLEAN pile each time, so the two traps hit the
        // berries and the seed and leave the orb usable — a random pair
        // could stick the orb itself, which is its own test below.
        //
        // The stream, not `Math.random`: the trap draws through `randInt`,
        // and the gameplay stream is a MODULE singleton that another spec in
        // this worker may have seeded (CLAUDE.md). Injecting it is the only
        // stub that holds whatever ran first.
        setGameplayRng(() => 0);
        store.makeRandomItemSticky();
        store.makeRandomItemSticky();
        resetGameplayRng();
        expect(store.inventory().filter(i => i.sticky)).toHaveLength(2);

        const used = await handler.useItem('cleanse_orb', makeEntity(), context);

        expect(used).toBe(true);
        expect(store.hasStickyItems()).toBe(false);
        // The orb spends itself
        expect(store.inventory().some(i => i.itemKey === 'cleanse_orb')).toBe(false);
        expect(messages.join(' ')).toMatch(/came unstuck/);
    });

    it('is spent on a bag that was never stuck, and says so', async () => {
        store.addToInventory('cleanse_orb', 1);
        const used = await handler.useItem('cleanse_orb', makeEntity(), context);
        expect(used).toBe(true);
        expect(store.inventory()).toEqual([]);
        expect(messages.join(' ')).toMatch(/nothing was stuck/);
    });

    it('refuses to be used when the orb ITSELF is the stuck pile', async () => {
        store.addToInventory('cleanse_orb', 1);
        expect(store.makeRandomItemSticky()).toBe('cleanse_orb');

        const used = await handler.useItem('cleanse_orb', makeEntity(), context);

        expect(used).toBe(false);
        expect(store.hasStickyItems()).toBe(true);
        expect(messages.join(' ')).toMatch(/stuck to your bag/);
    });

    it('refuses to throw a stuck item', async () => {
        store.addToInventory('gravelerock', 3);
        store.makeRandomItemSticky();

        const thrown = await handler.throwItem('gravelerock', makeEntity(), context);

        expect(thrown).toBe(false);
        expect(store.inventoryCount()).toBe(3);
        expect(messages.join(' ')).toMatch(/stuck to your bag/);
    });

    it('still uses a LOOSE copy when a stuck pile shares the item', async () => {
        store.addToInventory('oran_berry', 2);
        expect(store.makeRandomItemSticky()).toBe('oran_berry');
        store.addToInventory('oran_berry', 1);

        const entity = makeEntity();
        entity.stats.hp = 5;
        const used = await handler.useItem('oran_berry', entity, context);

        expect(used).toBe(true);
        // The loose berry was eaten; the stuck pile is untouched
        expect(store.inventory()).toEqual([
            { itemKey: 'oran_berry', count: 2, sticky: true },
        ]);
    });
});
