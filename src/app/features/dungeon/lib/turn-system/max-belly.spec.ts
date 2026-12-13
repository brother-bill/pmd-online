import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle cannot boot under
// jsdom: the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { describeItem, getItemDef, heldBellyDrainSteps, FLOOR_LOOT_POOL } from '../../../../shared/config/item-registry';
import { BURIED_LOOT_TABLE } from '../../../../shared/config/buried-loot.config';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { DungeonTurnStore } from './dungeon-turn.store';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { ItemUseHandler } from './item-use-handler';
import { bellyDrainScale, floorMaxBelly, linkedChainBellyCost } from './max-belly';
import { PPTracker } from './pp-tracker';
import { StatusEngine } from './status-engine';

/**
 * Bigger stomachs (owner 2026-12-06, the dec7 review): Explorers of Sky's
 * max-belly rules. An apple eaten with the belly FULL raises the run's max
 * belly (Apple +5, Big Apple +10, Huge Apple +10, Golden Apple +50), up to
 * `BALANCE.maxBellyCeiling`; the Huge and Golden Apples raise it however
 * full the belly was (#6317, EoS's 999 restore). The held Stamina Band is
 * one slow-down step on the leader's belly drain. Nothing here is permanent:
 * the run store starts every run at its base again.
 *
 * The engine's half (the raise kept on later floors, the drain) is in
 * `rested-belly.spec.ts` and `world-phase-scope.spec.ts`.
 */

const RAISE_LINE = 'dungeon.log.item.max-belly-raised';

function freshStore(): InstanceType<typeof DungeonTurnStore> {
    TestBed.resetTestingModule();
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    return store;
}

function eater(): DungeonEntity {
    return {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 5, y: 5 },
        direction: 'right',
        stats: createEntityStats('Pikachu', 10),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        isBoss: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as unknown as DungeonEntity;
}

/** The real handler over the real run store, the bag holding `items`. */
function eat(store: InstanceType<typeof DungeonTurnStore>, itemKey: string) {
    store.addToInventory(itemKey, 1);
    const handler = new ItemUseHandler(store, new PPTracker(), new StatusEngine(() => 0.99), {
        getTileStateAt: () => undefined,
        setItemAt: () => undefined,
    });
    const logged: LogLine[] = [];
    const context = {
        addMessage: (key: string | LogLine, params?: LogParams) => void logged.push(toLogLine(key, params)),
        getEntityAt: () => undefined,
        isWalkable: () => true,
        getAllAllies: () => [],
        getAllEnemies: () => [],
        isMpPuppet: () => false,
    } as unknown as TurnEngineContext;
    return {
        used: handler.useItem(itemKey, eater(), context),
        raiseLines: () => logged.filter(line => line.key === RAISE_LINE),
    };
}

describe('the items', () => {
    it.each([
        ['apple_red', 5],
        ['big_apple', 10],
        ['huge_apple', 10],
        ['golden_apple', 50],
    ])('%s raises max belly by %i when eaten full', (id, raise) => {
        const def = getItemDef(id)!;
        expect(def.category).toBe('food');
        expect(def.effect).toMatchObject({ kind: 'heal-belly', maxBellyRaise: raise });
    });

    it('only the Huge and Golden Apples raise however full the belly was (EoS: a 999 restore)', () => {
        const always = ['apple_red', 'big_apple', 'huge_apple', 'golden_apple'].filter(
            id => (getItemDef(id)!.effect as { raisesAlways?: boolean }).raisesAlways === true,
        );
        expect(always).toEqual(['huge_apple', 'golden_apple']);
    });

    it('the Huge and Golden Apples fill any belly there is, and no other food raises', () => {
        expect(getItemDef('huge_apple')!.effect).toMatchObject({ amount: BALANCE.maxBellyCeiling });
        expect(getItemDef('golden_apple')!.effect).toMatchObject({ amount: BALANCE.maxBellyCeiling });
        for (const id of ['grimy_food', 'meal_box', 'rainbow_gummi', 'fire_gummi']) {
            expect(getItemDef(id)!.effect, id).not.toHaveProperty('maxBellyRaise');
        }
    });

    it('the new three are finds, never stock: floor loot or a wall, no shop weight', () => {
        for (const id of ['huge_apple', 'golden_apple', 'stamina_band']) {
            expect(getItemDef(id)!.shopWeight, id).toBe(0);
        }
        // Weight 1 each: `poolResolution` entries in the neutral beginner pool.
        expect(FLOOR_LOOT_POOL.filter(id => id === 'huge_apple')).toHaveLength(BALANCE.floorLoot.poolResolution);
        expect(FLOOR_LOOT_POOL.filter(id => id === 'stamina_band')).toHaveLength(BALANCE.floorLoot.poolResolution);
        expect(FLOOR_LOOT_POOL).not.toContain('golden_apple');
        expect(BURIED_LOOT_TABLE.at(-1)).toEqual({ itemId: 'golden_apple', weight: 1 });
    });

    it('the Stamina Band is a held item whose only effect is the drain', () => {
        const def = getItemDef('stamina_band')!;
        expect(def.category).toBe('held');
        expect(def.held).toEqual({ bellyDrainSteps: BALANCE.staminaBandBellyDrainSteps });
        expect(heldBellyDrainSteps('stamina_band')).toBe(-1);
        expect(heldBellyDrainSteps('power_band')).toBe(0);
        expect(heldBellyDrainSteps(null)).toBe(0);
        expect(heldBellyDrainSteps('no_such_item')).toBe(0);
    });

    it('says so in the Info text', () => {
        expect(describeItem('apple_red')).toBe(
            'Restores 50 belly. Eaten with a full belly, it raises max belly by 5 for the rest of the expedition (up to 200).',
        );
        expect(describeItem('huge_apple')).toBe(
            'Restores 200 belly. It also raises max belly by 10 for the rest of the expedition (up to 200).',
        );
        expect(describeItem('stamina_band')).toBe('Give it to a team member to carry. Held: the leader holding it gets hungry more slowly.');
    });
});

describe('floorMaxBelly', () => {
    it('adds the raise to the base, up to the ceiling', () => {
        expect(floorMaxBelly(100, 0)).toBe(100);
        expect(floorMaxBelly(100, 15)).toBe(115);
        expect(floorMaxBelly(110, 150)).toBe(BALANCE.maxBellyCeiling);
    });

    it('never lowers a base already at or above the ceiling, and ignores a negative raise', () => {
        expect(floorMaxBelly(210, 50)).toBe(210);
        expect(floorMaxBelly(100, -5)).toBe(100);
    });
});

/**
 * Explorers of Sky's drain index (#6317, `docs/audit/belly-costs.md`):
 * pret/pmd-sky's `ov10_022C4FC4`, read at 10 plus the summed steps, and the
 * link extra `ov10_022C4A5C`. Every row here is a number from the audit.
 */
describe('bellyDrainScale: the step table', () => {
    it('is EoS\'s table, whole, with no modifier at x1', () => {
        expect(BALANCE.bellyDrainStepScales).toEqual([
            0, 0, 0, 0, 0, 0, 0.1, 0.25, 0.5, 0.75, 1, 2, 4, 8, 16, 32, 64, 128, 128, 128,
        ]);
        expect(bellyDrainScale(0)).toBe(1);
    });

    it('one slow-down is x0.75, two x0.5, three x0.25: steps, never a product', () => {
        expect(bellyDrainScale(-1)).toBe(0.75);
        expect(bellyDrainScale(-2)).toBe(0.5);
        expect(bellyDrainScale(-3)).toBe(0.25);
    });

    it('Gluttony is one step up, and cancels one slow-down', () => {
        expect(bellyDrainScale(BALANCE.abilities.gluttonyBellyDrainSteps)).toBe(2);
        expect(bellyDrainScale(BALANCE.abilities.gluttonyBellyDrainSteps + BALANCE.energySaverBellyDrainSteps)).toBe(1);
        expect(bellyDrainScale(BALANCE.abilities.gluttonyBellyDrainSteps - 2)).toBe(0.75);
    });

    it('clamps to the table at both ends, and reads a bad step as none', () => {
        expect(bellyDrainScale(-10)).toBe(0);
        expect(bellyDrainScale(-99)).toBe(0);
        expect(bellyDrainScale(99)).toBe(128);
        expect(bellyDrainScale(Number.NaN)).toBe(1);
    });

    it('every slow-down is one step down and Gluttony one up', () => {
        expect(BALANCE.energySaverBellyDrainSteps).toBe(-1);
        expect(BALANCE.staminaBandBellyDrainSteps).toBe(-1);
        expect(BALANCE.cafeMeal.buffs.hearty.bellyDrainSteps).toBe(-1);
        expect(BALANCE.abilities.gluttonyBellyDrainSteps).toBe(1);
    });
});

describe('linkedChainBellyCost', () => {
    it('is +1, +2, +4 for a chain of 2, 3, 4 cast moves, and nothing for one', () => {
        expect([0, 1, 2, 3, 4].map(linkedChainBellyCost)).toEqual([0, 0, 1, 2, 4]);
    });

    it('caps a longer count at the last row and reads a bad count as none', () => {
        expect(linkedChainBellyCost(6)).toBe(4);
        expect(linkedChainBellyCost(-1)).toBe(0);
        expect(linkedChainBellyCost(Number.NaN)).toBe(0);
    });
});

describe('the run store', () => {
    it('raiseMaxBelly grows the max, fills the belly to it, and remembers the raise', () => {
        const store = freshStore();
        expect(store.raiseMaxBelly(5)).toBe(5);
        expect(store.maxBelly()).toBe(105);
        expect(store.belly()).toBe(105);
        expect(store.maxBellyRaise()).toBe(5);
    });

    it('stops at BALANCE.maxBellyCeiling and says how much it granted', () => {
        const store = freshStore();
        store.setMaxBelly(190);
        expect(store.raiseMaxBelly(50)).toBe(10);
        expect(store.maxBelly()).toBe(BALANCE.maxBellyCeiling);
        expect(store.raiseMaxBelly(5)).toBe(0);
        expect(store.maxBellyRaise()).toBe(10);
    });

    it('a new run starts with no raise: nothing is permanent', () => {
        const store = freshStore();
        store.raiseMaxBelly(50);
        store.startDungeon();
        expect(store.maxBellyRaise()).toBe(0);
        expect(store.maxBelly()).toBe(100);
    });

    it('restoreMaxBellyRaise takes a parked raise, and a bad one as none', () => {
        const store = freshStore();
        store.restoreMaxBellyRaise(25);
        expect(store.maxBellyRaise()).toBe(25);
        store.restoreMaxBellyRaise(Number.NaN);
        expect(store.maxBellyRaise()).toBe(0);
        store.restoreMaxBellyRaise(-3);
        expect(store.maxBellyRaise()).toBe(0);
    });
});

describe('eating from the bag', () => {
    it('an Apple on a full belly raises max belly by 5 and says so', async () => {
        const store = freshStore();
        const meal = eat(store, 'apple_red');
        expect(await meal.used).toBe(true);
        expect(store.maxBelly()).toBe(105);
        expect(store.belly()).toBe(105);
        expect(meal.raiseLines().map(line => line.params)).toEqual([{ amount: 5 }]);
    });

    it('an Apple on a belly that is not full only fills it', async () => {
        const store = freshStore();
        store.depleteBelly(1);
        const meal = eat(store, 'apple_red');
        await meal.used;
        expect(store.belly()).toBe(100);
        expect(store.maxBelly()).toBe(100);
        expect(meal.raiseLines()).toEqual([]);
    });

    it('a Golden Apple on a full belly raises it by 50, and the raises add up', async () => {
        const store = freshStore();
        await eat(store, 'golden_apple').used;
        await eat(store, 'big_apple').used;
        expect(store.maxBelly()).toBe(160);
        expect(store.maxBellyRaise()).toBe(60);
    });

    it('at the ceiling it raises nothing and says nothing', async () => {
        const store = freshStore();
        store.setMaxBelly(BALANCE.maxBellyCeiling);
        store.restoreBelly(BALANCE.maxBellyCeiling);
        const meal = eat(store, 'golden_apple');
        await meal.used;
        expect(store.maxBelly()).toBe(BALANCE.maxBellyCeiling);
        expect(meal.raiseLines()).toEqual([]);
    });

    it('a Huge Apple on a hungry belly still raises max belly, and leaves it full at the new max', async () => {
        const store = freshStore();
        store.depleteBelly(60);
        const meal = eat(store, 'huge_apple');
        expect(await meal.used).toBe(true);
        expect(store.maxBelly()).toBe(110);
        expect(store.belly()).toBe(110);
        expect(store.maxBellyRaise()).toBe(10);
        expect(meal.raiseLines().map(line => line.params)).toEqual([{ amount: 10 }]);
    });

    it('a Golden Apple on an empty belly raises by 50', async () => {
        const store = freshStore();
        store.depleteBelly(100);
        await eat(store, 'golden_apple').used;
        expect(store.maxBelly()).toBe(150);
        expect(store.belly()).toBe(150);
    });

    it('a Big Apple on a belly that is not full still only fills it', async () => {
        const store = freshStore();
        store.depleteBelly(5);
        const meal = eat(store, 'big_apple');
        await meal.used;
        expect(store.maxBelly()).toBe(100);
        expect(meal.raiseLines()).toEqual([]);
    });

    it('a Gummi on a full belly raises nothing', async () => {
        const store = freshStore();
        const meal = eat(store, 'rainbow_gummi');
        await meal.used;
        expect(store.maxBelly()).toBe(100);
        expect(meal.raiseLines()).toEqual([]);
    });
});
