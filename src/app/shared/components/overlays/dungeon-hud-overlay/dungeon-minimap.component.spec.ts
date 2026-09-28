import { vi } from 'vitest';
// The turn-system barrel reaches the EventBus, which wraps a Phaser emitter.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import type { WritableSignal } from '@angular/core';
import { signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { MinimapReveal } from '../../../config/item-registry';
import { minimapRevealsFor } from '../../../config/item-registry';
import { BALANCE } from '../../../config/balance.config';
import { chebyshev } from '../../../lib/dungeon/grid-util';
import type { DownedTeammate, MinimapStair, MinimapTrap } from '../../../lib/dungeon/turn-system';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import { DungeonMinimapComponent, ExploredGrid } from './dungeon-minimap.component';

/**
 * The minimap's two layers. The walls used to be rescanned tile by tile on
 * every 450ms player blink; now they live in an off-DOM layer rebuilt only
 * when the explored set, the floor or the size changes, and a blink or an
 * entity move composites that layer and draws the markers.
 *
 * jsdom has no canvas backend, so every context here is a RECORDER: the
 * assertions are on the draw calls. "Same output as before" is checked by
 * flattening the composite (the drawImage of the wall layer, replaced by the
 * calls that painted it) and comparing it call for call with `legacyRender`,
 * a frozen copy of the render as it stood before the split.
 */

type Call = readonly unknown[];

/** A 2D context that remembers every call and every style it was given. */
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

// ── The render before the split, kept verbatim as the oracle ─────────────
const PX = 6;
function legacyRender(
    ctx: RecordingContext,
    s: MinimapState,
    blink: boolean,
    reveals: readonly MinimapReveal[],
    blinded: boolean,
): void {
    const floorW = s.terrainData?.length ?? 56;
    const floorH = s.terrainData?.[0]?.length ?? 32;
    const w = Math.min(floorW * PX, 600);
    const h = Math.min(floorH * PX, 400);
    ctx.clearRect(0, 0, w, h);
    if (blinded) return;
    const exploredSet = new Set(s.exploredTiles);
    const tilesWide = Math.min(floorW, Math.floor(w / PX));
    const tilesHigh = Math.min(floorH, Math.floor(h / PX));
    const leader = s.entities.find(e => e.isPlayer)?.position;
    const radius = BALANCE.xrayRevealRadiusTiles;
    const shows = (kind: MinimapReveal, x: number, y: number): boolean => {
        if (exploredSet.has(`${x},${y}`)) return true;
        if (!reveals.includes(kind)) return false;
        if (radius === null) return true;
        return !!leader && chebyshev(leader, { x, y }) <= radius;
    };
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    for (let tx = 0; tx < tilesWide; tx++) {
        for (let ty = 0; ty < tilesHigh; ty++) {
            if (!exploredSet.has(`${tx},${ty}`)) continue;
            const tileType = s.terrainData?.[tx]?.[ty] ?? 0;
            if (tileType !== 0) continue;
            ctx.fillRect(tx * PX, ty * PX, PX, PX);
        }
    }
    const dot = (tx: number, ty: number, color: string, r = PX * 0.45) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(tx * PX + PX / 2, ty * PX + PX / 2, r, 0, Math.PI * 2);
        ctx.fill();
    };
    for (const item of s.items) {
        if (!shows('items', item.x, item.y)) continue;
        dot(item.x, item.y, '#3aa0ff');
    }
    for (const stair of s.stairs) {
        if (!exploredSet.has(`${stair.x},${stair.y}`)) continue;
        ctx.strokeStyle = stair.hidden ? '#ffcc33' : '#33ffee';
        ctx.lineWidth = 2;
        ctx.strokeRect(stair.x * PX + 1, stair.y * PX + 1, PX - 2, PX - 2);
    }
    ctx.strokeStyle = '#ff8a3d';
    ctx.lineWidth = 1.5;
    const armPx = PX * 0.38;
    for (const trap of s.traps) {
        if (!exploredSet.has(`${trap.x},${trap.y}`)) continue;
        const cx = trap.x * PX + PX / 2;
        const cy = trap.y * PX + PX / 2;
        ctx.beginPath();
        ctx.moveTo(cx - armPx, cy - armPx);
        ctx.lineTo(cx + armPx, cy + armPx);
        ctx.moveTo(cx + armPx, cy - armPx);
        ctx.lineTo(cx - armPx, cy + armPx);
        ctx.stroke();
    }
    ctx.strokeStyle = '#ffdd33';
    ctx.lineWidth = 1.5;
    const armDown = PX * 0.42;
    for (const body of s.downed) {
        const cx = body.x * PX + PX / 2;
        const cy = body.y * PX + PX / 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy - armDown);
        ctx.lineTo(cx + armDown, cy);
        ctx.lineTo(cx, cy + armDown);
        ctx.lineTo(cx - armDown, cy);
        ctx.closePath();
        ctx.stroke();
    }
    for (const entity of s.entities) {
        const { x, y } = entity.position;
        if (x < 0 || x >= tilesWide || y < 0 || y >= tilesHigh) continue;
        if (entity.isPlayer) continue;
        if (!entity.isAlly) {
            if (!shows('foes', x, y)) continue;
            dot(x, y, '#ff4444');
        } else {
            dot(x, y, '#ffdd33');
        }
    }
    const player = s.entities.find(e => e.isPlayer);
    if (player && blink) dot(player.position.x, player.position.y, '#ffffff', PX * 0.6);
}

// ── A representative floor ──────────────────────────────────────────────
interface Entity {
    position: { x: number; y: number };
    isPlayer: boolean;
    isAlly: boolean;
    heldItem?: string;
    statuses?: { type: string }[];
}
interface MinimapState {
    entities: Entity[];
    exploredTiles: string[];
    terrainData: number[][] | null;
    stairs: MinimapStair[];
    items: { x: number; y: number }[];
    traps: MinimapTrap[];
    downed: DownedTeammate[];
}

const FLOOR_W = 40;
const FLOOR_H = 24;

/** A walled room with a corridor: 0 = wall, 1 = floor, 2 = water. */
function floorTerrain(): number[][] {
    const t: number[][] = [];
    for (let x = 0; x < FLOOR_W; x++) {
        t.push([]);
        for (let y = 0; y < FLOOR_H; y++) {
            const inRoom = x >= 3 && x <= 14 && y >= 3 && y <= 12;
            const corridor = y === 8 && x > 14 && x < 30;
            const pond = x >= 6 && x <= 8 && y >= 5 && y <= 6;
            t[x].push(pond ? 2 : inRoom || corridor ? 1 : 0);
        }
    }
    return t;
}

/** The room, its wall ring and the first stretch of corridor. */
function exploredRoom(extraCorridor = 0): string[] {
    const tiles: string[] = [];
    for (let x = 2; x <= 15; x++) for (let y = 2; y <= 13; y++) tiles.push(`${x},${y}`);
    for (let x = 16; x < 20 + extraCorridor; x++) for (let y = 7; y <= 9; y++) tiles.push(`${x},${y}`);
    return tiles;
}

function representativeState(): MinimapState {
    return {
        entities: [
            { position: { x: 5, y: 4 }, isPlayer: true, isAlly: true },
            { position: { x: 6, y: 4 }, isPlayer: false, isAlly: true },
            { position: { x: 10, y: 10 }, isPlayer: false, isAlly: false },
            // Unexplored ground: only X-Ray Specs show this one
            { position: { x: 34, y: 18 }, isPlayer: false, isAlly: false },
        ],
        exploredTiles: exploredRoom(),
        terrainData: floorTerrain(),
        stairs: [{ x: 12, y: 11, hidden: false }, { x: 33, y: 20, hidden: true }],
        items: [{ x: 4, y: 9 }, { x: 30, y: 15 }],
        traps: [{ x: 9, y: 11, trapType: 'poison' }, { x: 36, y: 3, trapType: 'mud' }],
        downed: [{ peerId: 'p2', name: 'Pip', x: 25, y: 8 }],
    };
}

// ── Harness ─────────────────────────────────────────────────────────────
interface Harness {
    fixture: ComponentFixture<DungeonMinimapComponent>;
    store: { [K in keyof MinimapState]: WritableSignal<MinimapState[K]> };
    main: RecordingContext;
    mainCanvas: HTMLCanvasElement;
    /** Every context handed out, by the canvas that asked. */
    contexts: Map<HTMLCanvasElement, RecordingContext>;
    /** The wall layer's recorder — the one canvas that is not the element. */
    layer(): { canvas: HTMLCanvasElement; ctx: RecordingContext };
    flush(): void;
}

function mount(state: MinimapState = representativeState()): Harness {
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

    const store = {
        entities: signal(state.entities),
        exploredTiles: signal(state.exploredTiles),
        terrainData: signal(state.terrainData),
        stairs: signal(state.stairs),
        items: signal(state.items),
        traps: signal(state.traps),
        downed: signal(state.downed),
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonMinimapComponent],
        providers: [
            {
                provide: DungeonTurnStore,
                useValue: {
                    entities: store.entities,
                    exploredTiles: store.exploredTiles,
                    terrainData: store.terrainData,
                    minimapStairs: store.stairs,
                    minimapItems: store.items,
                    minimapTraps: store.traps,
                    downedTeammates: store.downed,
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
    const mainCanvas = (fixture.nativeElement as HTMLElement).querySelector('canvas')!;
    return {
        fixture,
        store,
        main: contexts.get(mainCanvas)!,
        mainCanvas,
        contexts,
        layer: () => {
            const entry = [...contexts].find(([canvas]) => canvas !== mainCanvas)!;
            return { canvas: entry[0], ctx: entry[1] };
        },
        flush,
    };
}

/** The last frame on the element: everything from its final clearRect on. */
function lastFrame(ctx: RecordingContext): Call[] {
    const start = ctx.calls.map(c => c[0]).lastIndexOf('clearRect');
    return ctx.calls.slice(start);
}

/** The wall layer's most recent paint, less its own clear of a blank layer. */
function lastLayerPaint(ctx: RecordingContext): Call[] {
    const start = ctx.calls.map(c => c[0]).lastIndexOf('fillStyle');
    return start < 0 ? [] : ctx.calls.slice(start);
}

/** The composite with each drawImage of the layer replaced by what it holds. */
function flattened(h: Harness): Call[] {
    const { canvas, ctx } = h.layer();
    return lastFrame(h.main).flatMap(call =>
        call[0] === 'drawImage' && call[1] === canvas ? lastLayerPaint(ctx) : [call],
    );
}

function legacyCalls(
    state: MinimapState,
    blink: boolean,
    reveals: readonly MinimapReveal[] = [],
    blinded = false,
): Call[] {
    const ctx = new RecordingContext();
    legacyRender(ctx, state, blink, reveals, blinded);
    return ctx.calls;
}

function snapshot(h: Harness): MinimapState {
    return {
        entities: h.store.entities(),
        exploredTiles: h.store.exploredTiles(),
        terrainData: h.store.terrainData(),
        stairs: h.store.stairs(),
        items: h.store.items(),
        traps: h.store.traps(),
        downed: h.store.downed(),
    };
}

describe('DungeonMinimapComponent: walls layer + markers', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    describe('draws exactly what the single-pass render drew', () => {
        it('the representative floor, blink on', () => {
            const h = mount();
            expect(flattened(h)).toEqual(legacyCalls(snapshot(h), true));
            // and it is a real floor: walls, and every marker family
            const kinds = new Set(flattened(h).map(c => c[0]));
            for (const k of ['fillRect', 'arc', 'strokeRect', 'moveTo']) expect(kinds).toContain(k);
        });

        it('after a blink tick (player dot off)', () => {
            const h = mount();
            vi.advanceTimersByTime(450);
            h.flush();
            expect(flattened(h)).toEqual(legacyCalls(snapshot(h), false));
        });

        it('after the party moves', () => {
            const h = mount();
            h.store.entities.set([
                { position: { x: 7, y: 9 }, isPlayer: true, isAlly: true },
                { position: { x: 11, y: 10 }, isPlayer: false, isAlly: false },
            ]);
            h.flush();
            expect(flattened(h)).toEqual(legacyCalls(snapshot(h), true));
        });

        it('after more of the floor is explored', () => {
            const h = mount();
            h.store.exploredTiles.set(exploredRoom(8));
            h.flush();
            expect(flattened(h)).toEqual(legacyCalls(snapshot(h), true));
        });

        it('with X-Ray Specs held by the leader', () => {
            const state = representativeState();
            state.entities[0] = { ...state.entities[0], heldItem: 'xray_specs' };
            const h = mount(state);
            const reveals = minimapRevealsFor('xray_specs');
            expect(reveals.length).toBeGreaterThan(0);
            expect(flattened(h)).toEqual(legacyCalls(snapshot(h), true, reveals));
            // the Specs really did add markers on unwalked ground
            expect(flattened(h)).not.toEqual(legacyCalls(snapshot(h), true));
        });

        it('blinded: a clear and nothing else', () => {
            const state = representativeState();
            state.entities[0] = { ...state.entities[0], statuses: [{ type: 'blinker' }] };
            const h = mount(state);
            expect(lastFrame(h.main)).toEqual(legacyCalls(snapshot(h), true, [], true));
            expect(lastFrame(h.main)).toEqual([['clearRect', 0, 0, FLOOR_W * PX, FLOOR_H * PX]]);
        });

        it('with no terrain yet (the 56x32 default)', () => {
            const state = representativeState();
            state.terrainData = null;
            const h = mount(state);
            expect(flattened(h)).toEqual(legacyCalls(snapshot(h), true));
        });
    });

    describe('the tile scan', () => {
        it('a blink tick does not rescan the floor', () => {
            const h = mount();
            const has = vi.spyOn(ExploredGrid.prototype, 'has');
            const layerCalls = h.layer().ctx.calls.length;

            vi.advanceTimersByTime(450);
            h.flush();

            // It DID redraw (the player dot went away)…
            expect(lastFrame(h.main).filter(c => c[0] === 'arc')).toHaveLength(3);
            // …with one lookup per marker the rule asks about, not per tile
            const s = snapshot(h);
            const markerLookups = s.items.length + s.stairs.length + s.traps.length +
                s.entities.filter(e => !e.isPlayer && !e.isAlly).length;
            expect(has).toHaveBeenCalledTimes(markerLookups);
            expect(h.layer().ctx.calls.length).toBe(layerCalls);
        });

        it('an entity move composites the same layer without rescanning it', () => {
            const h = mount();
            const has = vi.spyOn(ExploredGrid.prototype, 'has');
            const layerCalls = h.layer().ctx.calls.length;

            h.store.entities.set([{ position: { x: 8, y: 8 }, isPlayer: true, isAlly: true }]);
            h.flush();

            expect(has.mock.calls.length).toBeLessThan(FLOOR_W * FLOOR_H);
            expect(h.layer().ctx.calls.length).toBe(layerCalls);
        });

        it('an explored-tile change does rescan, once', () => {
            const h = mount();
            const has = vi.spyOn(ExploredGrid.prototype, 'has');

            h.store.exploredTiles.set(exploredRoom(4));
            h.flush();

            expect(has.mock.calls.length).toBeGreaterThanOrEqual(FLOOR_W * FLOOR_H);
            const afterChange = has.mock.calls.length;

            vi.advanceTimersByTime(450);
            h.flush();
            expect(has.mock.calls.length - afterChange).toBeLessThan(FLOOR_W * FLOOR_H);
        });

        it('a new floor rebuilds the layer', () => {
            const h = mount();
            const has = vi.spyOn(ExploredGrid.prototype, 'has');

            h.store.terrainData.set(floorTerrain());
            h.flush();

            expect(has.mock.calls.length).toBeGreaterThanOrEqual(FLOOR_W * FLOOR_H);
            expect(flattened(h)).toEqual(legacyCalls(snapshot(h), true));
        });
    });

    describe('the element is resized only when the size changes', () => {
        it('a blink leaves width/height alone; a new floor size sets them', () => {
            const h = mount();
            expect(h.mainCanvas.width).toBe(FLOOR_W * PX);
            expect(h.mainCanvas.height).toBe(FLOOR_H * PX);

            const writes: string[] = [];
            const proto = HTMLCanvasElement.prototype;
            for (const prop of ['width', 'height'] as const) {
                const desc = Object.getOwnPropertyDescriptor(proto, prop)!;
                Object.defineProperty(h.mainCanvas, prop, {
                    configurable: true,
                    get() { return desc.get!.call(this); },
                    set(v: number) {
                        writes.push(prop);
                        desc.set!.call(this, v);
                    },
                });
            }

            // an even number of ticks, so the player dot is back on
            vi.advanceTimersByTime(450 * 4);
            h.flush();
            expect(writes).toEqual([]);

            const small = floorTerrain().slice(0, 20).map(col => col.slice(0, 16));
            h.store.terrainData.set(small);
            h.flush();
            expect(writes).toContain('width');
            expect(writes).toContain('height');
            expect(h.mainCanvas.width).toBe(20 * PX);
            expect(h.mainCanvas.height).toBe(16 * PX);
            expect(flattened(h)).toEqual(legacyCalls(snapshot(h), true));
        });
    });

    it('stops the blink interval on destroy', () => {
        const h = mount();
        expect(vi.getTimerCount()).toBeGreaterThan(0);
        h.fixture.destroy();
        expect(vi.getTimerCount()).toBe(0);
    });
});

describe('ExploredGrid', () => {
    it('answers the same as a Set of "x,y" keys', () => {
        const tiles = ['0,0', '3,7', '12,1', '39,23', '100,5'];
        const grid = new ExploredGrid(tiles);
        const set = new Set(tiles);
        for (let x = 0; x < 110; x++) {
            for (let y = 0; y < 30; y++) {
                expect(grid.has(x, y)).toBe(set.has(`${x},${y}`));
            }
        }
    });
});
