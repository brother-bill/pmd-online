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
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';

/**
 * Luminous Orb (doc 06 §2, doc 30 §1.3) — the lamp half of the darkness
 * feature, driven through the REAL store because the orb's whole job is to
 * make two other systems (the mask over the field, the minimap's memory)
 * agree that this floor is lit.
 *
 * A 6×4 floor: a ring of wall around a 4×2 patch of ground. Tiny, and it is
 * the WALLS that matter — the minimap is a glass overlay that draws explored
 * walls and nothing else, so an orb that reveals only the walkable tiles
 * reveals a map that then draws nothing.
 */
const WALL = 0;
const GROUND = 1;

function makeTerrain(): number[][] {
    const terrain: number[][] = [];
    for (let x = 0; x < 6; x++) {
        terrain[x] = [];
        for (let y = 0; y < 4; y++) {
            terrain[x][y] = x === 0 || y === 0 || x === 5 || y === 3 ? WALL : GROUND;
        }
    }
    return terrain;
}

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

describe('Luminous Orb (doc 30 §1.3)', () => {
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
        store.setTerrainData(makeTerrain());
        handler = new ItemUseHandler(store);
        messages = [];
        context = makeContext(messages);
    });

    it('is a floor-loot orb that reveals the map', () => {
        const def = getItemDef('luminous_orb');
        expect(def).toBeDefined();
        expect(def!.category).toBe('orb');
        expect(def!.effect).toEqual({ kind: 'room-effect', effect: 'reveal-map' });
    });

    it('reveals WALLS too — the minimap draws nothing else', async () => {
        store.addToInventory('luminous_orb', 1);
        await handler.useItem('luminous_orb', makeEntity(), context);

        const explored = new Set(store.exploredTiles());
        expect(explored.has('0,0')).toBe(true); // corner wall
        expect(explored.has('3,2')).toBe(true); // ground
        expect(explored.size).toBe(6 * 4);
    });

    it('lifts a dark floor and says so', async () => {
        store.setFloorDarkness('dark');
        store.addToInventory('luminous_orb', 1);

        expect(store.floorLit()).toBe(false);
        await handler.useItem('luminous_orb', makeEntity(), context);

        expect(store.floorLit()).toBe(true);
        expect(messages.join(' | ')).toContain('darkness lifted');
    });

    it('does not claim to lift darkness on a floor that has none', async () => {
        store.addToInventory('luminous_orb', 1);
        await handler.useItem('luminous_orb', makeEntity(), context);

        expect(store.floorLit()).toBe(false);
        // The map is still revealed — that half is not conditional.
        expect(messages.join(' | ')).toContain('revealed');
        expect(messages.join(' | ')).not.toContain('darkness');
    });

    it("the light does not travel down the stairs", async () => {
        store.setFloorDarkness('dark');
        store.addToInventory('luminous_orb', 1);
        await handler.useItem('luminous_orb', makeEntity(), context);
        expect(store.floorLit()).toBe(true);

        // The next floor declares its own darkness on build; until it does,
        // the reset must not leave the previous floor's lamp burning.
        store.resetForNewFloor();
        expect(store.floorLit()).toBe(false);
        expect(store.floorDarkness()).toBe('none');
        expect(store.exploredTiles()).toEqual([]);
    });

    it('setFloorDarkness re-arms the darkness on a floor that was lit', () => {
        store.setFloorDarkness('dark');
        expect(store.lightFloor()).toBe(true);
        expect(store.lightFloor()).toBe(false); // already lit — nothing to do
        store.setFloorDarkness('dim');
        expect(store.floorLit()).toBe(false);
    });
});
