import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package comes from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { TurnEngine } from '../turn-system/turn-engine';
import { EntityGrid } from '../turn-system/entity-grid';
import { createEntityStats } from '../turn-system/entity-stats-factory';
import { DungeonTurnStore } from '../turn-system/dungeon-turn.store';
import type { DungeonEntity, EntityStatus } from '../turn-system/entity-types';
import { DungeonStateManager } from '../dungeon-state';
import { DungeonGenerator, floorHasHiddenStairs } from '../dungeon-generator/dungeon-generator';
import { BALANCE } from '../../../../shared/config/balance.config';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { POKE_MONEY_ITEM_ID } from '../../../../shared/config/item-registry';
import type { EggItemBinding } from '../../../../shared/lib/items/egg-item-binding';
import { floorBoostsOf } from '../../../../shared/lib/items/exclusive-floor-boosts';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * EX-6d's four kinds in play (doc 88 §8 EX-6). A REAL turn engine's bag hook
 * puts the item on the body, then the engine's own recovery clock
 * (`regenScale`) or a real floor entry (`pickupUp`) meets it, each against
 * the same body without it. The two floor kinds change real floors, built by
 * the real generator from the boosts the item gives a run.
 *
 * `EXCLUSIVE_ITEMS_VERIFIED` names this spec for Heal Pendant and Heal Dew
 * (`regenScale`), Merry Scarf (`pickupUp`), Lively Scarf (`hiddenStairsUp`)
 * and Kecleon Torc (`kecleonShopUp`).
 */

interface Body {
    species: string;
    items?: readonly string[];
    bindings?: readonly EggItemBinding[];
    /** An ally of this species beside the leader, holding `held`. */
    ally?: { species: string; held?: string | null };
    bagCap?: number;
}

function entity(id: string, species: string, isPlayer: boolean, x: number): DungeonEntity {
    return {
        id, speciesName: species, pokemonId: '0000', position: { x, y: 1 }, direction: 'right',
        stats: createEntityStats(species, 20), moves: ['Tackle'], isPlayer, isAlly: !isPlayer,
        heldItem: null, statuses: [] as EntityStatus[],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as unknown as DungeonEntity;
}

/** A team at the start of a floor, given the bag's exclusive items by a real turn engine. */
function team(body: Body) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(body.bagCap ?? 16);
    const state = new DungeonStateManager();
    const grid = new EntityGrid();
    const leader = entity('hero', body.species, true, 1);
    grid.add(leader);
    const ally = body.ally ? entity('ally', body.ally.species, false, 2) : undefined;
    if (ally) {
        ally.heldItem = body.ally!.held ?? null;
        grid.add(ally);
    }
    const engine = new TurnEngine(store, grid, { getTileAt: () => null } as never, leader as never, state);
    engine.setExclusiveBag({
        bindings: body.bindings ?? [],
        member: who => ({ rosterId: `${who.id}-roster` }),
    });
    for (const name of body.items ?? []) store.addToInventory(exclusiveItemId(name), 1);
    engine.syncExclusiveGrants();
    const inside = engine as unknown as { applyNaturalRegen(): void; applyFloorEntryPickup(): void };
    return { store, state, leader, ally, recover: () => inside.applyNaturalRegen(), enterFloor: () => inside.applyFloorEntryPickup() };
}

afterEach(() => resetGameplayRng());

describe('regenScale: natural recovery twice as fast', () => {
    const TURNS = BALANCE.naturalRegenEveryTurns * 4;

    /** HP back after `TURNS` clean turns, whatever the body did with them. */
    function recovered(body: Body): number {
        // The recovery clock draws nothing, with the item or without it.
        setGameplayRng(() => {
            throw new Error('natural recovery drew from the gameplay stream');
        });
        const { leader, recover } = team(body);
        leader.stats.hp = 1;
        for (let i = 0; i < TURNS; i++) recover();
        return leader.stats.hp - 1;
    }

    it('Heal Pendant: Skitty heals 8 HP in the turns it healed 4', () => {
        expect(recovered({ species: 'Skitty' })).toBe(4);
        expect(recovered({ species: 'Skitty', items: ['Heal Pendant'] })).toBe(8);
        expect(recovered({ species: 'Pikachu', items: ['Heal Pendant'] })).toBe(4);
    });

    it('Heal Dew: its own Mantyke heals at the same rate, on every turn that passes', () => {
        const bindings = [{ itemId: exclusiveItemId('Heal Dew'), rosterId: 'hero-roster' }];
        expect(recovered({ species: 'Mantyke', items: ['Heal Dew'], bindings })).toBe(8);
        // An egg item is nobody else's: a Mantyke that hatched without it.
        expect(recovered({ species: 'Mantyke', items: ['Heal Dew'] })).toBe(4);
    });

    it('does not lift what pauses recovery: a poisoned Skitty still heals nothing', () => {
        const { leader, recover } = team({ species: 'Skitty', items: ['Heal Pendant'] });
        leader.stats.hp = 1;
        leader.statuses = [{ type: 'poison', turnsLeft: -1 } as EntityStatus];
        for (let i = 0; i < TURNS; i++) recover();
        expect(leader.stats.hp).toBe(1);
    });
});

describe('pickupUp: Pickup with full hands', () => {
    const LOW = 0;
    const HIGH = 0.999;

    /** A floor entry with an Oran Berry two tiles off, every draw `roll`: how many draws, and where things went. */
    function enter(body: Omit<Body, 'species'>, roll: number, lay?: (state: DungeonStateManager) => void) {
        let draws = 0;
        const party = team({ species: 'Pikachu', ...body });
        if (lay) lay(party.state);
        else party.state.setItemAt(4, 1, 'oran_berry');
        setGameplayRng(() => {
            draws++;
            return roll;
        });
        party.enterFloor();
        return {
            draws,
            held: party.ally!.heldItem,
            bag: party.store.inventory().map(slot => slot.itemKey).filter(item => item !== 'merry_scarf'),
            floor: party.state.getItemLocations().map(item => item.itemKey),
        };
    }
    const FULL = { species: 'Zigzagoon', held: 'pecha_berry' };

    it('Merry Scarf: a Zigzagoon already holding something sometimes puts the nearest item in the bag', () => {
        expect(enter({ ally: FULL, items: ['Merry Scarf'] }, LOW)).toEqual({
            draws: 1, held: 'pecha_berry', bag: ['oran_berry'], floor: [],
        });
        expect(enter({ ally: FULL, items: ['Merry Scarf'] }, HIGH)).toEqual({
            draws: 1, held: 'pecha_berry', bag: [], floor: ['oran_berry'],
        });
    });

    it('without the item, or with empty hands, a floor entry is what it was and draws nothing', () => {
        expect(enter({ ally: FULL }, LOW)).toEqual({ draws: 0, held: 'pecha_berry', bag: [], floor: ['oran_berry'] });
        const empty = { species: 'Zigzagoon' };
        const found = { draws: 0, held: 'oran_berry', bag: [], floor: [] };
        expect(enter({ ally: empty }, LOW)).toEqual(found);
        expect(enter({ ally: empty, items: ['Merry Scarf'] }, LOW)).toEqual(found);
    });

    it('draws nothing with no room in the bag, or with nothing lying there it may take', () => {
        const noRoom = enter({ ally: FULL, items: ['Merry Scarf'], bagCap: 1 }, LOW);
        expect(noRoom).toMatchObject({ draws: 0, floor: ['oran_berry'] });
        const notOurs = enter({ ally: FULL, items: ['Merry Scarf'] }, LOW, state => {
            state.setItemAt(3, 1, POKE_MONEY_ITEM_ID);
            state.setItemAt(4, 1, 'oran_berry');
            state.getTileStateAt(4, 1)!.hasItem!.shopPrice = 100;
            state.setItemAt(5, 1, 'apple_red');
            state.getTileStateAt(5, 1)!.hasItem!.missionId = 'find-it';
        });
        expect(notOurs).toMatchObject({ draws: 0, bag: [] });
        expect(notOurs.floor).toHaveLength(3);
    });
});

describe('the floor kinds: Hidden Stairs and Kecleon Shops', () => {
    const SEEDS = Array.from({ length: 60 }, (_, i) => 1000 + i * 131);

    it('Lively Scarf: hidden staircases go up by EoS\'s fifth, and no floor loses one', () => {
        const natu = floorBoostsOf([exclusiveItemId('Lively Scarf')], ['Natu']);
        expect(natu).toEqual({ hiddenStairs: true });
        expect(floorBoostsOf([exclusiveItemId('Lively Scarf')], ['Pikachu'])).toEqual({});
        const seeds = Array.from({ length: 40_000 }, (_, i) => Math.imul(i, 2654435761) | 0);
        const plain = seeds.filter(seed => floorHasHiddenStairs(seed));
        const raised = new Set(seeds.filter(seed => floorHasHiddenStairs(seed, natu.hiddenStairs)));
        expect(plain.every(seed => raised.has(seed))).toBe(true);
        expect(raised.size / plain.length).toBeGreaterThan(1.1);
        expect(raised.size / plain.length).toBeLessThan(1.3);
    });

    it('Kecleon Torc: more floors have a shop, off the same roll, so nearly every floor is tile for tile what it was', () => {
        const boosts = floorBoostsOf([exclusiveItemId('Kecleon Torc')], ['Kecleon']);
        expect(boosts).toEqual({ kecleonShop: true });
        const build = (seed: number, kecleonShopBoost: boolean) => {
            const steps = DungeonGenerator.generateDungeonSync({
                storeAllSteps: false, seed, dungeonLevel: 20, kecleonShopBoost,
            }).generationSteps;
            const last = steps[steps.length - 1];
            return { shop: last.floor_generation_status.has_kecleon_shop, tiles: JSON.stringify(last.dungeon_data.list_tiles) };
        };
        let plainShops = 0;
        let raisedShops = 0;
        let same = 0;
        for (const seed of SEEDS) {
            const plain = build(seed, false);
            const raised = build(seed, boosts.kecleonShop === true);
            if (plain.shop) plainShops++;
            if (raised.shop) raisedShops++;
            if (plain.tiles === raised.tiles) same++;
        }
        expect(raisedShops).toBeGreaterThan(plainShops);
        expect(same).toBeGreaterThan(SEEDS.length * 0.9);
    });
});
