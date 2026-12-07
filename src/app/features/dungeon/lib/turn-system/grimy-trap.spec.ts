import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ITEM_CONFIGS, ItemCategory } from '../../../../shared/types/dungeon-item-types';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { DungeonTurnStore } from './dungeon-turn.store';
import { StatusEngine } from './status-engine';
import { TrapEffectHandler, grimyCanSpoil } from './trap-effect-handler';
import type { DungeonEntity, TurnEngineContext } from './entity-types';

/**
 * The Grimy Trap over the REAL run store (owner, 2026-12-06: match EoS).
 * "No seed, berry, or drink may be affected by Grimy Trap": only food
 * spoils, 1 to `BALANCE.grimyTrapMaxItems` units, each from a random
 * eligible slot. Before, any slot was fair game, so a +5 belly berry could
 * come back as +30 belly Grimy Food.
 */
function runStore() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [{ provide: DungeonRunService, useValue: { isActive: () => false } }],
    });
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(48);
    return store;
}

function stepOnGrimy(store: InstanceType<typeof DungeonTurnStore>): string[] {
    const keys: string[] = [];
    const handler = new TrapEffectHandler(store, new StatusEngine(() => 0.5));
    const context = {
        addMessage: (key: string) => keys.push(key),
    } as unknown as TurnEngineContext;
    handler.grimy({ isPlayer: true } as DungeonEntity, context);
    return keys;
}

const counts = (store: InstanceType<typeof DungeonTurnStore>) =>
    Object.fromEntries(store.inventory().map(s => [s.itemKey, s.count]));

describe('Grimy Trap over the real bag (EoS: food only, a few at most)', () => {
    afterEach(() => resetGameplayRng());

    it('food is exactly the food category: Apples and Gummis yes, seeds, berries and drinks no', () => {
        for (const id of ['apple_red', 'big_apple', 'fire_gummi', 'wonder_gummi', 'rainbow_gummi']) {
            expect(grimyCanSpoil(id), id).toBe(true);
        }
        for (const id of ['oran_berry', 'sitrus_berry', 'reviver_seed', 'blast_seed', 'elixir', 'max_elixir', 'escape_orb']) {
            expect(grimyCanSpoil(id), id).toBe(false);
        }
        for (const [id, def] of Object.entries(ITEM_CONFIGS)) {
            expect(grimyCanSpoil(id), id).toBe(def.category === ItemCategory.Food);
        }
        expect(grimyCanSpoil('no_such_item')).toBe(false);
    });

    it('a bag of seeds, berries and drinks comes through untouched', () => {
        setGameplayRng(() => 0.99);
        const store = runStore();
        store.addToInventory('oran_berry', 4);
        store.addToInventory('reviver_seed', 1);
        store.addToInventory('max_elixir', 2);
        const before = counts(store);
        expect(stepOnGrimy(store)).toEqual(['dungeon.log.trap.nothing-to-spoil']);
        expect(counts(store)).toEqual(before);
    });

    it('spoils the rolled number of food units and nothing else', () => {
        // Every draw at 0.99: the count rolls BALANCE.grimyTrapMaxItems, and
        // each pick lands on the last eligible slot.
        setGameplayRng(() => 0.99);
        const store = runStore();
        store.addToInventory('oran_berry', 5);
        store.addToInventory('apple_red', 5);
        store.addToInventory('reviver_seed', 2);
        store.addToInventory('fire_gummi', 5);
        const keys = stepOnGrimy(store);
        expect(keys).toEqual(Array(BALANCE.grimyTrapMaxItems).fill('dungeon.log.trap.grimy'));
        const after = counts(store);
        expect(after['oran_berry']).toBe(5);
        expect(after['reviver_seed']).toBe(2);
        expect(after['grimy_food']).toBe(BALANCE.grimyTrapMaxItems);
        expect(after['apple_red'] + after['fire_gummi']).toBe(10 - BALANCE.grimyTrapMaxItems);
    });

    it('rolls one at the bottom of the range, and never touches Grimy Food itself', () => {
        setGameplayRng(() => 0);
        const store = runStore();
        store.addToInventory('grimy_food', 2);
        store.addToInventory('big_apple', 2);
        expect(stepOnGrimy(store)).toEqual(['dungeon.log.trap.grimy']);
        expect(counts(store)).toEqual({ grimy_food: 3, big_apple: 1 });
    });
});
