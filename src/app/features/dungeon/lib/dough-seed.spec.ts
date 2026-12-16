import { vi } from 'vitest';

// The lookalike effect reaches EventBus, which wraps a Phaser EventEmitter:
// the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DungeonGenerator } from './dungeon-generator/dungeon-generator';
import { DungeonStateManager } from './dungeon-state';
import {
    DOUGH_SEED_DEAD_DUNGEONS,
    doughSeedWorksIn,
    isDoughSeed,
    layBonusWonderTile,
    layDoughSeedPiles,
} from './floor-dressing';
import { runLookalikeEffect } from './turn-system/lookalike-effects';
import { createEntityStats } from './turn-system/entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './turn-system/entity-types';
import { DungeonRunService } from '../services/dungeon-run.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { POKE_MONEY_ITEM_ID, getItemDef, type LookalikeEffect } from '../../../shared/config/item-registry';
import { LOOKALIKE_LOG } from '../../../shared/config/lookalike-log.config';
import { getDungeonById, getDungeonByIndex } from '../../../shared/config/dungeon-registry';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';
import { gameplayRng, gameplaySeedForFloor, seedGameplayRng } from '../../../shared/lib/util/rng';
import type { GridPosition } from '../../../shared/types/grid';
import type { Tile } from '../../../shared/lib/floor-generator';

/**
 * The Dough Seed (doc 06 §3.12, #6643): eaten, the NEXT floor has extra Poké
 * piles; in an Aegis Cave it does nothing. The run holds the flag
 * (`DungeonRunService.armDoughSeed` / `takeDoughSeed`), the effect arms it
 * through `context.eatDoughSeed`, and the floor lays the piles
 * (`layDoughSeedPiles`) on a stream of their own off the floor seed, so
 * every peer that builds the floor from one seed lays the same piles.
 */

interface Floor {
    tiles: Tile[][];
    state: DungeonStateManager;
    spawn: GridPosition;
}

/** A real generated floor, built the scene's way up to the dressing. */
function buildFloor(floorSeed: number): Floor {
    const generated = DungeonGenerator.generateReachableFloor({ storeAllSteps: false, seed: floorSeed });
    const step = generated.result.generationSteps[generated.result.generationSteps.length - 1];
    const tiles = step.dungeon_data.list_tiles;
    const info = step.dungeon_generation_info;
    seedGameplayRng(gameplaySeedForFloor(floorSeed));
    const state = new DungeonStateManager();
    state.setMoneyLevel(10, 2);
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    const spawn = { x: info.player_spawn_x, y: info.player_spawn_y };
    layBonusWonderTile(tiles, state, floorSeed, spawn);
    return { tiles, state, spawn };
}

/** Every Poké pile on the floor, sorted, worth and all. */
function pokePiles(state: DungeonStateManager) {
    return state
        .getItemLocations()
        .filter(loc => loc.itemKey === POKE_MONEY_ITEM_ID)
        .map(({ x, y, count }) => ({ x, y, count }))
        .sort((a, b) => a.x - b.x || a.y - b.y);
}

const FLOOR_SEED = 0x5eed_d0;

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
    } as unknown as DungeonEntity;
}

/** Eat a Dough Seed through the real effect, its hook wired to `run` as the scene wires it. */
function eatDough(run: DungeonRunService, floor: number): string[] {
    const def = getItemDef('dough_seed')!;
    const keys: string[] = [];
    const context = {
        addMessage: (key: string) => keys.push(key),
        eatDoughSeed: () => run.armDoughSeed(floor),
    } as unknown as TurnEngineContext;
    const body = eater();
    const spent = runLookalikeEffect(def.effect as LookalikeEffect, def, body, body, context, {
        store: { restoreBelly: () => 0, raiseMaxBelly: () => 0 },
    });
    expect(spent).toBe(true);
    return keys;
}

function service(): DungeonRunService {
    TestBed.configureTestingModule({});
    return TestBed.inject(DungeonRunService);
}

describe('Dough Seed: the piles land on the floor after it is eaten, and only there', () => {
    it('is spent by the next floor built, never by a rebuild of the floor it was eaten on', () => {
        const run = service();
        run.startRun(getDungeonByIndex(1)!); // Tiny Woods
        expect(eatDough(run, 1)).toEqual([LOOKALIKE_LOG.dough.eaten]);
        expect(run.takeDoughSeed(1)).toBe(false);
        expect(run.takeDoughSeed(2)).toBe(true);
        // Once: the floor after that is an ordinary floor again.
        expect(run.takeDoughSeed(2)).toBe(false);
        expect(run.takeDoughSeed(3)).toBe(false);
    });

    it('a floor with no seed eaten takes nothing', () => {
        const run = service();
        run.startRun(getDungeonByIndex(1)!);
        expect(run.takeDoughSeed(2)).toBe(false);
    });

    it('does not outlive its run, nor ride a resume', () => {
        const run = service();
        run.startRun(getDungeonByIndex(1)!);
        expect(run.armDoughSeed(1)).toBe(true);
        run.endRun();
        run.startRun(getDungeonByIndex(1)!);
        expect(run.takeDoughSeed(2)).toBe(false);
    });

    it('lays BALANCE.doughSeedPiles more Poké piles, on tiles that held nothing, and moves nothing else', () => {
        const plain = buildFloor(FLOOR_SEED);
        const dough = buildFloor(FLOOR_SEED);
        const before = dough.state.getItemLocations();
        const laid = layDoughSeedPiles(dough.tiles, dough.state, FLOOR_SEED, dough.spawn);
        expect(BALANCE.doughSeedPiles).toBeGreaterThan(0);
        expect(laid).toHaveLength(BALANCE.doughSeedPiles);
        expect(pokePiles(dough.state)).toHaveLength(pokePiles(plain.state).length + laid.length);
        // Everything the floor already held is where it was.
        expect(dough.state.getItemLocations().filter(loc => !laid.some(at => at.x === loc.x && at.y === loc.y)))
            .toEqual(before);
        for (const at of laid) {
            expect(before.some(loc => loc.x === at.x && loc.y === at.y)).toBe(false);
            expect(at).not.toEqual(dough.spawn);
            expect(dough.state.getTileStateAt(at.x, at.y)?.hasTrap).toBeUndefined();
            expect(dough.state.getTileStateAt(at.x, at.y)?.hasStairs).toBeUndefined();
            const pile = dough.state.getTileStateAt(at.x, at.y)!.hasItem!;
            expect(pile.itemKey).toBe(POKE_MONEY_ITEM_ID);
            expect(pile.count).toBeGreaterThanOrEqual(BALANCE.moneyPileMin);
        }
        expect(new Set(laid.map(at => `${at.x},${at.y}`)).size).toBe(laid.length);
    });

    it('spends no gameplay draw', () => {
        const floor = buildFloor(FLOOR_SEED);
        seedGameplayRng(1234);
        layDoughSeedPiles(floor.tiles, floor.state, FLOOR_SEED, floor.spawn);
        const after = gameplayRng();
        seedGameplayRng(1234);
        expect(gameplayRng()).toBe(after);
    });
});

describe('Dough Seed: nothing in an Aegis Cave', () => {
    it.each([...DOUGH_SEED_DEAD_DUNGEONS])('%s: eaten for nothing, and the next floor lays no piles', id => {
        const def = getDungeonById(id);
        expect(def, id).toBeDefined();
        expect(doughSeedWorksIn(id)).toBe(false);
        const run = service();
        run.startRun(def!);
        expect(eatDough(run, 1)).toEqual([LOOKALIKE_LOG.dough.aegis]);
        expect(run.takeDoughSeed(2)).toBe(false);
        // A teammate's seed (its `itemUsed`) arms nothing either.
        expect(run.armDoughSeed(1)).toBe(false);
        expect(run.takeDoughSeed(2)).toBe(false);
    });

    it('works anywhere else, and in a run with no registry dungeon', () => {
        expect(doughSeedWorksIn('tiny-woods')).toBe(true);
        expect(doughSeedWorksIn(null)).toBe(true);
        expect(doughSeedWorksIn(undefined)).toBe(true);
    });
});

describe('Dough Seed: a party lays the same piles on every screen', () => {
    it('two peers building the floor from one seed lay the same piles, worth the same', () => {
        const a = buildFloor(FLOOR_SEED);
        const b = buildFloor(FLOOR_SEED);
        // The two clients have spent different numbers of gameplay rolls by
        // now (a rejoin, a rebuilt floor): the piles must not care.
        for (let i = 0; i < 17; i++) gameplayRng();
        const laidA = layDoughSeedPiles(a.tiles, a.state, FLOOR_SEED, a.spawn);
        seedGameplayRng(99);
        const laidB = layDoughSeedPiles(b.tiles, b.state, FLOOR_SEED, b.spawn);
        expect(laidB).toEqual(laidA);
        expect(pokePiles(b.state)).toEqual(pokePiles(a.state));
    });

    it('a teammate\'s itemUsed is read as a Dough Seed by its item alone, and no other item is', () => {
        expect(isDoughSeed('dough_seed')).toBe(true);
        // Its counterpart, the other lookalikes, an ordinary seed, nothing.
        for (const key of ['doom_seed', 'oren_berry', 'via_seed', 'plain_seed', 'oran_berry', 'no_such_item']) {
            expect(isDoughSeed(key), key).toBe(false);
        }
    });

    it('a teammate who ate one arms our run for the same next floor', () => {
        const eaterRun = service();
        eaterRun.startRun(getDungeonByIndex(1)!);
        const mate = TestBed.runInInjectionContext(() => new DungeonRunService());
        mate.startRun(getDungeonByIndex(1)!);
        eatDough(eaterRun, 3);
        // What `renderUsedItem` does with the eater's `itemUsed`.
        expect(mate.armDoughSeed(3)).toBe(true);
        expect([eaterRun.takeDoughSeed(4), mate.takeDoughSeed(4)]).toEqual([true, true]);
    });

    it('another seed lays other piles', () => {
        const a = buildFloor(FLOOR_SEED);
        const b = buildFloor(FLOOR_SEED + 1);
        expect(layDoughSeedPiles(b.tiles, b.state, FLOOR_SEED + 1, b.spawn))
            .not.toEqual(layDoughSeedPiles(a.tiles, a.state, FLOOR_SEED, a.spawn));
    });
});

describe('Dough Seed: a foe it is thrown at eats it for nothing', () => {
    it('arms nothing', () => {
        const run = service();
        run.startRun(getDungeonByIndex(1)!);
        const def = getItemDef('dough_seed')!;
        const keys: string[] = [];
        const foe = { ...eater(), id: 'enemy-1', isPlayer: false } as DungeonEntity;
        const context = {
            addMessage: (key: string) => keys.push(key),
            eatDoughSeed: () => run.armDoughSeed(1),
        } as unknown as TurnEngineContext;
        runLookalikeEffect(def.effect as LookalikeEffect, def, eater(), foe, context, {
            store: { restoreBelly: () => 0, raiseMaxBelly: () => 0 },
        });
        expect(keys).toEqual([LOOKALIKE_LOG.nothingFor]);
        expect(run.takeDoughSeed(2)).toBe(false);
    });
});
