import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom — the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { DungeonTurnStore } from './dungeon-turn.store';
import type { DungeonEntity } from './entity-types';

/**
 * A Reviver Seed revive fills the leader's Belly (#5509, Explorers of Sky
 * parity). EoS's `ApplyDamage` sets `belly = max_belly` on the revive
 * (pret/pmd-sky `src/overlay_29_02308FBC.c`, the Reviver Seed branch).
 *
 * Before, `applyRevive` left the Belly alone, so a leader who starved to
 * 0 HP and was caught by `tryReviverIntercept` stood up at full HP on an
 * empty Belly and took starvation damage again on the next personal tick.
 *
 * Driven through the real personal tick (`processPersonalWorldPhase`, where
 * the Belly drains and starvation bites) over the real `DungeonTurnStore`.
 * The co-op halves (a teammate's seed refills, waking on a new floor does
 * not) are `co-op-revive.spec.ts`'s.
 */

interface Internal {
    processPersonalWorldPhase(): Promise<boolean>;
}

function makeLeader(): DungeonEntity {
    return {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down',
        stats: createEntityStats('Pikachu', 10),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        setConfusionRedirect: () => undefined,
        lockInput: () => undefined,
        warpTo: () => undefined,
    } as unknown as DungeonEntity;
}

function makeAlly(overrides: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id: 'ally-1',
        speciesName: 'Bulbasaur',
        pokemonId: '0001',
        position: { x: 2, y: 1 },
        direction: 'down',
        stats: createEntityStats('Bulbasaur', 10),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: true,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: vi.fn(),
        ...overrides,
    } as unknown as DungeonEntity;
}

describe('a Reviver Seed revive fills the Belly (Explorers of Sky)', () => {
    let store: InstanceType<typeof DungeonTurnStore>;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(8);
    });

    afterEach(() => TestBed.resetTestingModule());

    function build(bag: string[]) {
        for (const key of bag) store.addToInventory(key, 1);
        const grid = new EntityGrid();
        const leader = makeLeader();
        grid.add(leader);
        const engine = new TurnEngine(
            store as never,
            grid,
            { getTileAt: () => ({ type: 2, roomIndex: 0 }) } as never,
            leader as never,
            { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [] } as never,
        );
        const tick = () => (engine as unknown as Internal).processPersonalWorldPhase();
        return { engine, grid, leader, tick };
    }

    const keys = () => store.messages().map(m => m.key);

    for (const seed of ['reviver_seed', 'max_reviver_seed']) {
        it(`${seed}: a leader who starves to a faint gets up full, and the next tick takes no HP`, async () => {
            const { leader, tick } = build([seed]);
            store.depleteBelly(store.maxBelly());
            leader.stats.hp = 1;

            // Tick 1: the empty Belly takes the last HP and the seed catches it.
            expect(await tick()).toBe(true);
            expect(keys()).toContain('dungeon.log.belly.starving');
            expect(keys()).toContain('dungeon.log.item.revived');
            expect(store.inventory().some(i => i.itemKey === seed)).toBe(false);
            expect(leader.stats.hp).toBe(leader.stats.maxHp);
            expect(store.belly()).toBe(store.maxBelly());

            // Tick 2: a full Belly, so starvation does not bite again.
            const starvedBefore = keys().filter(k => k === 'dungeon.log.belly.starving').length;
            expect(await tick()).toBe(true);
            expect(leader.stats.hp).toBe(leader.stats.maxHp);
            expect(keys().filter(k => k === 'dungeon.log.belly.starving').length).toBe(starvedBefore);
            expect(store.belly()).toBeGreaterThan(0);
        });
    }

    it('fills to a raised max too (Well rested, a café meal), not a fixed 100', async () => {
        const { engine, leader } = build(['reviver_seed']);
        store.setMaxBelly(130);
        store.depleteBelly(store.belly());
        leader.stats.hp = 0;
        expect(engine.tryReviverIntercept(leader)).toBe(true);
        expect(store.belly()).toBe(130);
    });

    it('without a seed the leader stays down: no Belly appears from nowhere', async () => {
        const { engine, leader } = build([]);
        store.depleteBelly(store.belly());
        leader.stats.hp = 0;
        expect(engine.tryReviverIntercept(leader)).toBe(false);
        expect(store.belly()).toBe(0);
    });

    it('an ally revived by the bag seed (the prompt) leaves the team Belly alone', async () => {
        const { engine, grid } = build(['reviver_seed']);
        store.depleteBelly(store.belly() - 7);
        const ally = makeAlly();
        grid.add(ally);
        ally.stats.hp = 0;
        engine.onConfirmAllyRevive = async () => true;

        await engine.defeatEntity(ally);

        expect(ally.stats.hp).toBe(ally.stats.maxHp);
        expect(store.inventory().some(i => i.itemKey === 'reviver_seed')).toBe(false);
        expect(store.belly()).toBe(7);
    });

    it('an ally revived by its own held seed (Item Master) leaves the team Belly alone', async () => {
        const { engine, grid } = build([]);
        store.depleteBelly(store.belly() - 7);
        const ally = makeAlly({ heldItem: 'reviver_seed' });
        ally.stats = { ...ally.stats, iqSkills: ['Item Master'] };
        grid.add(ally);
        ally.stats.hp = 0;

        await engine.defeatEntity(ally);

        expect(ally.stats.hp).toBe(ally.stats.maxHp);
        expect(ally.heldItem).toBeNull();
        expect(store.belly()).toBe(7);
    });
});
