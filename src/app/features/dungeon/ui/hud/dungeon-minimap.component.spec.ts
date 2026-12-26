import { vi } from 'vitest';
// The turn-system barrel reaches the EventBus, which wraps a Phaser emitter.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import type { WritableSignal } from '@angular/core';
import { reflectComponentType, signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { MinimapReveal } from '../../../../shared/config/item-registry';
import { minimapRevealsFor } from '../../../../shared/config/item-registry';
import { BALANCE } from '../../../../shared/config/balance.config';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import type { DownedTeammate, MinimapStair, MinimapTrap, StandingTeammate } from '../../lib/turn-system';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import {
    DungeonMinimapComponent,
    ExploredGrid,
    MARKER_COLOURS,
    SECONDARY_BANDS,
    SECONDARY_FILLS,
    TEAMMATE_ARM,
    WALL_FILL,
} from './dungeon-minimap.component';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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
 * a frozen copy of the render as it stood before the split, with the one
 * pass added since: explored water, lava or chasm, striped in the kind's
 * colour (2026-12-09).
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
    const liquid: [number, number][] = [];
    for (let tx = 0; tx < tilesWide; tx++) {
        for (let ty = 0; ty < tilesHigh; ty++) {
            if (!exploredSet.has(`${tx},${ty}`)) continue;
            const tileType = s.terrainData?.[tx]?.[ty] ?? 0;
            if (tileType === 2 || tileType === 3) liquid.push([tx, ty]);
            if (tileType !== 0) continue;
            ctx.fillRect(tx * PX, ty * PX, PX, PX);
        }
    }
    if (liquid.length > 0) {
        ctx.fillStyle = '#4f8cff';
        for (const [tx, ty] of liquid) {
            ctx.fillRect(tx * PX, ty * PX, PX, 2);
            ctx.fillRect(tx * PX, ty * PX + 3, PX, 2);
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
    const armDown = PX * 0.75;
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
    standing: StandingTeammate[];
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
        // Standing teammates have a describe of their own; none here keeps
        // the legacy oracle call for call.
        standing: [],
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

type Instant = (key: string, params?: Record<string, unknown>) => string;

function mount(state: MinimapState = representativeState(), instant: Instant = key => key): Harness {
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
        standing: signal(state.standing),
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
                    // Buried items have their own spec (buried-minimap.spec.ts);
                    // none here keeps the legacy oracle call for call.
                    minimapBuried: signal([]),
                    // Unfound traps likewise (goggle-specs-minimap.spec.ts).
                    minimapHiddenTraps: signal([]),
                    downedTeammates: store.downed,
                    standingTeammates: store.standing,
                },
            },
            { provide: TranslationService, useValue: { instant } },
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

/** The wall layer's most recent paint (it opens on the wall fill), less its own clear of a blank layer. */
function lastLayerPaint(ctx: RecordingContext): Call[] {
    let start = ctx.calls.length - 1;
    while (start >= 0 && !(ctx.calls[start][0] === 'fillStyle' && ctx.calls[start][1] === WALL_FILL)) start--;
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
        standing: h.store.standing(),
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
            // and it is a real floor: walls, the pond, and every marker family
            const kinds = new Set(flattened(h).map(c => c[0]));
            for (const k of ['fillRect', 'arc', 'strokeRect', 'moveTo']) expect(kinds).toContain(k);
            expect(flattened(h)).toContainEqual(['fillStyle', SECONDARY_FILLS.water]);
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

        it('with Y-Ray Specs held by the leader: no item or foe, explored ground or not (doc 06 §3.12)', () => {
            const state = representativeState();
            state.entities[0] = { ...state.entities[0], heldItem: 'yray_specs' };
            const h = mount(state);
            const seen = snapshot(h);
            // The map the leader would have had with no items and no foes on
            // the floor at all: the team, stairs, traps and walls are untouched.
            const hidden = { ...seen, items: [], entities: seen.entities.filter(e => e.isPlayer || e.isAlly) };
            expect(flattened(h)).toEqual(legacyCalls(hidden, true));
            expect(flattened(h)).not.toEqual(legacyCalls(seen, true));
            expect(flattened(h)).not.toContainEqual(['fillStyle', MARKER_COLOURS.item]);
            expect(flattened(h)).not.toContainEqual(['fillStyle', MARKER_COLOURS.foe]);
        });

        it('Y-Ray Specs on an ally, or on a Klutz leader, hide nothing', () => {
            const ally = representativeState();
            ally.entities[1] = { ...ally.entities[1], heldItem: 'yray_specs' };
            const onAlly = mount(ally);
            expect(flattened(onAlly)).toEqual(legacyCalls(snapshot(onAlly), true));

            const klutz = representativeState();
            klutz.entities[0] = {
                ...klutz.entities[0],
                heldItem: 'yray_specs',
                stats: { ability: 'Klutz' },
            } as Entity;
            const h = mount(klutz);
            expect(flattened(h)).toEqual(legacyCalls(snapshot(h), true));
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

// ── The plate (layout B of #3114) ───────────────────────────────────────

/** Every stylesheet Angular has put in the document that mentions `marker`. */
function sheetsContaining(marker: string): string {
    return Array.from(document.querySelectorAll('style'), style => style.textContent ?? '')
        .filter(text => text.includes(marker))
        .join('\n');
}

/** The body of the first rule for `selector`, its encapsulation attribute and all. */
function emittedRule(selector: string): string {
    const css = sheetsContaining('.minimap-plate');
    const escaped = selector.replace(/[.]/g, '\\.');
    const body = new RegExp(`(?:^|[}\\s])${escaped}(?:\\[[^\\]]+\\])*\\s*\\{([^}]*)\\}`).exec(css)?.[1];
    expect(body, `${selector} was emitted`).toBeDefined();
    return body!;
}

describe('DungeonMinimapComponent: the map plate', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    function host(h: Harness): HTMLElement {
        return h.fixture.nativeElement as HTMLElement;
    }

    it('sits the canvas, alone, in the map button on a plate of the family that hugs it', () => {
        const h = mount();
        // The boss camera and the e2e probe find the map by this name.
        expect(reflectComponentType(DungeonMinimapComponent)?.selector).toBe('app-dungeon-minimap');
        const plate = host(h).querySelector('.minimap-plate')!;
        // The button (the walk-to press, owner 2026-12-04), then its two
        // screen-reader lines: the hint and the cursor's live line.
        const button = plate.firstElementChild!;
        expect(button.matches('button.map-button.lib-game-btn')).toBe(true);
        expect(button.children).toHaveLength(1);
        expect(button.firstElementChild).toBe(h.mainCanvas);
        expect([...plate.children].slice(1).every(child => child.matches('span.sr-only'))).toBe(true);

        const rule = emittedRule('.minimap-plate');
        expect(rule).toMatch(/background:\s*var\(--dhud-plate-bg\)/);
        expect(rule).toMatch(/border:\s*1px solid var\(--dhud-frame-soft\)/);
        expect(rule).toMatch(/border-radius:\s*12px/);
        expect(rule).toMatch(/width:\s*fit-content/);
    });

    it('rings every mark in the outline token and gives the canvas no fill or border', () => {
        mount();
        const canvas = emittedRule('.minimap-canvas');
        expect(canvas).toMatch(/background:\s*transparent/);
        expect(canvas).not.toMatch(/border/);
        // Four hard one-pixel drops, chained: right, left, down, up.
        const drops = [...canvas.matchAll(/drop-shadow\(([^()]*)var\(--dhud-map-outline\)\)/g)].map(m =>
            m[1].trim(),
        );
        expect(drops).toEqual(['1px 0 0', '-1px 0 0', '0 1px 0', '0 -1px 0']);
    });

    it('leaves the plate in place while the Blinder blanks the map, with the reason on a panel', () => {
        const state = representativeState();
        state.entities[0] = { ...state.entities[0], statuses: [{ type: 'blinker' }] };
        const h = mount(state);
        expect(host(h).querySelector('.minimap-plate canvas')).toBe(h.mainCanvas);
        const notice = host(h).querySelector('.xray-tag')!;
        expect(notice.getAttribute('role')).toBe('status');
        expect(notice.textContent?.trim()).toBe('story.dungeon.status.blinker-map');
    });

    it('puts the Specs notice on a panel of its own under the plate, still a status', () => {
        const state = representativeState();
        state.entities[0] = { ...state.entities[0], heldItem: 'xray_specs' };
        const h = mount(state);
        const notice = host(h).querySelector('.xray-tag')!;
        expect(notice.getAttribute('role')).toBe('status');
        expect(notice.textContent?.trim()).toBe('story.dungeon.specs.xray-active');
        expect(notice.closest('.minimap-plate')).toBeNull();
        expect(notice.previousElementSibling?.classList.contains('minimap-plate')).toBe(true);

        const rule = emittedRule('.xray-tag');
        expect(rule).toMatch(/background:\s*var\(--dhud-panel-bg\)/);
        expect(rule).toMatch(/border:\s*1px solid var\(--dhud-frame-soft\)/);
        expect(rule).toMatch(/(?:^|[;\s])color:\s*var\(--pmd-gold\)/);
        // Design space: the font on --ui-font-scale, an explicit line box.
        expect(rule).toMatch(/font-size:\s*calc\(11px \* var\(--ui-font-scale, 1\)\)/);
        expect(rule).toMatch(/line-height:\s*1\.2(?:;|\s|$)/);
        // Bare text needed a shadow to read; on a panel it does not.
        expect(rule).not.toMatch(/text-shadow/);
    });

    it('says why the items and foes are gone while the leader wears Y-Ray Specs', () => {
        const state = representativeState();
        state.entities[0] = { ...state.entities[0], heldItem: 'yray_specs' };
        const h = mount(state);
        const notice = host(h).querySelector('.xray-tag')!;
        expect(notice.getAttribute('role')).toBe('status');
        expect(notice.textContent?.trim()).toBe('story.dungeon.status.y-ray-map');
        // The cursor never names what the map does not draw: a foe and an
        // item on walked ground read as the floor under them.
        const thingAt = (tile: { x: number; y: number }) =>
            (h.fixture.componentInstance as never as {
                thingAt(t: { x: number; y: number }, l: { x: number; y: number }): string;
            }).thingAt(tile, { x: 5, y: 4 });
        expect(thingAt({ x: 10, y: 10 })).toBe('floor');
        expect(thingAt({ x: 4, y: 9 })).toBe('floor');
        expect(thingAt({ x: 6, y: 4 })).toBe('ally');
        // The Blinder's line wins over it: there is no map to explain.
        h.store.entities.set([{ ...state.entities[0], statuses: [{ type: 'blinker' }] }, ...state.entities.slice(1)]);
        h.flush();
        expect(host(h).querySelector('.xray-tag')?.textContent?.trim()).toBe('story.dungeon.status.blinker-map');
    });

    it('no notice without the Specs or the Blinder', () => {
        const h = mount();
        expect(host(h).querySelector('.xray-tag')).toBeNull();
    });

    it('takes the three sizes M cycles (doc 69 §3 [C]): large, small, and hidden with its notices kept', () => {
        const state = representativeState();
        state.entities[0] = { ...state.entities[0], heldItem: 'xray_specs' };
        const h = mount(state);
        const plate = () => host(h).querySelector('.minimap-plate')!;
        expect(plate().classList.contains('small')).toBe(false);
        expect(plate().classList.contains('hidden')).toBe(false);

        h.fixture.componentRef.setInput('size', 'small');
        h.flush();
        expect(plate().classList.contains('small')).toBe(true);
        const small =
            /\.minimap-plate\.small(?:\[[^\]]+\])*\s+\.minimap-canvas(?:\[[^\]]+\])*\s*\{([^}]*)\}/.exec(
                sheetsContaining('.minimap-plate'),
            )?.[1] ?? '';
        expect(small).toMatch(/max-width:\s*360px/);
        expect(small).toMatch(/max-height:\s*240px/);

        h.fixture.componentRef.setInput('size', 'hidden');
        h.flush();
        expect(plate().classList.contains('hidden')).toBe(true);
        expect(emittedRule('.minimap-plate.hidden')).toMatch(/display:\s*none/);
        // Hiding the map never hides why the map looks the way it does.
        expect(host(h).querySelector('.xray-tag')?.getAttribute('role')).toBe('status');
    });
});

// ── Water, lava and chasms ──────────────────────────────────────────────

/**
 * The map draws the floor's secondary terrain (owner 2026-12-09, after
 * "the stairs are walled off by water"): a player whose way is cut by a
 * lake has to be able to see the lake. Explored tiles only, striped in the
 * dungeon kind's colour, in the static layer under every marker, and named
 * in words by the cursor.
 */
describe('DungeonMinimapComponent: secondary terrain', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    /** The fillRects the layer's last paint made in `colour`. */
    function rectsIn(h: Harness, colour: string): Call[] {
        const paint = lastLayerPaint(h.layer().ctx);
        const rects: Call[] = [];
        let fill: unknown = null;
        for (const call of paint) {
            if (call[0] === 'fillStyle') fill = call[1];
            else if (call[0] === 'fillRect' && fill === colour) rects.push(call);
        }
        return rects;
    }

    /** The two bands of tile (x, y). */
    function stripes(x: number, y: number): Call[] {
        return SECONDARY_BANDS.map(([top, height]) => ['fillRect', x * PX, y * PX + top, PX, height]);
    }

    /** The representative floor with a river at x = 16..19 on the corridor's rows, explored or not. */
    function riverState(): MinimapState {
        const state = representativeState();
        state.terrainData = floorTerrain().map((column, x) =>
            column.map((t, y) => (x >= 16 && x <= 22 && y >= 7 && y <= 9 ? 2 : t)),
        );
        return state;
    }

    it('stripes every explored water tile in the water colour, and no unexplored one', () => {
        const h = mount(riverState());
        const rects = rectsIn(h, SECONDARY_FILLS.water);
        // The pond (x 6-8, y 5-6) and the explored stretch of river (x 16-19, y 7-9)
        const expected: Call[] = [];
        for (let x = 0; x < FLOOR_W; x++) {
            for (let y = 0; y < FLOOR_H; y++) {
                const pond = x >= 6 && x <= 8 && y >= 5 && y <= 6;
                const river = x >= 16 && x <= 19 && y >= 7 && y <= 9;
                if (pond || river) expected.push(...stripes(x, y));
            }
        }
        expect(rects).toEqual(expected);
        // x 20-22 is river nobody has walked to yet
        expect(rects).not.toContainEqual(stripes(20, 8)[0]);
    });

    it('draws it under every marker: it is in the composited layer, never the marker pass', () => {
        const h = mount(riverState());
        const frame = lastFrame(h.main);
        expect(frame).not.toContainEqual(['fillStyle', SECONDARY_FILLS.water]);
        const at = frame.findIndex(c => c[0] === 'drawImage');
        expect(at).toBeGreaterThan(0);
        expect(frame.findIndex(c => c[0] === 'arc')).toBeGreaterThan(at);
    });

    it.each(['lava', 'chasm'] as const)('a %s dungeon stripes the same tiles in its own colour, and the layer repaints for it', kind => {
        const h = mount(riverState());
        const water = rectsIn(h, SECONDARY_FILLS.water);
        h.fixture.componentRef.setInput('secondaryTerrain', kind);
        h.flush();
        expect(rectsIn(h, SECONDARY_FILLS[kind])).toEqual(water);
        expect(rectsIn(h, SECONDARY_FILLS.water)).toEqual([]);
    });

    it("the generator's own chasm tile is the floor's secondary kind too, as the engine reads it", () => {
        const state = representativeState();
        state.terrainData = floorTerrain().map((column, x) => column.map((t, y) => (x === 10 && y === 10 ? 3 : t)));
        const h = mount(state);
        expect(rectsIn(h, SECONDARY_FILLS.water)).toContainEqual(stripes(10, 10)[0]);
    });

    it('a floor with no secondary terrain sets no second fill at all', () => {
        const state = representativeState();
        state.terrainData = floorTerrain().map(column => column.map(t => (t === 2 ? 1 : t)));
        const h = mount(state);
        expect(lastLayerPaint(h.layer().ctx).filter(c => c[0] === 'fillStyle')).toEqual([['fillStyle', WALL_FILL]]);
    });

    it('the cursor names it, by the kind, in words', () => {
        const h = mount(riverState());
        const thingAt = (tile: { x: number; y: number }) =>
            (h.fixture.componentInstance as never as {
                thingAt(t: { x: number; y: number }, l: { x: number; y: number }): string;
            }).thingAt(tile, { x: 5, y: 4 });
        expect(thingAt({ x: 7, y: 5 })).toBe('water');
        expect(thingAt({ x: 17, y: 8 })).toBe('water');
        expect(thingAt({ x: 21, y: 8 })).toBe('unexplored');
        expect(thingAt({ x: 4, y: 4 })).toBe('floor');
        expect(thingAt({ x: 2, y: 2 })).toBe('wall');
        h.fixture.componentRef.setInput('secondaryTerrain', 'lava');
        h.flush();
        expect(thingAt({ x: 7, y: 5 })).toBe('lava');
    });
});

// ── The palette over any floor ──────────────────────────────────────────

/**
 * The map's colours, held where they are drawn. The floor under the plate
 * can be anything; for these light marks the worst floor is PURE WHITE (a
 * snow tileset), where the plate composites to #565b6b and the red, blue and
 * orange marks fall under 3:1 against it. So each mark is held (1.4.11,
 * 3:1) against the outline the canvas's filter rings it with, the outline
 * against the plate over white, and every mark against the plate over a
 * black floor, where the outline is no help.
 */
describe('the minimap palette over a white and a black floor', () => {
    type Rgb = [number, number, number];
    type Rgba = [number, number, number, number];

    const STYLES = readFileSync(join(import.meta.dirname, '../../../../../styles.scss'), 'utf8');

    function raw(name: string): string {
        const value = new RegExp(`^\\s*--${name}:\\s*([^;]+);`, 'm').exec(STYLES)?.[1];
        expect(value, `styles.scss declares --${name}`).toBeDefined();
        return value!.trim();
    }

    function rgba(value: string): Rgba {
        const hex = /^#([0-9a-f]{6})$/i.exec(value)?.[1];
        if (hex) return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)).concat(1) as Rgba;
        const parts = /^rgba\(([^)]+)\)$/.exec(value)?.[1].split(',').map(Number);
        expect(parts, `${value} is #rrggbb or rgba()`).toHaveLength(4);
        return parts as Rgba;
    }

    function over([r, g, b, a]: Rgba, under: Rgb): Rgb {
        return [r, g, b].map((channel, i) => channel * a + under[i] * (1 - a)) as Rgb;
    }

    function luminance([r, g, b]: Rgb): number {
        const linear = (channel: number) => {
            const c = channel / 255;
            return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    }

    function contrast(a: Rgb, b: Rgb): number {
        const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
    }

    /**
     * A translucent fill as the filter leaves it: each of the four chained
     * drops lays the outline, at the fill's own alpha, under what is
     * already there, so a wall's interior darkens a little at every step
     * before it meets the plate.
     */
    function throughOutline([r, g, b, a]: Rgba, outline: Rgb, under: Rgb): Rgb {
        let colour: Rgb = [r * a, g * a, b * a];
        let alpha = a;
        for (let drop = 0; drop < 4; drop++) {
            const shadow = (1 - alpha) * alpha;
            colour = colour.map((c, i) => c + shadow * outline[i]) as Rgb;
            alpha += shadow;
        }
        return colour.map((c, i) => c + (1 - alpha) * under[i]) as Rgb;
    }

    const WHITE: Rgb = [255, 255, 255];
    const BLACK: Rgb = [0, 0, 0];
    const PLATE = rgba(raw('dhud-plate-bg'));
    const ON_WHITE = over(PLATE, WHITE);
    const ON_BLACK = over(PLATE, BLACK);
    const OUTLINE = over(rgba(raw('dhud-map-outline')), WHITE);
    const MARKERS = Object.entries(MARKER_COLOURS).map(([name, hex]) => [name, over(rgba(hex), WHITE)] as const);

    it('composites the plate over white to the colour the comments name', () => {
        expect(ON_WHITE.map(Math.round)).toEqual([86, 91, 107]);
    });

    it('draws the outline opaque, so a ring is the same colour on every floor', () => {
        expect(rgba(raw('dhud-map-outline'))[3]).toBe(1);
    });

    it.each(MARKERS)('the %s mark holds 3:1 against the outline that rings it', (_name, colour) => {
        expect(contrast(colour, OUTLINE)).toBeGreaterThanOrEqual(3);
    });

    it.each(MARKERS)('the %s mark holds 3:1 against the plate over a black floor', (_name, colour) => {
        expect(contrast(colour, ON_BLACK)).toBeGreaterThanOrEqual(3);
    });

    it('the outline holds 3:1 against the plate over a white floor', () => {
        expect(contrast(OUTLINE, ON_WHITE)).toBeGreaterThanOrEqual(3);
    });

    const LIQUIDS = Object.entries(SECONDARY_FILLS).map(([kind, hex]) => [kind, over(rgba(hex), WHITE)] as const);

    it.each(LIQUIDS)('%s holds 3:1 against the outline between its stripes', (_kind, colour) => {
        expect(contrast(colour, OUTLINE)).toBeGreaterThanOrEqual(3);
    });

    it.each(LIQUIDS)('%s holds 3:1 against the plate over a black floor', (_kind, colour) => {
        expect(contrast(colour, ON_BLACK)).toBeGreaterThanOrEqual(3);
    });

    // Not the only cue (the stripes are, and the cursor's words), but a
    // lake must not read as a pale wall at a glance.
    it.each(LIQUIDS)('%s reads apart from an explored wall: 2.5:1 against its fill', (_kind, colour) => {
        expect(contrast(colour, over(rgba(WALL_FILL), WHITE))).toBeGreaterThanOrEqual(2.5);
    });

    it('an explored wall, darkened by its own outline, holds 3:1 against the plate on both floors', () => {
        const wall = rgba(WALL_FILL);
        expect(contrast(throughOutline(wall, OUTLINE, ON_WHITE), ON_WHITE)).toBeGreaterThanOrEqual(3);
        expect(contrast(throughOutline(wall, OUTLINE, ON_BLACK), ON_BLACK)).toBeGreaterThanOrEqual(3);
    });
});

/** The English pack, read and interpolated as the app's TranslationService does. */
function englishInstant(): Instant {
    const pack = JSON.parse(readFileSync(join(process.cwd(), 'public/i18n/en.json'), 'utf8')) as Record<string, unknown>;
    return (key, params = {}) => {
        let node: unknown = pack;
        for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
        if (typeof node !== 'string') return key;
        return node.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, name: string) => String(params[name] ?? ''));
    };
}

describe('DungeonMinimapComponent: walk to a spot (owner 2026-12-04)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    function parts(h: Harness) {
        const root = h.fixture.nativeElement as HTMLElement;
        const button = root.querySelector<HTMLButtonElement>('button.map-button')!;
        const walks: { x: number; y: number }[] = [];
        h.fixture.componentInstance.walk.subscribe(tile => walks.push(tile));
        const key = (k: string) => {
            const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
            button.dispatchEvent(event);
            h.flush();
            return event;
        };
        /** Enter or Space on the focused map, or the focus pad's A: a click with no pointer (detail 0). */
        const press = () => {
            button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
        };
        const live = () => root.querySelector('[aria-live="polite"]')!.textContent!.trim();
        return { root, button, walks, key, press, live };
    }

    it('is a named button on the plate, in the map focus group, described by its hint', () => {
        const h = mount();
        const { root, button } = parts(h);
        expect(root.querySelector('[data-hud-group="map"]')).toBe(root.querySelector('.minimap-plate'));
        expect(button.getAttribute('aria-label')).toBe('dungeon.hud.map.label');
        const hint = root.querySelector(`#${button.getAttribute('aria-describedby')}`)!;
        expect(hint.textContent?.trim()).toBe('dungeon.hud.map.hint');
        // The host lets presses through to the game; the button takes them.
        expect(emittedRule('.map-button')).toMatch(/pointer-events:\s*auto/);
    });

    it('focus lands on the map with no cursor, and the arrows do nothing until Enter opts in (doc 86 §2.3)', () => {
        const h = mount();
        const { button, key, press, walks } = parts(h);
        button.focus();
        h.flush();
        expect(h.fixture.componentInstance.cursor()).toBeNull();
        // Not answered: the overlay's pad step and the walker (held by
        // focus mode) are left the arrow, and nothing moves on the map.
        for (const arrow of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) {
            expect(key(arrow).defaultPrevented, arrow).toBe(false);
        }
        expect(h.fixture.componentInstance.cursor()).toBeNull();
        // Escape with no cursor up is not the map's: it leaves focus mode.
        expect(key('Escape').defaultPrevented).toBe(false);
        // Enter, Space or A (a click with no pointer) opts in, on the leader,
        // and walks nowhere.
        press();
        h.flush();
        expect(h.fixture.componentInstance.cursor()).toEqual({ x: 5, y: 4 });
        expect(walks).toEqual([]);
    });

    it('Escape (or B, through optOut) puts the cursor away and keeps focus on the map', () => {
        const h = mount();
        const { button, key, press } = parts(h);
        button.focus();
        press();
        key('ArrowRight');
        expect(h.fixture.componentInstance.cursor()).toEqual({ x: 6, y: 4 });
        const escape = key('Escape');
        expect(escape.defaultPrevented, 'the map\'s Escape, not focus mode\'s').toBe(true);
        expect(h.fixture.componentInstance.cursor()).toBeNull();
        expect(document.activeElement).toBe(button);
        // Back on the leader when opted in again; optOut says when it had nothing to do.
        press();
        expect(h.fixture.componentInstance.cursor()).toEqual({ x: 5, y: 4 });
        expect(h.fixture.componentInstance.optOut()).toBe(true);
        expect(h.fixture.componentInstance.optOut()).toBe(false);
    });

    it('opted in, the arrows move the cursor over the explored map', () => {
        const h = mount();
        const { button, key, press } = parts(h);
        expect(h.fixture.componentInstance.cursor()).toBeNull();
        button.focus();
        press();
        h.flush();
        expect(h.fixture.componentInstance.cursor()).toEqual({ x: 5, y: 4 });
        const right = key('ArrowRight');
        expect(right.defaultPrevented).toBe(true);
        key('ArrowDown');
        expect(h.fixture.componentInstance.cursor()).toEqual({ x: 6, y: 5 });
        // The room's top wall ring is row 2; above it is unexplored.
        key('ArrowUp');
        key('ArrowUp');
        key('ArrowUp');
        key('ArrowUp');
        expect(h.fixture.componentInstance.cursor()).toEqual({ x: 6, y: 2 });
        // Not an arrow: left for the button (Enter clicks it) and the overlay.
        expect(key('Enter').defaultPrevented).toBe(false);
        button.blur();
        h.flush();
        expect(h.fixture.componentInstance.cursor()).toBeNull();
    });

    it('Enter, Space or A walks to the cursor; never to the leader’s own tile', () => {
        const h = mount();
        const { button, key, press, walks } = parts(h);
        button.focus();
        h.flush();
        // The first press opts in; the next, on the leader, walks nowhere.
        press();
        press();
        expect(walks).toEqual([]);
        key('ArrowRight');
        key('ArrowRight');
        press();
        expect(walks).toEqual([{ x: 7, y: 4 }]);
    });

    it('a click or a tap walks to the tile under it, measured off the canvas box', () => {
        const h = mount();
        const { button, walks } = parts(h);
        // 40 x 24 tiles at 6 px is a 240 x 144 bitmap, drawn here at half size.
        vi.spyOn(h.mainCanvas, 'getBoundingClientRect').mockReturnValue(
            { left: 10, top: 20, width: 120, height: 72, right: 130, bottom: 92, x: 10, y: 20, toJSON: () => ({}) } as DOMRect,
        );
        button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: 10 + 3 * 12 + 1, clientY: 20 + 3 * 10 + 1 }));
        expect(walks).toEqual([{ x: 12, y: 10 }]);
        // A mouse press never takes focus: Space stays the game's attack.
        const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        button.dispatchEvent(down);
        expect(down.defaultPrevented).toBe(true);
    });

    it('draws the cursor as four corner brackets round its tile, over everything, only while it is up', () => {
        const h = mount();
        const { button, press } = parts(h);
        button.focus();
        press();
        h.flush();
        const frame = lastFrame(h.main);
        const at = frame.findIndex(call => call[0] === 'strokeStyle' && call[1] === MARKER_COLOURS.cursor);
        expect(at).toBeGreaterThan(0);
        const cursor = frame.slice(at);
        // The leader on (5, 4): the box spans tiles 4-6 by 3-5.
        expect(cursor).toContainEqual(['moveTo', 4 * PX + PX, 3 * PX]);
        expect(cursor).toContainEqual(['lineTo', 4 * PX, 3 * PX]);
        expect(cursor).toContainEqual(['lineTo', 7 * PX, 6 * PX]);
        expect(cursor.at(-1)).toEqual(['stroke']);
        expect(cursor.filter(call => call[0] === 'moveTo')).toHaveLength(4);

        button.blur();
        h.flush();
        expect(lastFrame(h.main)).not.toContainEqual(['strokeStyle', MARKER_COLOURS.cursor]);
    });

    it('is disabled, and drops its cursor, when the leader is blinded', () => {
        const h = mount();
        const { button, key, press, walks } = parts(h);
        button.focus();
        press();
        h.flush();
        key('ArrowRight');
        expect(h.fixture.componentInstance.cursor()).toEqual({ x: 6, y: 4 });
        const [leader, ...rest] = h.store.entities();
        h.store.entities.set([{ ...leader, statuses: [{ type: 'blinker' }] }, ...rest]);
        h.flush();
        expect(button.disabled).toBe(true);
        expect(h.fixture.componentInstance.cursor()).toBeNull();
        press();
        expect(walks).toEqual([]);
    });

    it('says where the cursor is from the leader and what the map shows there', () => {
        const h = mount(representativeState(), englishInstant());
        const { button, key, live, press } = parts(h);
        button.focus();
        press();
        h.flush();
        expect(live()).toBe('You are here');
        key('ArrowRight');
        expect(live()).toBe('1 east: a teammate');
        for (let i = 0; i < 6; i++) key('ArrowRight');
        for (let i = 0; i < 7; i++) key('ArrowDown');
        // (12, 11): the stairs.
        expect(live()).toBe('7 east, 7 south: the stairs');
        key('ArrowLeft');
        key('ArrowLeft');
        key('ArrowLeft');
        // (9, 11): a trap found.
        expect(live()).toBe('4 east, 7 south: a trap');
        key('ArrowUp');
        expect(live()).toBe('4 east, 6 south: open ground');
        for (let i = 0; i < 10; i++) key('ArrowLeft');
        // Past the room's floor to its west wall ring (x 2).
        expect(live()).toBe('3 west, 6 south: a wall');
    });
});

describe('DungeonMinimapComponent: teammates', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    /** What the last frame painted, one entry a mark: its style, how it was painted and its first point. */
    function marks(h: Harness): { how: 'fill' | 'stroke'; colour: string; at: number[]; shape: string }[] {
        const out: { how: 'fill' | 'stroke'; colour: string; at: number[]; shape: string }[] = [];
        let fill = '';
        let stroke = '';
        let path: Call[] = [];
        for (const call of lastFrame(h.main)) {
            const [name, ...args] = call;
            if (name === 'fillStyle') fill = args[0] as string;
            else if (name === 'strokeStyle') stroke = args[0] as string;
            else if (name === 'beginPath') path = [];
            else if (name === 'arc' || name === 'moveTo' || name === 'lineTo') path.push(call);
            else if (name === 'fill' || name === 'stroke') {
                out.push({
                    how: name,
                    colour: name === 'fill' ? fill : stroke,
                    at: path[0].slice(1, 3) as number[],
                    shape: path.map(step => step[0]).join(' '),
                });
            }
        }
        return out;
    }
    const DIAMOND = 'moveTo lineTo lineTo lineTo';
    /** The top point of the diamond on a tile. */
    const topOf = (x: number, y: number) => [x * PX + PX / 2, y * PX + PX / 2 - TEAMMATE_ARM];
    const withMates = (change: Partial<MinimapState>) => mount({ ...representativeState(), downed: [], ...change });

    it('draws a standing one as a solid diamond and a fallen one as a hollow one', () => {
        const h = withMates({
            standing: [{ peerId: 'p1', x: 12, y: 8 }],
            downed: [{ peerId: 'p2', name: 'Pip', x: 9, y: 8 }],
        });
        const diamonds = marks(h).filter(mark => mark.shape === DIAMOND);
        expect(diamonds).toEqual([
            { how: 'stroke', colour: MARKER_COLOURS.downed, at: topOf(9, 8), shape: DIAMOND },
            { how: 'fill', colour: MARKER_COLOURS.teammate, at: topOf(12, 8), shape: DIAMOND },
        ]);
        // A 1.5px line round it leaves a hole of over two pixels, so solid and
        // hollow tell apart with the colour stripped out.
        expect(TEAMMATE_ARM * Math.SQRT2 - 1.5).toBeGreaterThan(2);
    });

    it('draws both above an item and the stairs, and you above both', () => {
        const h = withMates({
            entities: [{ position: { x: 4, y: 9 }, isPlayer: true, isAlly: false }],
            items: [{ x: 4, y: 9 }],
            traps: [],
            stairs: [{ x: 4, y: 9, hidden: false }],
            standing: [{ peerId: 'p1', x: 4, y: 9 }],
            downed: [{ peerId: 'p2', name: 'Pip', x: 4, y: 9 }],
        });
        expect(marks(h).map(mark => mark.colour)).toEqual([
            MARKER_COLOURS.item,
            MARKER_COLOURS.downed,
            MARKER_COLOURS.teammate,
            MARKER_COLOURS.player,
        ]);
        const frame = lastFrame(h.main).map(call => call[0]);
        expect(frame.indexOf('strokeRect')).toBeLessThan(frame.lastIndexOf('stroke'));
    });

    it('shows one on ground you have not walked, and nothing else that is there', () => {
        const h = withMates({
            standing: [{ peerId: 'p1', x: 33, y: 18 }],
            items: [{ x: 32, y: 18 }],
            traps: [{ x: 33, y: 17, trapType: 'mud' }],
            stairs: [{ x: 33, y: 19, hidden: false }],
        });
        const there = marks(h).filter(mark => mark.at[0] > 30 * PX);
        expect(there).toEqual([{ how: 'fill', colour: MARKER_COLOURS.teammate, at: topOf(33, 18), shape: DIAMOND }]);
        expect(lastFrame(h.main).some(call => call[0] === 'strokeRect')).toBe(false);
        // The foe at 34,18 (representativeState) is beside them and stays hidden.
        expect(marks(h).filter(mark => mark.colour === MARKER_COLOURS.foe)).toHaveLength(1);
    });

    it('follows them, and is gone when they leave the floor or the leader is blinded', () => {
        const h = withMates({ standing: [{ peerId: 'p1', x: 12, y: 8 }] });
        const at = () => marks(h).filter(mark => mark.shape === DIAMOND).map(mark => mark.at);
        h.store.standing.set([{ peerId: 'p1', x: 13, y: 8 }]);
        h.flush();
        expect(at()).toEqual([topOf(13, 8)]);
        h.store.standing.set([]);
        h.flush();
        expect(at()).toEqual([]);
        h.store.standing.set([{ peerId: 'p1', x: 13, y: 8 }]);
        h.store.entities.set([{ position: { x: 5, y: 4 }, isPlayer: true, isAlly: true, statuses: [{ type: 'blinker' }] }]);
        h.flush();
        expect(at()).toEqual([]);
    });

    it('the cursor stops on one past the explored map, names it, and Enter walks there', () => {
        // Your row, past the corridor you have walked (it ends at x 19).
        const h = withMates({ standing: [{ peerId: 'p1', x: 25, y: 4 }] });
        const button = (h.fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.map-button')!;
        const walked: unknown[] = [];
        h.fixture.componentInstance.walk.subscribe(tile => walked.push(tile));
        button.click(); // Enter, Space or A: opts in, on the leader at 5,4
        const right = () => {
            button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
            h.flush();
        };
        for (let x = 5; x < 15; x++) right();
        expect(h.fixture.componentInstance.cursor()).toEqual({ x: 15, y: 4 });
        right();
        expect(h.fixture.componentInstance.cursor()).toEqual({ x: 25, y: 4 });
        // The stub returns keys, so ask the words' own rule for the thing.
        const thing = (h.fixture.componentInstance as unknown as {
            thingAt(tile: { x: number; y: number }, leader: { x: number; y: number }): string;
        }).thingAt({ x: 25, y: 4 }, { x: 5, y: 4 });
        expect(thing).toBe('ally');
        button.click();
        expect(walked).toEqual([{ x: 25, y: 4 }]);
    });
});
