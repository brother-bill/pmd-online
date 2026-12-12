import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TerrainType, type Tile } from '../../../../shared/lib/floor-generator';
import { POKE_MONEY_ITEM_ID } from '../../../../shared/config/item-registry';
import { dtefAtlasFrames, fakeTileScene, tilesFromRows } from '../../../../../testing/dungeon-tile-scene.fake';
import {
    applyEvent,
    brokenWallLedger,
    floorItemLedger,
    initialFloorState,
    isWallBroken,
    upsertPeer,
} from '../../../multiplayer/lib/floor-state';
import type { FloorSimState } from '../../../multiplayer/lib/floor-state';
import type { FloorEvent, GridPos } from '../../../multiplayer/lib/protocol';
import { SimpleDungeonRenderer } from '../dungeon-renderer/simple-dungeon-renderer';
import { DungeonStateManager } from '../dungeon-state';
import { DungeonTurnStore } from '../turn-system/dungeon-turn.store';
import { EntityGrid } from '../turn-system/entity-grid';
import { createEntityStats } from '../turn-system/entity-stats-factory';
import { TurnEngine } from '../turn-system/turn-engine';
import { applyPartyWallBreak, applyWallBreak } from './apply-wall-break';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * A broken wall replayed across a party (`wallBroken`, Absolute Mover).
 *
 * Every client builds the same floor from the run seed, so a wall the party
 * breaks is the only difference it has to agree on, and it has to agree in
 * four places at once: the generator's tiles, the renderer's DTEF indices
 * (and the data manager the turn engine and the AI read walkability from),
 * the store's terrain, and the items: the buried item comes out onto the
 * ground when the wall goes. This drives each peer the way the dungeon scene
 * does (its own break through the engine's path, a teammate's through the
 * ordered event, a late joiner's through the snapshot's list) and asserts
 * they end on the same floor, cell for cell.
 *
 * Here and not in multiplayer/ because the subject is the dungeon's half
 * and `pmd/feature-order` lets dungeon import multiplayer, not the reverse.
 * The service half (the intent, its re-send, the callbacks) is
 * floor-wall-break-sync.spec.ts.
 */

/** A corridor over a row of rock over a room. */
const MAP = [
    '##########',
    '#........#',
    '##########',
    '#rrrrrrrr#',
    '##########',
];

const A = 'aaa-host';
const B = 'bbb-guest';
const C = 'ccc-late';

const BERRY: GridPos = { x: 3, y: 2 };
const PILE: GridPos = { x: 4, y: 2 };
const APPLE: GridPos = { x: 6, y: 2 };
const STILL_BURIED: GridPos = { x: 8, y: 2 };
const BARE: GridPos = { x: 2, y: 2 };

interface Peer {
    id: string;
    tiles: Tile[][];
    renderer: SimpleDungeonRenderer;
    store: DungeonTurnStore;
    items: DungeonStateManager;
    /** The last DTEF index the renderer recorded for each cell. */
    dtef: Map<string, number>;
    shared: FloorSimState;
}

function peer(id: string): Peer {
    const tiles = tilesFromRows(MAP);
    const fake = fakeTileScene('atlas', dtefAtlasFrames());
    const renderer = new SimpleDungeonRenderer(fake.scene, tiles.length, tiles[0].length, 'test', 'atlas');
    const dtef = new Map<string, number>();
    const manager = renderer.getDataManager();
    const setTileAt = manager.setTileAt.bind(manager);
    vi.spyOn(manager, 'setTileAt').mockImplementation((x, y, data, tileIndex) => {
        dtef.set(`${x},${y}`, tileIndex ?? -1);
        setTileAt(x, y, data, tileIndex);
    });
    renderer.renderTiles(tiles);
    const store = TestBed.runInInjectionContext(() => new DungeonTurnStore());
    store.setTerrainData(tiles.map(column => column.map(tile => tile.terrain_flags.terrain_type)));
    const items = new DungeonStateManager();
    items.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    // The floor's seeded burial, identical on every client.
    items.restoreBuriedItem(BERRY.x, BERRY.y, { itemKey: 'oran_berry', count: 1 });
    items.restoreBuriedItem(PILE.x, PILE.y, { itemKey: POKE_MONEY_ITEM_ID, count: 120 });
    items.restoreBuriedItem(APPLE.x, APPLE.y, { itemKey: 'apple', count: 1 });
    items.restoreBuriedItem(STILL_BURIED.x, STILL_BURIED.y, { itemKey: 'big_apple', count: 1 });
    let shared = initialFloorState(1, A);
    for (const [i, who] of [A, B, C].entries()) shared = upsertPeer(shared, who, { x: 1 + i, y: 1 }, 0xff);
    return { id, tiles, renderer, store, items, dtef, shared };
}

/** Our own leader's step onto the wall: `TurnEngine.breakWallUnder`, then the scene's `breakWallAt`. */
function breakOwnWall(p: Peer, at: GridPos): void {
    p.items.digOutBuriedItem(at.x, at.y);
    applyWallBreak({ tiles: p.tiles, renderer: p.renderer, store: p.store }, at);
}

/** The scene's `openPartyWalls`. */
function openPartyWalls(p: Peer, walls: readonly GridPos[]): void {
    for (const at of walls) {
        applyPartyWallBreak({ tiles: p.tiles, renderer: p.renderer, store: p.store, items: p.items }, at);
    }
}

/**
 * One ordered event, as `FloorSyncService.applyIncoming` and the scene's
 * callbacks handle it: `onWallBroken` when the reducer opened the wall, and
 * a teammate's claim retiring the tile (`retireClaimedTile`, which takes a
 * buried item out of the rock when no floor item lies there).
 */
function replay(p: Peer, event: FloorEvent): void {
    const before = p.shared;
    p.shared = applyEvent(before, event);
    const body = event.body;
    if (body.kind === 'wallBroken' && !isWallBroken(before, body.at) && isWallBroken(p.shared, body.at)) {
        openPartyWalls(p, [body.at]);
    }
    if ((body.kind === 'itemClaimed' && body.peerId !== p.id) || body.kind === 'itemClaimRejected') {
        p.items.retireClaimedItem(body.at.x, body.at.y);
    }
}

/**
 * A cold joiner's adoption, in `adoptSnapshot`'s order: the item ledger
 * (`reconcileFloorItems`: a claimed tile loses its item, buried or not),
 * then the broken walls (`onFloorWallsSynced`).
 */
function adopt(p: Peer, snapshot: FloorSimState): void {
    p.shared = structuredClone(snapshot);
    for (const { at, item } of floorItemLedger(p.shared)) {
        if (item.by !== undefined) p.items.retireClaimedItem(at.x, at.y);
    }
    openPartyWalls(p, brokenWallLedger(p.shared));
}

function claimed(seq: number, by: string, at: GridPos, itemKey: string): FloorEvent {
    return { seq, floor: 1, body: { kind: 'itemClaimed', peerId: by, at, itemKey, instanceId: `i${seq}` } };
}

function broken(seq: number, by: string, at: GridPos): FloorEvent {
    return { seq, floor: 1, body: { kind: 'wallBroken', at, by } };
}

/** Everything a peer's floor says, in comparable form. */
function floorOf(p: Peer) {
    const manager = p.renderer.getDataManager();
    const cells: Record<string, unknown> = {};
    for (let x = 0; x < p.tiles.length; x++) {
        for (let y = 0; y < p.tiles[0].length; y++) {
            cells[`${x},${y}`] = {
                terrain: p.tiles[x][y].terrain_flags.terrain_type,
                room: p.tiles[x][y].room_index,
                dtef: p.dtef.get(`${x},${y}`),
                data: manager.getTileAt(x, y),
            };
        }
    }
    return {
        cells,
        store: p.store.terrainData(),
        buried: p.items.getBuriedItemLocations(),
        items: p.items.getItemLocations(),
        brokenWalls: p.shared.brokenWalls,
    };
}

/** A floor rendered from scratch off the same tiles: what the retiles must add up to. */
function renderedFresh(tiles: Tile[][]): Map<string, number> {
    const fake = fakeTileScene('atlas', dtefAtlasFrames());
    const renderer = new SimpleDungeonRenderer(fake.scene, tiles.length, tiles[0].length, 'test', 'atlas');
    const dtef = new Map<string, number>();
    const manager = renderer.getDataManager();
    vi.spyOn(manager, 'setTileAt').mockImplementation((x, y, _data, tileIndex) => {
        dtef.set(`${x},${y}`, tileIndex ?? -1);
    });
    renderer.renderTiles(structuredClone(tiles));
    return dtef;
}

describe('a broken wall, replayed across the party', () => {
    beforeEach(() => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
    });

    it('the breaker, a teammate and a late joiner end on the same floor', () => {
        const [a, b, c] = [peer(A), peer(B), peer(C)];

        // A breaks BERRY and picks the berry up off the ground at the step;
        // B breaks PILE and APPLE, and its bag takes the money but is too
        // full for the apple, which stays on the ground where it came out.
        breakOwnWall(a, BERRY);
        a.items.pickUpItem(BERRY.x, BERRY.y);
        breakOwnWall(b, PILE);
        b.items.pickUpItem(PILE.x, PILE.y);
        breakOwnWall(b, APPLE);

        // What the host ordered. Each break comes before the claim its step
        // made (the intent goes out ahead of the move), B's APPLE break was
        // reported twice, and A broke BARE, which buried nothing.
        const log: FloorEvent[] = [
            broken(1, A, BERRY),
            claimed(2, A, BERRY, 'oran_berry'),
            broken(3, B, PILE),
            claimed(4, B, PILE, POKE_MONEY_ITEM_ID),
            broken(5, B, APPLE),
            broken(6, B, APPLE),
            broken(7, A, BARE),
        ];
        breakOwnWall(a, BARE);
        for (const event of log) {
            replay(a, event);
            replay(b, event);
        }
        // C arrives after all of it and takes the host's floor.
        adopt(c, a.shared);

        const expected = floorOf(a);
        expect(floorOf(b)).toEqual(expected);
        expect(floorOf(c)).toEqual(expected);

        // …and that floor is the right one.
        expect(expected.brokenWalls).toEqual(['2,2', '3,2', '4,2', '6,2']);
        for (const at of [BERRY, PILE, APPLE, BARE]) {
            expect(a.tiles[at.x][at.y].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_NORMAL);
        }
        expect(expected.items).toEqual([{ x: APPLE.x, y: APPLE.y, itemKey: 'apple', count: 1 }]);
        expect(expected.buried).toEqual([{ x: STILL_BURIED.x, y: STILL_BURIED.y, itemKey: 'big_apple', count: 1 }]);
        // The 3x3 retiles add up to the floor a full render of the same
        // tiles draws: no cell's DTEF index is left reading the old rock.
        expect(a.dtef).toEqual(renderedFresh(a.tiles));
    });

    it('the host’s engine walks the new ground, though it only ever heard of the break', () => {
        const host = peer(A);
        const enemy = {
            id: 'enemy-0',
            speciesName: 'Rattata',
            pokemonId: '0019',
            position: { x: 3, y: 1 },
            direction: 'down' as const,
            stats: createEntityStats('Rattata', 5),
            moves: ['Tackle'],
            isPlayer: true,
            isAlly: false,
            statuses: [],
        };
        const engine = new TurnEngine(
            TestBed.inject(DungeonTurnStore),
            new EntityGrid(),
            host.renderer.getDataManager(),
            enemy as never,
            host.items,
        );
        expect(engine.isWalkable(BERRY)).toBe(false);

        replay(host, broken(1, B, BERRY));

        expect(engine.isWalkable(BERRY)).toBe(true);
        // …and the berry lies on that ground for anybody to pick up.
        expect(host.items.getItemLocations()).toEqual([{ x: BERRY.x, y: BERRY.y, itemKey: 'oran_berry', count: 1 }]);
    });

    it('a claim settled before the break leaves nothing to dig out, in either order', () => {
        // B is a Ghost: it took the apple out of the rock without breaking
        // it, and its claim was ordered first. Then A broke the same wall.
        const [a, b, c] = [peer(A), peer(B), peer(C)];
        b.items.takeBuriedItem(APPLE.x, APPLE.y);
        replay(a, claimed(1, B, APPLE, 'apple'));
        replay(b, claimed(1, B, APPLE, 'apple'));
        breakOwnWall(a, APPLE);
        replay(a, broken(2, A, APPLE));
        replay(b, broken(2, A, APPLE));
        adopt(c, a.shared);

        const expected = floorOf(a);
        expect(floorOf(b)).toEqual(expected);
        expect(floorOf(c)).toEqual(expected);
        expect(expected.items).toEqual([]);
        expect(expected.buried.map(({ x, y }) => `${x},${y}`)).not.toContain('6,2');
    });

    it('a Ghost’s lost race for a buried item ends with it gone on every floor', () => {
        // B took the berry out of the rock; A broke the wall and picked the
        // berry up off the ground, and A's claim was ordered first. B's is
        // refused (`itemClaimRejected`). Its bag gives the berry back
        // (`onClaimRejected`), and the tile is spent on every floor: the
        // winner holds the berry, so putting it back in B's rock would leave
        // B the one floor with a berry nobody else has.
        const [a, b] = [peer(A), peer(B)];
        b.items.takeBuriedItem(BERRY.x, BERRY.y);
        breakOwnWall(a, BERRY);
        a.items.pickUpItem(BERRY.x, BERRY.y);
        const log: FloorEvent[] = [
            broken(1, A, BERRY),
            claimed(2, A, BERRY, 'oran_berry'),
            { seq: 3, floor: 1, body: { kind: 'itemClaimRejected', peerId: B, at: BERRY, itemKey: 'oran_berry' } },
        ];
        for (const event of log) {
            replay(a, event);
            replay(b, event);
        }

        expect(floorOf(b)).toEqual(floorOf(a));
        expect(b.items.getBuriedItemAt(BERRY.x, BERRY.y)).toBeUndefined();
        expect(b.items.getItemLocations()).toEqual([]);
    });
});
