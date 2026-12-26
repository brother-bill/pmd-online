import { vi } from 'vitest';

// The turn-system barrel reaches the EventBus, which wraps a Phaser emitter.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { minimapRevealsFor } from '../../../../shared/config/item-registry';
import { DungeonStateManager } from '../../lib/dungeon-state';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { EntityGrid } from '../../lib/turn-system/entity-grid';
import { TurnEngine } from '../../lib/turn-system/turn-engine';
import { createEntityStats } from '../../lib/turn-system/entity-stats-factory';
import { DungeonMinimapComponent, MARKER_COLOURS } from './dungeon-minimap.component';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * Items buried in walls on the minimap, and in the Acute Sniffer's count.
 *
 * The engine hands the store EVERY buried item on every sync; whether the
 * map may draw one is the minimap's `shows('buried', …)`, which only the
 * leader's X-Ray Specs open, and which (unlike every other family) walked-to
 * ground does not open: walking past a wall does not show what is in it.
 * The marker is a hollow downward triangle in the item blue, a shape no
 * other marker on the map has (WCAG 1.4.1).
 */

const BURIED = { x: 6, y: 2 };
const FLOOR_ITEM = { x: 9, y: 1 };

/**
 * A 12×4 map: a corridor along y 1, and one wall below it, inside the
 * border (which never holds a buried item), carries a buried item.
 */
function floorTiles(): Tile[][] {
    const tiles: Tile[][] = [];
    for (let x = 0; x < 12; x++) {
        tiles[x] = [];
        for (let y = 0; y < 4; y++) {
            const tile = new Tile();
            tile.terrain_flags.terrain_type =
                y === 1 ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL;
            tile.room_index = y === 1 ? 0 : 0xff;
            tiles[x][y] = tile;
        }
    }
    tiles[BURIED.x][BURIED.y].spawn_or_visibility_flags.f_item = true;
    return tiles;
}

function makeEngine(opts: { sniffer?: boolean; floorItem?: boolean } = {}) {
    const tiles = floorTiles();
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    expect(state.buryItems(tiles, 42)).toBe(1);
    if (opts.floorItem) state.setItemAt(FLOOR_ITEM.x, FLOOR_ITEM.y, 'oran_berry');

    const store = {
        floorNumber: () => 2,
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        terrainData: () => null,
        addToInventory: () => true,
    };

    const stats = createEntityStats('Pikachu', 10);
    const player = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: { ...stats, iqSkills: opts.sniffer ? ['Acute Sniffer'] : [] },
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
    };

    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => ({ type: 2, roomIndex: 0xff }) } as never,
        player as never,
        state as never,
    );
    const internals = engine as never as {
        syncMinimapPois(): void;
        applyFloorEntryIqSkills(): void;
    };

    return {
        state,
        store,
        sync: () => internals.syncMinimapPois(),
        enterFloor: () => internals.applyFloorEntryIqSkills(),
        /** The buried list from the most recent POI sync. */
        buried: () => (store.setMinimapPois.mock.lastCall?.[3] ?? []) as { x: number; y: number }[],
        items: () => (store.setMinimapPois.mock.lastCall?.[1] ?? []) as { x: number; y: number }[],
    };
}

// ── The minimap, over a recording context ────────────────────────────────

type Call = readonly unknown[];

class RecordingContext {
    calls: Call[] = [];
    set fillStyle(v: string) { this.calls.push(['fillStyle', v]); }
    set strokeStyle(v: string) { this.calls.push(['strokeStyle', v]); }
    set lineWidth(v: number) { this.calls.push(['lineWidth', v]); }
    clearRect(...a: number[]) { this.calls.push(['clearRect', ...a]); }
    fillRect(...a: number[]) { this.calls.push(['fillRect', ...a]); }
    strokeRect(...a: number[]) { this.calls.push(['strokeRect', ...a]); }
    beginPath() { this.calls.push(['beginPath']); }
    closePath() { this.calls.push(['closePath']); }
    moveTo(...a: number[]) { this.calls.push(['moveTo', ...a]); }
    lineTo(...a: number[]) { this.calls.push(['lineTo', ...a]); }
    arc(...a: number[]) { this.calls.push(['arc', ...a]); }
    fill() { this.calls.push(['fill']); }
    stroke() { this.calls.push(['stroke']); }
    drawImage(image: unknown, x: number, y: number) { this.calls.push(['drawImage', image, x, y]); }
}

const PX = 6;
/** Where the triangle's first vertex lands for a tile: its top-left corner. */
function triangleStart(tile: { x: number; y: number }): Call {
    const arm = PX * 0.42;
    return ['moveTo', tile.x * PX + PX / 2 - arm, tile.y * PX + PX / 2 - arm];
}

function terrain(): number[][] {
    return floorTiles().map(column =>
        column.map(tile => (tile.terrain_flags.terrain_type === TerrainType.TERRAIN_WALL ? 0 : 1)),
    );
}

function mountMinimap(opts: { heldItem?: string; explored?: string[]; buried: { x: number; y: number }[] }) {
    const contexts = new Map<HTMLCanvasElement, RecordingContext>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
        this: HTMLCanvasElement,
    ) {
        let ctx = contexts.get(this);
        if (!ctx) {
            ctx = new RecordingContext();
            contexts.set(this, ctx);
        }
        return ctx as never;
    } as never);

    const entities = signal([
        {
            position: { x: 1, y: 1 },
            isPlayer: true,
            isAlly: true,
            heldItem: opts.heldItem,
            statuses: [] as { type: string }[],
        },
    ]);
    const buried = signal(opts.buried);
    const items = signal<{ x: number; y: number }[]>([]);
    const explored = signal(opts.explored ?? []);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonMinimapComponent],
        providers: [
            {
                provide: DungeonTurnStore,
                useValue: {
                    entities,
                    exploredTiles: explored,
                    terrainData: signal(terrain()),
                    minimapStairs: signal([]),
                    minimapItems: items,
                    minimapTraps: signal([]),
                    minimapHiddenTraps: signal([]),
                    minimapBuried: buried,
                    downedTeammates: signal([]),
                    standingTeammates: signal([]),
                },
            },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const fixture = TestBed.createComponent(DungeonMinimapComponent);
    const flush = () => {
        TestBed.tick();
        fixture.detectChanges();
    };
    flush();
    const canvas = (fixture.nativeElement as HTMLElement).querySelector('canvas')!;
    const main = contexts.get(canvas)!;
    return {
        fixture,
        buried,
        items,
        flush,
        /** The last frame painted on the element. */
        frame: (): Call[] => {
            const start = main.calls.map(c => c[0]).lastIndexOf('clearRect');
            return main.calls.slice(start);
        },
    };
}

/** Every buried-marker triangle in a frame, by the tile it starts at. */
function buriedMarkers(frame: Call[], tiles: { x: number; y: number }[]): { x: number; y: number }[] {
    return tiles.filter(tile => {
        const at = frame.findIndex(c => c[0] === 'moveTo' && c[1] === triangleStart(tile)[1] && c[2] === triangleStart(tile)[2]);
        return at > 0 && frame.slice(0, at).reverse().find(c => c[0] === 'strokeStyle')?.[1] === MARKER_COLOURS.buried;
    });
}

const ALL_TILES = Array.from({ length: 12 * 4 }, (_, i) => `${Math.floor(i / 4)},${i % 4}`);

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

describe('X-Ray Specs reveal buried items', () => {
    it('lists the family on the Specs and nowhere else', () => {
        expect(minimapRevealsFor('xray_specs')).toContain('buried');
        expect(minimapRevealsFor(null)).not.toContain('buried');
    });

    it('draws no buried marker without the Specs, even on explored ground', () => {
        const map = mountMinimap({ buried: [BURIED], explored: ALL_TILES });
        expect(buriedMarkers(map.frame(), [BURIED])).toEqual([]);
        expect(map.frame()).not.toContainEqual(['strokeStyle', MARKER_COLOURS.buried]);
    });

    it('draws a hollow downward triangle with them, explored or not', () => {
        for (const explored of [[], ALL_TILES]) {
            const map = mountMinimap({ heldItem: 'xray_specs', buried: [BURIED], explored });
            const frame = map.frame();
            expect(buriedMarkers(frame, [BURIED])).toEqual([BURIED]);
            // Outlined, never filled: a filled shape would read as an item
            // dot at this size.
            const start = frame.findIndex(c => c[0] === 'moveTo' && c[1] === triangleStart(BURIED)[1]);
            const path = frame.slice(start, start + 5).map(c => c[0]);
            expect(path).toEqual(['moveTo', 'lineTo', 'lineTo', 'closePath', 'stroke']);
            map.fixture.destroy();
        }
    });

    it('says what the cursor is over: a buried item only with the Specs', () => {
        const withSpecs = mountMinimap({ heldItem: 'xray_specs', buried: [BURIED], explored: ALL_TILES });
        const thingAt = (h: typeof withSpecs) =>
            (h.fixture.componentInstance as never as {
                thingAt(t: { x: number; y: number }, l: { x: number; y: number }): string;
            }).thingAt(BURIED, { x: 1, y: 1 });
        expect(thingAt(withSpecs)).toBe('buried');
        withSpecs.fixture.destroy();
        const without = mountMinimap({ buried: [BURIED], explored: ALL_TILES });
        expect(thingAt(without)).toBe('wall');
    });

    it('the marker goes once the store no longer lists the item', () => {
        const map = mountMinimap({ heldItem: 'xray_specs', buried: [BURIED] });
        expect(buriedMarkers(map.frame(), [BURIED])).toEqual([BURIED]);
        map.buried.set([]);
        map.flush();
        expect(buriedMarkers(map.frame(), [BURIED])).toEqual([]);
    });
});

describe('the engine feeds every buried item to the minimap', () => {
    it('lists a buried item on every sync, separately from the floor items', () => {
        const { sync, buried, items } = makeEngine();
        sync();
        expect(buried()).toEqual([BURIED]);
        expect(items()).toEqual([]);
    });

    it('drops it once it is taken out of the wall', () => {
        const { state, sync, buried } = makeEngine();
        sync();
        expect(state.takeBuriedItem(BURIED.x, BURIED.y)).not.toBeNull();
        sync();
        expect(buried()).toEqual([]);
    });

    it('drops it once it is dug out, when it becomes an ordinary floor item', () => {
        const { state, sync, buried, items } = makeEngine();
        sync();
        expect(state.digOutBuriedItem(BURIED.x, BURIED.y)).not.toBeNull();
        sync();
        expect(buried()).toEqual([]);
        expect(items()).toEqual([expect.objectContaining(BURIED)]);
    });

    it('a new floor starts with no buried markers', () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setMinimapPois([], [], [], [BURIED]);
        expect(store.minimapBuried()).toEqual([BURIED]);
        store.resetForNewFloor();
        expect(store.minimapBuried()).toEqual([]);
    });
});

describe('Acute Sniffer counts buried items', () => {
    const sniffed = (store: { addMessage: { mock: { calls: unknown[][] } } }) =>
        store.addMessage.mock.calls
            .map(([line]) => line as { key: string; params?: { count?: number } })
            .filter(line => typeof line === 'object' && line.key.startsWith('dungeon.log.iq.acute-sniffer'));

    it('a floor whose only item is buried is not "no items"', () => {
        const { store, enterFloor } = makeEngine({ sniffer: true });
        enterFloor();
        expect(sniffed(store)).toEqual([
            expect.objectContaining({ key: 'dungeon.log.iq.acute-sniffer-one', params: { count: 1 } }),
        ]);
    });

    it('adds buried items to the floor items', () => {
        const { store, enterFloor } = makeEngine({ sniffer: true, floorItem: true });
        enterFloor();
        expect(sniffed(store)).toEqual([
            expect.objectContaining({ key: 'dungeon.log.iq.acute-sniffer-many', params: { count: 2 } }),
        ]);
    });

    it('says nothing without the skill', () => {
        const { store, enterFloor } = makeEngine({ floorItem: true });
        enterFloor();
        expect(sniffed(store)).toEqual([]);
    });
});
