import { vi } from 'vitest';

// The turn-system barrel reaches the EventBus, which wraps a Phaser emitter.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { describeItem, getItemDef, minimapRevealsFor } from '../../../../shared/config/item-registry';
import { TrapType } from '../../../../shared/config/trap-table';
import { DungeonStateManager } from '../../lib/dungeon-state';
import { DungeonTurnStore, type MinimapTrap } from '../../lib/turn-system/dungeon-turn.store';
import { EntityGrid } from '../../lib/turn-system/entity-grid';
import { TurnEngine } from '../../lib/turn-system/turn-engine';
import { DungeonMinimapComponent, MARKER_COLOURS } from './dungeon-minimap.component';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * Goggle Specs (doc 06 §3.14, owner 2026-12-19): the leader holding them sees
 * every hazard trap on the floor on the minimap, found or not, explored
 * ground or not. The engine hands the store every unfound hazard on each
 * sync (`minimapHiddenTraps`), as it does buried items, and the minimap
 * draws one only through `shows('traps', …, false)`, which only the Specs
 * open. A trap the Specs show is the same orange cross as a found one.
 */

const HIDDEN = { x: 6, y: 1 };
const FOUND = { x: 9, y: 1 };
const WONDER = { x: 3, y: 1 };

/** A 12×4 map with one corridor along y 1. */
function floorTiles(): Tile[][] {
    const tiles: Tile[][] = [];
    for (let x = 0; x < 12; x++) {
        tiles[x] = [];
        for (let y = 0; y < 4; y++) {
            const tile = new Tile();
            tile.terrain_flags.terrain_type = y === 1 ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL;
            tile.room_index = 0xff;
            tiles[x][y] = tile;
        }
    }
    return tiles;
}

function terrain(): number[][] {
    return floorTiles().map(column =>
        column.map(tile => (tile.terrain_flags.terrain_type === TerrainType.TERRAIN_WALL ? 0 : 1)),
    );
}

function makeEngine() {
    const state = new DungeonStateManager();
    state.processGenerationResult(floorTiles(), NEUTRAL_LOOT_KEY);
    state.setTrapAt(HIDDEN.x, HIDDEN.y, TrapType.Slumber);
    state.setTrapAt(FOUND.x, FOUND.y, TrapType.Poison, true);
    state.setTrapAt(WONDER.x, WONDER.y, TrapType.WonderTile, true);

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
    const player = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: { hp: 30, maxHp: 30, level: 10, types: ['Electric'], iqSkills: [] },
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
    const internals = engine as never as { syncMinimapPois(): void };
    return {
        state,
        sync: () => internals.syncMinimapPois(),
        found: () => (store.setMinimapPois.mock.lastCall?.[2] ?? []) as MinimapTrap[],
        unfound: () => (store.setMinimapPois.mock.lastCall?.[4] ?? []) as { x: number; y: number }[],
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
/** Where a trap's cross starts for a tile: its top-left arm. */
function crossStart(tile: { x: number; y: number }): Call {
    const arm = PX * 0.38;
    return ['moveTo', tile.x * PX + PX / 2 - arm, tile.y * PX + PX / 2 - arm];
}

const ALL_TILES = Array.from({ length: 12 * 4 }, (_, i) => `${Math.floor(i / 4)},${i % 4}`);

function mountMinimap(opts: {
    heldItem?: string;
    klutz?: boolean;
    explored?: string[];
    found?: MinimapTrap[];
    unfound?: { x: number; y: number }[];
}) {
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
            stats: opts.klutz ? { ability: 'Klutz' } : {},
            statuses: [] as { type: string }[],
        },
    ]);
    const unfound = signal(opts.unfound ?? []);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonMinimapComponent],
        providers: [
            {
                provide: DungeonTurnStore,
                useValue: {
                    entities,
                    exploredTiles: signal(opts.explored ?? []),
                    terrainData: signal(terrain()),
                    minimapStairs: signal([]),
                    minimapItems: signal([]),
                    minimapTraps: signal(opts.found ?? []),
                    minimapHiddenTraps: unfound,
                    minimapBuried: signal([]),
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
    const frame = (): Call[] => {
        const start = main.calls.map(c => c[0]).lastIndexOf('clearRect');
        return main.calls.slice(start);
    };
    return {
        fixture,
        unfound,
        flush,
        /** The tiles among `tiles` that carry a trap cross in the last frame. */
        crosses: (tiles: { x: number; y: number }[]) =>
            tiles.filter(tile => {
                const calls = frame();
                const [, cx, cy] = crossStart(tile);
                const at = calls.findIndex(c => c[0] === 'moveTo' && c[1] === cx && c[2] === cy);
                return at > 0 && calls.slice(0, at).reverse().find(c => c[0] === 'strokeStyle')?.[1] === MARKER_COLOURS.trap;
            }),
        thingAt: (tile: { x: number; y: number }) =>
            (fixture.componentInstance as never as {
                thingAt(t: { x: number; y: number }, l: { x: number; y: number }): string;
            }).thingAt(tile, { x: 1, y: 1 }),
        notice: () => (fixture.nativeElement as HTMLElement).querySelector('.xray-tag')?.textContent?.trim() ?? null,
    };
}

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

describe('the Goggle Specs row', () => {
    it('reveals traps and nothing else; X-Ray Specs do not reveal traps', () => {
        expect(minimapRevealsFor('goggle_specs')).toEqual(['traps']);
        expect(minimapRevealsFor('xray_specs')).not.toContain('traps');
    });

    it('says what it does in its Info text, and the Gaggle Specs wear it', () => {
        expect(describeItem('goggle_specs')).toBe(
            'Give it to a team member to carry. Held: shows traps on the map, even where you have not been.',
        );
        const gaggle = getItemDef('gaggle_specs')!;
        expect(gaggle.lookalike).toEqual(expect.objectContaining({ of: 'goggle_specs' }));
        expect(gaggle.texture).toBe(getItemDef('goggle_specs')!.texture);
        expect(describeItem('gaggle_specs')).toBe(
            'Give it to a team member to carry. Held: shows traps on the map, even where you have not been...?',
        );
    });
});

describe('Goggle Specs on the minimap', () => {
    it('without them, an unfound trap is never drawn, even on explored ground', () => {
        const map = mountMinimap({ unfound: [HIDDEN], explored: ALL_TILES });
        expect(map.crosses([HIDDEN])).toEqual([]);
        expect(map.thingAt(HIDDEN)).toBe('floor');
        expect(map.notice()).toBeNull();
    });

    it('with them, every unfound trap is a cross, explored or not, and the cursor names it', () => {
        for (const explored of [[], ALL_TILES]) {
            const map = mountMinimap({ heldItem: 'goggle_specs', unfound: [HIDDEN], explored });
            expect(map.crosses([HIDDEN])).toEqual([HIDDEN]);
            expect(map.thingAt(HIDDEN)).toBe('trap');
            map.fixture.destroy();
        }
    });

    it('a found trap shows on unexplored ground only with them', () => {
        const found = [{ ...FOUND, trapType: TrapType.Poison }];
        expect(mountMinimap({ found }).crosses([FOUND])).toEqual([]);
        expect(mountMinimap({ heldItem: 'goggle_specs', found }).crosses([FOUND])).toEqual([FOUND]);
        // Walked to, it shows as it always has.
        expect(mountMinimap({ found, explored: ALL_TILES }).crosses([FOUND])).toEqual([FOUND]);
    });

    it('a Klutz leader holds them for nothing', () => {
        const map = mountMinimap({ heldItem: 'goggle_specs', klutz: true, unfound: [HIDDEN] });
        expect(map.crosses([HIDDEN])).toEqual([]);
        expect(map.notice()).toBeNull();
    });

    it('says the Specs are on in text, not in the canvas alone', () => {
        expect(mountMinimap({ heldItem: 'goggle_specs' }).notice()).toBe('story.dungeon.specs.goggle-active');
        expect(mountMinimap({ heldItem: 'xray_specs' }).notice()).toBe('story.dungeon.specs.xray-active');
    });

    it('the cross goes once the store no longer lists the trap as unfound', () => {
        const map = mountMinimap({ heldItem: 'goggle_specs', unfound: [HIDDEN] });
        expect(map.crosses([HIDDEN])).toEqual([HIDDEN]);
        map.unfound.set([]);
        map.flush();
        expect(map.crosses([HIDDEN])).toEqual([]);
    });
});

describe('the engine feeds every unfound hazard to the minimap', () => {
    it('lists unfound hazards apart from found ones, and never a Wonder Tile', () => {
        const { sync, found, unfound } = makeEngine();
        sync();
        expect(unfound()).toEqual([HIDDEN]);
        expect(found()).toEqual([{ ...FOUND, trapType: TrapType.Poison }]);
    });

    it('moves a trap to the found list once it is revealed', () => {
        const { state, sync, found, unfound } = makeEngine();
        sync();
        expect(state.revealTrap(HIDDEN.x, HIDDEN.y)).toBe(TrapType.Slumber);
        sync();
        expect(unfound()).toEqual([]);
        expect(found().map(t => ({ x: t.x, y: t.y }))).toEqual(expect.arrayContaining([HIDDEN, FOUND]));
    });

    it('a new floor starts with no unfound traps', () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setMinimapPois([], [], [], [], [HIDDEN]);
        expect(store.minimapHiddenTraps()).toEqual([HIDDEN]);
        store.resetForNewFloor();
        expect(store.minimapHiddenTraps()).toEqual([]);
    });
});
