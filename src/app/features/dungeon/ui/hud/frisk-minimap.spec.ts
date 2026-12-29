import { vi } from 'vitest';

// The turn-system barrel reaches the EventBus, which wraps a Phaser emitter.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { TrapType } from '../../../../shared/config/trap-table';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';
import { DungeonStateManager } from '../../lib/dungeon-state';
import { DungeonTurnStore, type MinimapItem } from '../../lib/turn-system/dungeon-turn.store';
import type { DungeonEntity, DungeonEntitySnapshot } from '../../lib/turn-system/entity-types';
import { EntityGrid } from '../../lib/turn-system/entity-grid';
import { TurnEngine } from '../../lib/turn-system/turn-engine';
import { DungeonMinimapComponent, MARKER_COLOURS } from './dungeon-minimap.component';

/**
 * Frisk (doc 06 §3.7, owner 2026-12-29): while a member of this player's team
 * has it, working, the minimap shows the items lying on the floor, through
 * the same `shows()` the X-Ray Specs widen, and nothing else. What would give
 * a surprise away stays hidden: the engine marks an item in a Monster House
 * nobody has set off, in a closed-off room, or in a detour room.
 */

/** Two rooms on y 1: x 1–6 with the stairs, and x 9–12 closed off by rock. */
const OPEN = { x: 4, y: 1 };
const HOUSE = { x: 6, y: 1 };
const CLOSED = { x: 10, y: 1 };
const STAIRS = { x: 2, y: 1 };
const WALL = { x: 7, y: 1 };
const isGround = (x: number, y: number): boolean => y === 1 && ((x >= 1 && x <= 6) || (x >= 9 && x <= 12));

function floorTiles(): Tile[][] {
    return Array.from({ length: 14 }, (_, x) =>
        Array.from({ length: 4 }, (_, y) => {
            const tile = new Tile();
            tile.terrain_flags.terrain_type = isGround(x, y) ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL;
            tile.room_index = 0xff;
            return tile;
        }),
    );
}

function body(id: string, ability: string | null, over: object = {}): DungeonEntity {
    return {
        id,
        speciesName: 'Noctowl',
        pokemonId: '0164',
        position: { x: 1, y: 1 },
        direction: 'down',
        stats: { hp: 30, maxHp: 30, level: 10, types: ['Normal'], iqSkills: [], ability },
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: true,
        statuses: [],
        ...over,
    } as never;
}

function makeEngine(opts: { leader?: DungeonEntity; allies?: DungeonEntity[] } = {}) {
    const state = new DungeonStateManager();
    state.processGenerationResult(floorTiles(), NEUTRAL_LOOT_KEY);
    state.setStairsAt(STAIRS.x, STAIRS.y, 'down');
    for (const at of [OPEN, HOUSE, CLOSED]) state.setItemAt(at.x, at.y, 'oran_berry');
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
    const grid = new EntityGrid();
    const ground = new Set<string>();
    for (let x = 0; x < 14; x++) for (let y = 0; y < 4; y++) if (isGround(x, y)) ground.add(`${x},${y}`);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: (x: number, y: number) => ({ type: ground.has(`${x},${y}`) ? 2 : 0, roomIndex: 0xff }) } as never,
        (opts.leader ?? body('player', null, { isPlayer: true, isAlly: false })) as never,
        state as never,
    );
    (opts.allies ?? []).forEach((ally, i) => {
        ally.position = { x: 3 + i, y: 1 };
        grid.add(ally);
    });
    const internals = engine as never as { syncMinimapPois(): void; snapshotEntities(): DungeonEntitySnapshot[] };
    return {
        state,
        breakWall: (at: { x: number; y: number }) => ground.add(`${at.x},${at.y}`),
        items: (): MinimapItem[] => {
            internals.syncMinimapPois();
            return store.setMinimapPois.mock.lastCall?.[1] as MinimapItem[];
        },
        reveals: () => internals.snapshotEntities().map(e => [e.id, e.mapReveals]),
    };
}

const surprises = (items: MinimapItem[]) => items.filter(i => i.surprise).map(({ x, y }) => ({ x, y }));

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
const UNSEEN = { x: 8, y: 1 };
const SECRET = { x: 10, y: 1 };
const FOE = { x: 5, y: 2 };
const BURIED = { x: 5, y: 0 };
const TRAP = { x: 6, y: 2 };
const STAIR = { x: 9, y: 2 };

function mountMinimap(opts: {
    heldItem?: string;
    leaderFrisk?: boolean;
    partnerFrisk?: boolean;
    foeFrisk?: boolean;
    blinker?: boolean;
    explored?: string[];
}) {
    const contexts = new Map<HTMLCanvasElement, RecordingContext>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
        let ctx = contexts.get(this);
        if (!ctx) contexts.set(this, (ctx = new RecordingContext()));
        return ctx as never;
    } as never);
    const frisk = (on?: boolean) => (on ? { mapReveals: ['items'] } : {});
    const entities = signal([
        {
            position: { x: 1, y: 1 }, isPlayer: true, isAlly: false, heldItem: opts.heldItem, stats: {},
            statuses: opts.blinker ? [{ type: 'blinker' }] : [], ...frisk(opts.leaderFrisk),
        },
        { position: { x: 2, y: 1 }, isPlayer: false, isAlly: true, stats: {}, statuses: [], ...frisk(opts.partnerFrisk) },
        { position: FOE, isPlayer: false, isAlly: false, stats: {}, statuses: [], ...frisk(opts.foeFrisk) },
    ]);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonMinimapComponent],
        providers: [
            {
                provide: DungeonTurnStore,
                useValue: {
                    entities,
                    exploredTiles: signal(opts.explored ?? []),
                    terrainData: signal(Array.from({ length: 14 }, () => [0, 1, 1, 0])),
                    minimapStairs: signal([{ ...STAIR, hidden: false }]),
                    minimapItems: signal<MinimapItem[]>([UNSEEN, { ...SECRET, surprise: true }]),
                    minimapTraps: signal([{ ...TRAP, trapType: TrapType.Poison }]),
                    minimapHiddenTraps: signal([]),
                    minimapBuried: signal([BURIED]),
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
    const host = fixture.nativeElement as HTMLElement;
    const main = contexts.get(host.querySelector('canvas')!)!;
    const frame = (): Call[] => main.calls.slice(main.calls.map(c => c[0]).lastIndexOf('clearRect'));
    return {
        entities,
        flush,
        /** Every item dot in the last frame, by tile. */
        itemDots: () => {
            const calls = frame();
            return calls.flatMap((call, at) => {
                if (call[0] !== 'arc') return [];
                const fill = calls.slice(0, at).reverse().find(c => c[0] === 'fillStyle')?.[1];
                return fill === MARKER_COLOURS.item ? [{ x: ((call[1] as number) - PX / 2) / PX, y: ((call[2] as number) - PX / 2) / PX }] : [];
            });
        },
        fills: () => frame().filter(c => c[0] === 'fillStyle').map(c => c[1]),
        shapes: () => frame().filter(c => c[0] === 'strokeRect' || c[0] === 'moveTo'),
        walls: () => [...contexts.values()].flatMap(ctx => ctx.calls).filter(c => c[0] === 'fillRect'),
        thingAt: (tile: { x: number; y: number }) =>
            (fixture.componentInstance as never as {
                thingAt(t: { x: number; y: number }, l: { x: number; y: number }): string;
            }).thingAt(tile, { x: 1, y: 1 }),
        notices: () => [...host.querySelectorAll('.xray-tag')].map(p => p.textContent?.trim()),
    };
}

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

describe('Frisk on the minimap', () => {
    it('without it, an item on unwalked ground is not drawn', () => {
        const map = mountMinimap({});
        expect(map.itemDots()).toEqual([]);
        expect(map.thingAt(UNSEEN)).toBe('unexplored');
        expect(map.notices()).toEqual([]);
    });

    it.each([['the leader', { leaderFrisk: true }], ['a partner', { partnerFrisk: true }]])(
        'from %s, it shows the items and says so, and the cursor names one',
        (_who, team) => {
            const map = mountMinimap(team);
            expect(map.itemDots()).toEqual([UNSEEN]);
            expect(map.thingAt(UNSEEN)).toBe('item');
            expect(map.notices()).toEqual(['story.dungeon.specs.frisk-active']);
        },
    );

    it('a foe’s Frisk shows the player nothing', () => {
        const map = mountMinimap({ foeFrisk: true });
        expect(map.itemDots()).toEqual([]);
        expect(map.notices()).toEqual([]);
    });

    it('shows no room, hall, stairs, trap, buried item or Pokémon', () => {
        const map = mountMinimap({ partnerFrisk: true });
        expect(map.fills()).not.toContain(MARKER_COLOURS.foe);
        // No stairs square, and no cross or triangle (a trap, a buried item).
        expect(map.shapes()).toEqual([]);
        for (const at of [FOE, BURIED, TRAP, STAIR]) expect(map.thingAt(at)).toBe('unexplored');
        expect(map.walls()).toEqual([]);
    });

    it('keeps a surprise until it is walked to; the X-Ray Specs show it', () => {
        const frisk = mountMinimap({ partnerFrisk: true });
        expect(frisk.itemDots()).not.toContainEqual(SECRET);
        expect(frisk.thingAt(SECRET)).toBe('unexplored');
        expect(mountMinimap({ partnerFrisk: true, explored: [`${SECRET.x},${SECRET.y}`] }).itemDots()).toContainEqual(SECRET);
        const xray = mountMinimap({ heldItem: 'xray_specs' });
        expect(xray.itemDots()).toEqual([UNSEEN, SECRET]);
        expect(xray.thingAt(FOE)).toBe('foe');
        expect(xray.thingAt(BURIED)).toBe('buried');
    });

    it('stands beside a held item: X-Ray says it all, Goggle adds its own, Y-Ray hides the items', () => {
        expect(mountMinimap({ partnerFrisk: true, heldItem: 'xray_specs' }).notices()).toEqual(['story.dungeon.specs.xray-active']);
        const goggles = mountMinimap({ partnerFrisk: true, heldItem: 'goggle_specs' });
        expect(goggles.notices()).toEqual(['story.dungeon.specs.goggle-active', 'story.dungeon.specs.frisk-active']);
        expect(goggles.itemDots()).toEqual([UNSEEN]);
        expect(goggles.thingAt(TRAP)).toBe('trap');
        const yray = mountMinimap({ partnerFrisk: true, heldItem: 'yray_specs' });
        expect(yray.itemDots()).toEqual([]);
        expect(yray.notices()).not.toContain('story.dungeon.specs.frisk-active');
    });

    it('goes while the leader is blinded, and once the holder is off the floor', () => {
        const blind = mountMinimap({ partnerFrisk: true, blinker: true });
        expect(blind.itemDots()).toEqual([]);
        expect(blind.notices()).toEqual(['story.dungeon.status.blinker-map']);
        const map = mountMinimap({ partnerFrisk: true });
        map.entities.update(all => all.filter(e => e.isPlayer || !e.isAlly));
        map.flush();
        expect(map.itemDots()).toEqual([]);
        expect(map.notices()).toEqual([]);
    });
});

describe('the engine tells the minimap whose Frisk works', () => {
    it('from the leader and from a partner on its feet, in either ability slot', () => {
        const second = body('b', 'Insomnia');
        second.stats.secondAbility = 'Frisk';
        const { reveals } = makeEngine({
            leader: body('player', 'Frisk', { isPlayer: true, isAlly: false }),
            allies: [body('a', 'Keen Eye'), second],
        });
        expect(reveals()).toEqual([['player', ['items']], ['a', undefined], ['b', ['items']]]);
    });

    it('never from another player’s Pokémon, a fainted partner, or an ability that is off', () => {
        const fainted = body('fainted', 'Frisk');
        fainted.stats.hp = 0;
        const { reveals } = makeEngine({
            allies: [
                body('mate', 'Frisk', { isRemotePeer: true }),
                fainted,
                body('acid', 'Frisk', { statuses: [{ type: 'gastroAcid', remainingTurns: 5 }] }),
                body('gas', 'Frisk', { neutralizingGas: { holders: [body('koffing', 'Neutralizing Gas')] } }),
            ],
        });
        expect(reveals().filter(([, shown]) => shown)).toEqual([]);
    });
});

describe('the engine marks the items that would give a surprise away', () => {
    it('an item on open ground is none; one in a closed-off room is, until its wall is broken', () => {
        const { items, breakWall } = makeEngine();
        expect(items()).toHaveLength(3);
        expect(surprises(items())).toEqual([CLOSED]);
        breakWall(WALL);
        breakWall({ x: 8, y: 1 });
        expect(surprises(items())).toEqual([]);
    });

    it('one in a Monster House is, until the house is set off', () => {
        const { state, items } = makeEngine();
        state.markMonsterHouse([{ x: 5, y: 1 }, HOUSE]);
        expect(surprises(items())).toEqual([HOUSE, CLOSED]);
        state.springMonsterHouse();
        expect(surprises(items())).toEqual([CLOSED]);
    });

    it('everything in a detour room is', () => {
        const { state, items } = makeEngine();
        state.markDetourRoom();
        expect(surprises(items())).toEqual([OPEN, HOUSE, CLOSED]);
    });

    it('a buried item is not on this list at all', () => {
        const { state, items } = makeEngine();
        state.restoreBuriedItem(WALL.x, WALL.y, { itemKey: 'oran_berry', count: 1 });
        expect(items().map(({ x, y }) => ({ x, y }))).toEqual([OPEN, HOUSE, CLOSED]);
    });
});
