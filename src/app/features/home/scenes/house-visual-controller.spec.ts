import { afterEach, describe, expect, it, vi } from 'vitest';
import HOUSE_ACCEPTANCE from '../../../../../docs/art/house-redraw-2015/accepted/acceptance.json';
import { TestEventEmitter } from '../../../../testing/phaser.mock';
import { newYorkTime } from '../../../../testing/civil-time';
import { HOME_STYLES } from '../../../shared/config/home/home-style.config';
import { drawableHouse, getHouse, houseForTier } from '../../../shared/config/home/house-registry';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import { sheetFrameName } from '../../../shared/lib/rendering/sheet-manifest';
import type { SheetEntry } from '../../../shared/lib/rendering/sheet-manifest';
import { houseSheetUsable } from '../lib/house-visual';
import type { ResolvedHouseVisual } from '../lib/house-visual';
import { EXTERIOR_ID } from '../../../shared/lib/home-layout/placement';
import { lightingAtTime } from '../../../shared/lib/lighting/lighting-clock';
import { canvasFixture, LightingSpriteFixture, sceneFixture } from '../../../shared/lib/lighting/lighting-test-fixtures';
import { lightingCache } from '../../../shared/lib/lighting/lighting-textures';
import type { TownLightingService } from '../../../core/services/scene-lighting/town-lighting.service';
import { belowTextureKey } from '../../../core/scenes/district-kit/district-descriptor';
import type { DistrictDescriptor } from '../../../core/scenes/district-kit/district-descriptor';
import { DistrictLighting } from '../../../core/scenes/district-kit/district-lighting';
import { HouseVisualController } from './house-visual-controller';
import type { HouseDoorPlayback, HouseVisualSprite } from './house-visual-controller';
import { CELL_PX, buildInteriorSet, yardPaneHouseDepth } from './interior-set';
import type { YardGroundArt } from './interior-set';
import { HOUSE_LIGHTING, PLOT_LIGHTING, litPlotDescriptor, plotStructureTarget } from './plot-lighting';
import { PlotScene } from './plot.scene';
import { terrainFor } from '../../../shared/config/terrain-registry';
import { showHouseFor } from '../config/friend-plots';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
afterEach(() => vi.restoreAllMocks());

/**
 * The authored house's door and night flicker, mounted twice — the camp's
 * structure and the yard pane's facade — and driven by one scene-owned
 * controller per staging. Every scene method here is the REAL one, called on
 * a stand-in that carries only what it reads.
 */

const methods = PlotScene.prototype as unknown as {
    enterInterior(opts?: { door?: boolean }): Promise<void>;
    shutDoorAfterReveal(stage: { generation: number; owner: number }): void;
    resetVisitState(): void;
    onDistrictCreate(): Promise<void>;
    createStructure(): Promise<void>;
    yardGroundArt(room: object): YardGroundArt;
    loadYardArt(): Promise<boolean>;
    home3dYardFacts(): { house: { visual?: ResolvedHouseVisual; structure?: string; intended?: string } | null } | null;
    viewStructure(): HouseDef;
};

const DAY = 'House_Normal_V2.None', NIGHT = 'House_Normal_V2.Night';
const DAY_KEY = `sheet:objects:${DAY}`, NIGHT_KEY = `sheet:objects:${NIGHT}`;
const V2 = getHouse('house')!;
const LEGACY = V2.visual!.legacy;
const VISUAL: ResolvedHouseVisual = {
    day: DAY, night: NIGHT, doorRows: ['closed', 'ajar', 'open'], flickerColumns: 4, frame: { w: 112, h: 112 },
};
const DAY_ONLY: ResolvedHouseVisual = { ...VISUAL, night: null };
const ACCEPTED = HOUSE_ACCEPTANCE.manifestEntries as SheetEntry[];
const cell = (row: number, col = 0) => sheetFrameName(DAY, row, col);
const nightCell = (row: number, col = 0) => sheetFrameName(NIGHT, row, col);

interface Adder { add(name: string, i: number, x: number, y: number, w: number, h: number): unknown }
/** Every accepted cell of `key` on `texture`, minus `holes`. */
function cells(texture: Adder, key: string, holes: readonly string[] = []): void {
    for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) {
        const name = sheetFrameName(key, row, col);
        if (!holes.includes(name)) texture.add(name, 0, col * 112, row * 112, 112, 112);
    }
}

/** `FriendPlotsService.lot`, as the scene reads it: a signal holding the slot view, or null. */
function lotSignal(initial: { slot: number; operation?: number } | null = null) {
    let value = initial;
    return Object.assign(() => value, { set: (next: typeof value) => { value = next; } });
}

/** A live fixture sprite, typed as the controller takes it. */
function mountable(sprite: LightingSpriteFixture) {
    return Object.assign(sprite, { active: true }) as unknown as LightingSpriteFixture & HouseVisualSprite;
}

/** The day sheet's sprite, standing on its closed, first-phase cell. */
function houseSprite(holes: readonly string[] = []) {
    const sprite = new LightingSpriteFixture();
    cells(sprite.texture, DAY, holes);
    sprite.setFrame(cell(0));
    return mountable(sprite);
}

/** A controller on a hand-wound clock, listening to its own scene events. */
function rig(opts: { reducedMotion?: boolean } = {}) {
    const clock = { now: 0, reducedMotion: opts.reducedMotion ?? false };
    const events = new TestEventEmitter();
    const visuals = new HouseVisualController({ now: () => clock.now, reducedMotion: () => clock.reducedMotion });
    visuals.listen(events as never);
    /** One scene tick, `ms` after the last. */
    const tick = (ms = 0) => { clock.now += ms; events.emit('update'); };
    return { clock, events, visuals, tick };
}

async function flush(): Promise<void> { for (let i = 0; i < 10; i++) await Promise.resolve(); }

function outcome(promise: Promise<HouseDoorPlayback>) {
    const state: { value?: HouseDoorPlayback } = {};
    void promise.then(value => { state.value = value; });
    return state;
}

describe('the house controller', () => {
    it('swings closed → ajar → open on the scene clock and settles only once it is there', async () => {
        const { visuals, tick } = rig();
        const sprite = houseSprite();
        visuals.attach(sprite, VISUAL);
        const swing = outcome(visuals.play('open'));
        const rows: string[] = [sprite.frame.name];
        for (let i = 0; i < 3; i++) { tick(80); rows.push(sprite.frame.name); }
        await flush();
        expect(rows).toEqual([cell(0, 0), cell(1, 0), cell(2, 0), cell(2, 0)]);
        expect(swing.value).toBe('played');
        expect(visuals.pose()).toBe('open');
    });

    it('settles nothing early: 239ms in, the swing is still pending', async () => {
        const { visuals, tick } = rig();
        visuals.attach(houseSprite(), VISUAL);
        const swing = outcome(visuals.play('open'));
        tick(239); await flush();
        expect(swing.value).toBeUndefined();
        tick(1); await flush();
        expect(swing.value).toBe('played');
    });

    it('cycles the flicker column at 2 fps whatever the door is doing', () => {
        const { visuals, tick } = rig();
        const sprite = houseSprite();
        visuals.attach(sprite, VISUAL);
        const seen = [0, 500, 500, 500, 500].map(ms => { tick(ms); return sprite.frame.name; });
        expect(seen).toEqual([0, 1, 2, 3, 0].map(col => cell(0, col)));
        visuals.stage('open');
        tick(500);
        expect(sprite.frame.name).toBe(cell(2, 1));
    });

    it('snaps under reduced motion, holding the first flicker phase', async () => {
        const { visuals, tick } = rig({ reducedMotion: true });
        const sprite = houseSprite();
        visuals.attach(sprite, VISUAL);
        await expect(visuals.play('open')).resolves.toBe('snapped');
        expect(sprite.frame.name).toBe(cell(2, 0));
        tick(500); tick(500);
        expect(sprite.frame.name).toBe(cell(2, 0));
    });

    it('skips a swing with nothing to play on, and never sets a frame the sheet lacks', async () => {
        // No authored mount at all (the legacy painting, a tent, no house drawn).
        await expect(rig().visuals.play('open')).resolves.toBe('skipped');
        // A hidden house.
        const hidden = rig();
        hidden.visuals.attach(houseSprite().setVisible(false), VISUAL);
        await expect(hidden.visuals.play('open')).resolves.toBe('skipped');
        // A door frame missing from the loaded sheet: no swing, and the hole is never shown.
        const holed = rig();
        const sprite = houseSprite([cell(1, 2)]);
        holed.visuals.attach(sprite, VISUAL);
        await expect(holed.visuals.play('open')).resolves.toBe('skipped');
        // Skipped is a door already there: the target's own frame where the sheet has it.
        holed.tick(0);
        expect(sprite.frame.name).toBe(cell(2, 0));
        const gap = houseSprite([cell(2, 3)]);
        const other = rig();
        other.visuals.attach(gap, VISUAL);
        other.visuals.stage('open');
        other.tick(500);
        expect(gap.frame.name).not.toBe(cell(2, 3));
    });

    it('cancels a swing that is replaced or re-staged, and swings back from the pose on screen', async () => {
        const { visuals, tick } = rig();
        const sprite = houseSprite();
        visuals.attach(sprite, VISUAL);
        const opening = outcome(visuals.play('open'));
        tick(100);
        expect(sprite.frame.name).toBe(cell(1, 0));
        const closing = outcome(visuals.play('closed'));
        await flush();
        expect(opening.value).toBe('cancelled');
        tick(240); expect(sprite.frame.name).toBe(cell(0, 0));
        const again = outcome(visuals.play('open'));
        visuals.stage('closed');
        await flush();
        expect(closing.value).toBe('played');
        expect(again.value).toBe('cancelled');
    });

    it('settles a pending swing on dispose, scene shutdown and scene destroy, and stops ticking', async () => {
        for (const end of ['dispose', 'shutdown', 'destroy'] as const) {
            const { visuals, events, tick } = rig();
            const sprite = houseSprite();
            visuals.attach(sprite, VISUAL);
            const swing = outcome(visuals.play('open'));
            tick(80);
            if (end === 'dispose') visuals.dispose(); else events.emit(end);
            await flush();
            expect(swing.value).toBe('cancelled');
            expect(visuals.isDisposed).toBe(true);
            expect(visuals.mounted).toBe(0);
            for (const event of ['update', 'shutdown', 'destroy']) expect(events.listenerCount(event)).toBe(0);
            tick(500);
            expect(sprite.frame.name).toBe(cell(1, 0));
            await expect(visuals.play('closed')).resolves.toBe('cancelled');
        }
    });

    it('lets a destroyed sprite go, and never adds or removes a texture', () => {
        const { visuals, tick } = rig();
        const remove = vi.fn();
        const first = houseSprite(), second = houseSprite();
        Object.assign(first.texture, { remove }); Object.assign(second.texture, { remove });
        visuals.attach(first, VISUAL);
        const release = visuals.attach(second, VISUAL);
        expect(visuals.mounted).toBe(2);
        first.destroy();
        release(); release();
        expect(visuals.mounted).toBe(0);
        const before = first.frame.name;
        tick(500);
        expect(first.frame.name).toBe(before);
        visuals.dispose();
        expect(remove).not.toHaveBeenCalled();
    });

    it('drives both 2D mounts of one house on the same door and phase', () => {
        const { visuals, tick } = rig();
        const outdoor = houseSprite(), facade = houseSprite();
        visuals.attach(outdoor, VISUAL);
        visuals.attach(facade, DAY_ONLY);
        void visuals.play('open');
        for (const ms of [0, 80, 80, 500]) {
            tick(ms);
            expect(facade.frame.name).toBe(outdoor.frame.name);
        }
        expect(outdoor.frame.name).toBe(cell(2, 1));
    });
});

// ─── the no-pool rule: four cases, four answers ───

describe('which lighting the plot structure gets', () => {
    const day = () => {
        const sprite = new LightingSpriteFixture();
        Object.assign(sprite.texture.source[0], { width: 448, height: 336 });
        cells(sprite.texture, DAY);
        return sprite.setFrame(cell(0));
    };

    it('a loaded night pair: no window seeds, no door pool, its painted night', () => {
        const target = plotStructureTarget(V2, day().asSprite(), { visual: VISUAL, texture: NIGHT_KEY });
        expect(target).toMatchObject({ kind: 'surface', windows: [], emissive: false, projectedShadow: true });
        expect(target.authoredNight?.texture).toBe(NIGHT_KEY);
    });

    it('V2 by day only: ordinary grade and the anchor pool, never the legacy openings', () => {
        for (const night of [undefined, { visual: DAY_ONLY, texture: NIGHT_KEY }]) {
            const sprite = day();
            const target = plotStructureTarget(V2, sprite.asSprite(), night);
            expect(target).toMatchObject({ kind: 'surface', windows: [], emissive: HOUSE_LIGHTING.house.doorPool, projectedShadow: true });
            expect(target.authoredNight).toBeUndefined();
            expect(sprite.frame.name).toBe(cell(0));
        }
    });

    it('the legacy painting: exactly the seeds and pool it always had', () => {
        const sprite = new LightingSpriteFixture();
        Object.assign(sprite.texture.source[0], { width: 112, height: 112 });
        const target = plotStructureTarget(LEGACY, sprite.asSprite(), { visual: VISUAL, texture: NIGHT_KEY });
        expect(target).toMatchObject({ windows: HOUSE_LIGHTING.house.openings, emissive: true });
        expect(target.authoredNight).toBeUndefined();
        expect(sprite.frame.name).toBe('__BASE');
    });

    it('missing day art: the complete legacy definition, and so the legacy lighting', () => {
        for (const live of [[], ACCEPTED.filter(entry => entry.key === NIGHT), [{ ...ACCEPTED[0], rows: 2 }]]) {
            const entry = (key: string) => live.find(found => found.key === key);
            const house = drawableHouse(V2, sheet => houseSheetUsable(V2, sheet, entry));
            expect(house).toBe(LEGACY);
            expect(house.visual).toBeUndefined();
        }
        expect(drawableHouse(V2, sheet => houseSheetUsable(V2, sheet, key => ACCEPTED.find(e => e.key === key)))).toBe(V2);
    });
});

// ─── the night: noon, dusk and night, on the frame the controller picked ───

function lit() {
    const fixture = sceneFixture();
    let at = newYorkTime(2026, 9, 3, 12);
    const clock = { now: () => at, profile: (p: object) => p, subscribe: () => () => {} } as unknown as TownLightingService;
    const canvas = canvasFixture();
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag, options) =>
        tag === 'canvas' ? canvas.make(8, 8) : create(tag, options));
    const lighting = DistrictLighting.create(fixture.scene, litPlotDescriptor(terrainFor('forest')), clock)!;
    const textures = fixture.scene.textures;
    cells(textures.create(DAY_KEY, [{ width: 448, height: 336 } as HTMLCanvasElement])!, DAY);
    cells(textures.create(NIGHT_KEY, [{ width: 448, height: 336 } as HTMLCanvasElement])!, NIGHT);
    const time = { now: 0 };
    const visuals = new HouseVisualController({ now: () => time.now, reducedMotion: () => false });
    visuals.listen(fixture.events as never);
    /** One frame: the controller on `update`, the lighting on `postupdate`. */
    const frame = (ms = 0) => { time.now += ms; fixture.events.emit('update'); fixture.events.emit('postupdate'); };
    const setTime = (hour: number, minute = 0) => { at = newYorkTime(2026, 9, 3, hour, minute); };
    const nightDraw = () => fixture.draws.find(draw => draw.texture?.key === NIGHT_KEY);
    return { ...fixture, lighting, visuals, frame, setTime, nightDraw, time };
}

/** A civil minute whose forest dusk mix is strictly between day and night. */
function duskMinute(): { hour: number; minute: number } {
    for (let minutes = 15 * 60; minutes < 23 * 60; minutes += 5) {
        const mix = lightingAtTime(newYorkTime(2026, 9, 3, Math.floor(minutes / 60), minutes % 60), PLOT_LIGHTING.forest).duskMix;
        if (mix > 0.2 && mix < 0.8) return { hour: Math.floor(minutes / 60), minute: minutes % 60 };
    }
    throw new Error('no dusk');
}

describe('the outdoor house at noon, dusk and night', () => {
    it('pairs the frame on screen — door row and flicker column — with its night twin', async () => {
        const { scene, lighting, visuals, frame, setTime, nightDraw, draws } = lit();
        const sprite = new LightingSpriteFixture(scene.textures.get(DAY_KEY)).setFrame(cell(0));
        visuals.attach(mountable(sprite), VISUAL);
        lighting.register(plotStructureTarget(V2, sprite.asSprite(), { visual: VISUAL, texture: NIGHT_KEY }));
        await lighting.ready();
        // No generated bake for the pair, and no bloom: only the night draw (and the cast shadow).
        expect(draws.every(draw => draw.texture?.key === NIGHT_KEY || draw.originX === 0)).toBe(true);

        setTime(12); frame();
        expect(nightDraw()!.visible && nightDraw()!.alpha > 0).toBe(false);
        expect(sprite.tintTopLeft).not.toBe(0);

        const dusk = duskMinute();
        setTime(dusk.hour, dusk.minute); frame(500);
        const mid = nightDraw()!;
        expect(mid.alpha).toBeGreaterThan(0); expect(mid.alpha).toBeLessThan(1);
        expect([sprite.frame.name, mid.frame.name]).toEqual([cell(0, 1), nightCell(0, 1)]);

        setTime(21); frame(500);
        expect(nightDraw()!.alpha).toBe(1);
        expect([sprite.frame.name, nightDraw()!.frame.name]).toEqual([cell(0, 2), nightCell(0, 2)]);
        void visuals.play('open');
        frame(80); frame(80);
        expect([sprite.frame.name, nightDraw()!.frame.name]).toEqual([cell(2, 2), nightCell(2, 2)]);

        visuals.dispose(); lighting.destroy(); lightingCache(scene.textures).destroy();
    });
});

// ─── the yard pane's facade, in the room scene ───

describe('the yard pane draws the same authored house', () => {
    function pane(art: YardGroundArt['house']) {
        const fixture = lit();
        const sprites: LightingSpriteFixture[] = [];
        const shape = () => {
            const object = { setOrigin: () => object, setDepth: () => object, destroy: vi.fn() };
            return object;
        };
        Object.assign(fixture.scene.add, {
            rectangle: shape,
            sprite: (x: number, y: number, key: string, frame: string) => {
                const sprite = Object.assign(new LightingSpriteFixture(fixture.scene.textures.get(key)), { active: true });
                sprite.setFrame(frame).setPosition(x, y);
                sprites.push(sprite);
                return sprite;
            },
        });
        const set = buildInteriorSet({
            scene: fixture.scene, room: { id: EXTERIOR_ID, w: 5, h: 5, placed: [] }, style: HOME_STYLES.house,
            originX: 0, originY: 0, debug: false, text: () => { throw new Error('no text'); }, nameOf: () => '',
            atlasKey: key => key, yardGround: () => ({ ground: null, house: art }), houseVisuals: fixture.visuals,
        });
        return { ...fixture, set, sprites };
    }

    it('attaches the facade before lighting it, flickers it at night, and keeps its y-sort depth', async () => {
        const { set, sprites, visuals, lighting, frame, setTime, nightDraw, scene } = pane({
            def: V2, texture: DAY_KEY, frame: cell(0), door: { x: 60, y: 72 }, visual: VISUAL, nightTexture: NIGHT_KEY,
        });
        expect(sprites).toHaveLength(1);
        expect(visuals.mounted).toBe(1);
        await lighting.ready();
        setTime(21); frame(500);
        expect([sprites[0].frame.name, nightDraw()!.frame.name]).toEqual([cell(0, 1), nightCell(0, 1)]);
        expect(nightDraw()!.alpha).toBe(1);
        // Feet on the door row, sorted with the pieces standing on it.
        expect(sprites[0].depth).toBe(yardPaneHouseDepth(Math.floor(72 / CELL_PX)));
        // A refresh redraws the facade and lets the old one go; destroy lets go of the lot.
        for (let i = 0; i < 5; i++) set.refresh({ id: EXTERIOR_ID, w: 5, h: 5, placed: [] });
        expect(visuals.mounted).toBe(1);
        set.destroy();
        expect(visuals.mounted).toBe(0);
        visuals.dispose(); lighting.destroy(); lightingCache(scene.textures).destroy();
    });

    it('a day-only or held facade gets no night draw; the legacy one is never attached', async () => {
        for (const art of [
            { def: V2, texture: DAY_KEY, frame: cell(0), door: { x: 60, y: 72 }, visual: DAY_ONLY },
            { def: LEGACY, texture: DAY_KEY, frame: cell(0), door: { x: 60, y: 72 }, visual: null },
        ]) {
            const { visuals, lighting, frame, setTime, nightDraw, scene } = pane(art);
            expect(visuals.mounted).toBe(art.visual ? 1 : 0);
            await lighting.ready();
            setTime(21); frame(500);
            expect(nightDraw()).toBeUndefined();
            visuals.dispose(); lighting.destroy(); lightingCache(scene.textures).destroy();
        }
    });
});

// ─── the scene: entry, return, failure, shutdown, repeated visits ───

function registry(loaded: string[], holes: readonly string[] = []) {
    return {
        exists: (key: string) => loaded.includes(key),
        get: (key: string) => ({
            has: (name: string) => name.startsWith(`${key.replace('sheet:objects:', '')}_`) && !holes.includes(name),
            get: () => ({ width: 112, height: 112 }),
            source: [{ width: 448, height: 336 }],
        }),
    };
}

function entering(opts: { authored?: boolean; reducedMotion?: boolean; holes?: string[]; transition?: () => Promise<void> } = {}) {
    const { visuals, events, tick, clock } = rig({ reducedMotion: opts.reducedMotion });
    const sprite = houseSprite(opts.holes);
    if (opts.authored !== false) visuals.attach(sprite, VISUAL);
    const order: string[] = [];
    let active = true, operation = 0;
    const subject = Object.assign(Object.create(PlotScene.prototype) as object, {
        roomScene: false, departing: false, restaging: false,
        player: { sprite: {}, inputLocked: false },
        // The camp's 3D view (ticket #3303): the pilot is dark, so nothing attaches; the door still awaits leaving it.
        terrain: terrainFor('forest'),
        camp3dWalk: { pilots: () => false, attachSource: vi.fn(() => vi.fn()), leavePlot: vi.fn(async () => undefined), toggle: vi.fn(), isOpen: () => false, willShow: () => false, whenDrawn: async () => undefined },
        houseVisuals: visuals, stagingGeneration: 1, stagingOwner: 0,
        visits: { operation: () => operation },
        scene: { isActive: () => active },
        fadeOut: vi.fn(async () => { order.push(`fade:${sprite.frame.name}`); }),
        suspendOutdoorLighting: vi.fn(() => order.push('suspend')),
        resumeOutdoorLighting: vi.fn(() => order.push('resume')),
        transitionToLazy: vi.fn(opts.transition ?? (async () => { order.push('transition'); })),
        cameras: { main: { fadeIn: vi.fn() } },
    }) as Record<string, unknown> & {
        departing: boolean; restaging: boolean; player: { inputLocked: boolean };
        fadeOut: ReturnType<typeof vi.fn>; transitionToLazy: ReturnType<typeof vi.fn>;
        resumeOutdoorLighting: ReturnType<typeof vi.fn>; stagingGeneration: number;
    };
    return {
        subject, visuals, events, tick, clock, sprite, order,
        stop: () => { active = false; events.emit('shutdown'); },
        moveVisit: () => { operation++; },
    };
}

describe('walking in: the door opens on the house, then the existing fade', () => {
    it('locks input once, plays closed → ajar → open, and only then fades and hands off', async () => {
        const f = entering();
        const walking = methods.enterInterior.call(f.subject);
        await flush();
        expect(f.subject.player.inputLocked).toBe(true);
        expect(f.subject.departing).toBe(true);
        // A second press while the door swings does nothing.
        await methods.enterInterior.call(f.subject);
        f.tick(80); f.tick(80); await flush();
        expect(f.subject.fadeOut).not.toHaveBeenCalled();
        f.tick(80);
        await walking;
        expect(f.order).toEqual([`fade:${cell(2, 0)}`, 'suspend', 'transition']);
        expect(f.subject.fadeOut).toHaveBeenCalledOnce();
    });

    it('snaps under reduced motion, and skips straight to the fade with no door to play', async () => {
        for (const opts of [{ reducedMotion: true }, { authored: false }, { holes: [cell(1, 0)] }]) {
            const f = entering(opts);
            await methods.enterInterior.call(f.subject);
            expect(f.subject.transitionToLazy).toHaveBeenCalledOnce();
            // Snapped or skipped, the door is at its target where the sheet has it; never a hole.
            expect(f.order[0]).toBe(`fade:${opts.authored === false ? cell(0, 0) : cell(2, 0)}`);
        }
    });

    it('a rejected transition gives back the walker, the light and the CLOSED door', async () => {
        const fail = new Error('transition failed');
        const f = entering({ transition: () => Promise.reject(fail) });
        const walking = methods.enterInterior.call(f.subject);
        f.tick(240);
        await expect(walking).rejects.toBe(fail);
        expect(f.sprite.frame.name).toBe(cell(0, 0));
        expect(f.visuals.pose()).toBe('closed');
        expect(f.subject.player.inputLocked).toBe(false);
        expect([f.subject.departing, f.subject.restaging]).toEqual([false, false]);
        expect(f.order).toEqual([`fade:${cell(2, 0)}`, 'suspend', 'resume']);
        // …and the next press walks in again.
        f.subject.transitionToLazy.mockImplementation(async () => { f.order.push('transition'); });
        const again = methods.enterInterior.call(f.subject);
        f.tick(240);
        await again;
        expect(f.order.at(-1)).toBe('transition');
    });

    it('a slot’s sign is not the house’s door: no swing, straight to the fade', async () => {
        const f = entering();
        const play = vi.spyOn(f.visuals, 'play');
        await methods.enterInterior.call(f.subject, { door: false });
        expect(play).not.toHaveBeenCalled();
        expect(f.order).toEqual([`fade:${cell(0, 0)}`, 'suspend', 'transition']);
    });

    it('a shutdown mid-swing settles the await and walks nowhere', async () => {
        const f = entering();
        const walking = methods.enterInterior.call(f.subject);
        f.tick(80);
        f.stop();
        await expect(walking).resolves.toBeUndefined();
        expect(f.subject.fadeOut).not.toHaveBeenCalled();
        expect(f.subject.transitionToLazy).not.toHaveBeenCalled();
    });

    it('a replaced staging or a visit that moved under the swing walks nowhere', async () => {
        const replaced = entering();
        const walking = methods.enterInterior.call(replaced.subject);
        replaced.subject.stagingGeneration++;
        replaced.tick(240);
        await walking;
        expect(replaced.subject.fadeOut).not.toHaveBeenCalled();

        const moved = entering();
        const visiting = methods.enterInterior.call(moved.subject);
        moved.moveVisit();
        moved.tick(240);
        await visiting;
        expect(moved.subject.fadeOut).not.toHaveBeenCalled();
        // Same scene, same staging: the walker and the closed door come back.
        expect(moved.subject.player.inputLocked).toBe(false);
        expect(moved.subject.departing).toBe(false);
        expect(moved.sprite.frame.name).toBe(cell(0, 0));
    });
});

describe('coming back out: open, revealed, then shut', () => {
    function returning(from: string) {
        const camera = new TestEventEmitter();
        const { visuals, tick } = rig();
        const sprite = houseSprite();
        const subject = Object.assign(Object.create(PlotScene.prototype) as object, {
            roomScene: false, arrivedFrom: from, houseVisuals: visuals,
            stagingGeneration: 1, stagingOwner: 0, visits: { operation: () => 0 },
            scene: { isActive: () => true }, cameras: { main: camera },
        }) as Record<string, unknown> & { stagingGeneration: number };
        return { subject, camera, visuals, tick, sprite, stage: { generation: 1, owner: 0 } };
    }

    it('shuts the door open → ajar → closed once the fade-in is over', async () => {
        const f = returning('room');
        f.visuals.stage('open');
        f.visuals.attach(f.sprite, VISUAL);
        expect(f.sprite.frame.name).toBe(cell(2, 0));
        methods.shutDoorAfterReveal.call(f.subject, f.stage);
        f.tick(500);
        expect(f.sprite.frame.name).toBe(cell(2, 1));
        f.camera.emit('camerafadeincomplete');
        const rows = [0, 80, 80, 80].map(ms => { f.tick(ms); return f.sprite.frame.name.slice(DAY.length + 1, DAY.length + 4); });
        expect(rows).toEqual(['002', '001', '000', '000']);
        expect(f.visuals.pose()).toBe('closed');
    });

    it('registers nothing for any other arrival, and plays nothing for a stage that moved on', () => {
        const hub = returning('hub');
        methods.shutDoorAfterReveal.call(hub.subject, hub.stage);
        expect(hub.camera.listenerCount('camerafadeincomplete')).toBe(0);

        const stale = returning('room');
        stale.visuals.stage('open');
        stale.visuals.attach(stale.sprite, VISUAL);
        methods.shutDoorAfterReveal.call(stale.subject, stale.stage);
        stale.subject.stagingGeneration++;
        stale.camera.emit('camerafadeincomplete');
        stale.tick(240);
        expect(stale.sprite.frame.name).toBe(cell(2, 0));
    });

    it('stages the house open before the structure is drawn on a return, closed otherwise', async () => {
        for (const [from, lot] of [['room', null], ['hub', null], ['plot', null], ['room', { slot: 1 }]] as const) {
            const visuals = new HouseVisualController({ now: () => 0, reducedMotion: () => false });
            const poses: string[] = [];
            const subject = Object.assign(Object.create(PlotScene.prototype) as object, {
                roomScene: false, arrivedFrom: from, houseVisuals: visuals,
                stagingGeneration: 1, stagingOwner: 0, visits: { operation: () => 0, visit: () => undefined },
                scene: { isActive: () => true }, friendPlots: { lot: lotSignal(lot) },
                resumeOutdoorLighting: vi.fn(), editor: { loadForView: vi.fn(async () => undefined) },
                refreshYardGeometry: vi.fn(), anchors: { door: { x: 100, y: 100 }, 'plot-1': { x: 40, y: 40 } },
                placeLeader: vi.fn(), player: { face: vi.fn() }, createSignpost: vi.fn(), createWaresStall: vi.fn(async () => undefined),
                refreshPropColliders: vi.fn(),
                createStructure: vi.fn(async () => { poses.push(visuals.pose()); }),
            });
            await methods.onDistrictCreate.call(subject);
            // Out of a slot's view (#979) the player is at the slot's sign: the house never opened.
            expect(poses).toEqual([from === 'room' && !lot ? 'open' : 'closed']);
        }
    });
});

describe('a controller per staging', () => {
    it('repeated visits settle the last staging’s swing and keep the listeners bounded', async () => {
        const events = new TestEventEmitter();
        const subject = {
            stagingGeneration: 0, sheetLoader: { initFromCache: vi.fn() }, cache: { json: { get: () => undefined } },
            visits: { operation: () => 0 }, time: { now: 0 }, events,
            houseVisuals: undefined as HouseVisualController | undefined,
        };
        const swings: ReturnType<typeof outcome>[] = [];
        for (let visit = 0; visit < 6; visit++) {
            methods.resetVisitState.call(subject);
            const visuals = subject.houseVisuals!;
            visuals.listen(events as never);
            visuals.attach(houseSprite(), VISUAL);
            swings.push(outcome(visuals.play('open')));
            expect(events.listenerCount('update')).toBe(1);
        }
        await flush();
        expect(swings.slice(0, -1).every(swing => swing.value === 'cancelled')).toBe(true);
        expect(swings.at(-1)!.value).toBeUndefined();
        events.emit('shutdown');
        await flush();
        expect(swings.at(-1)!.value).toBe('cancelled');
        expect(events.listenerCount('update')).toBe(0);
    });
});

// ─── the yard pane's art and the 3D facts, off the same resolved contract ───

describe('loadYardArt, yardGroundArt and home3dYardFacts resolve the same sheets', () => {
    const DESCRIPTOR = { key: 'forest', image: 'forest.png' } as DistrictDescriptor;
    function yardScene(opts: { live?: SheetEntry[]; loaded?: string[]; nightLoads?: boolean; house?: HouseDef; standing?: HouseDef } = {}) {
        const loaded = opts.loaded ?? [belowTextureKey(DESCRIPTOR)];
        const live = opts.live ?? ACCEPTED;
        const subject = Object.assign(Object.create(PlotScene.prototype) as object, {
            stagingGeneration: 1, scene: { isActive: () => true }, roomScene: true,
            friendPlots: { lot: lotSignal() },
            visits: { snapshot: () => undefined, readOnly: () => false, operation: () => 0 },
            viewTerrain: () => ({ descriptor: DESCRIPTOR }),
            viewStructure: () => opts.house ?? V2,
            standingStructure: () => opts.standing ?? opts.house ?? V2,
            ensureDistrictAssets: vi.fn(async () => undefined),
            sheetLoader: {
                get: (_category: string, key: string) => live.find(entry => entry.key === key) ?? (key === LEGACY.sheet ? { key } : undefined),
                exists: (_category: string, key: string) => key === LEGACY.sheet || live.some(entry => entry.key === key),
                textureKey: (_category: string, key: string) => `sheet:objects:${key}`,
                ensureLoaded: vi.fn(async (_scene: unknown, _category: string, key: string) => {
                    if (key === NIGHT && opts.nightLoads === false) return false;
                    if (!loaded.includes(`sheet:objects:${key}`)) loaded.push(`sheet:objects:${key}`);
                    return true;
                }),
            },
            textures: registry(loaded),
            yardRoom: () => ({ id: EXTERIOR_ID, w: 5, h: 5, placed: [] }),
            yardOnCamp: () => ({ descriptor: DESCRIPTOR, door: { x: 100, y: 120 }, origin: { x: 40, y: 60 } }),
            yardCut: () => null,
            yardSupports: () => [],
        }) as Record<string, unknown> & { sheetLoader: { ensureLoaded: ReturnType<typeof vi.fn> }; stagingGeneration: number };
        return { subject, loaded };
    }
    const room = { id: EXTERIOR_ID, w: 5, h: 5, placed: [] };

    it('loads the day and night sheets for the pane, redraws once they land, and hands both to the facade', async () => {
        const f = yardScene();
        expect(await methods.loadYardArt.call(f.subject)).toBe(true);
        expect(f.subject.sheetLoader.ensureLoaded.mock.calls.map(call => call[2])).toEqual([DAY, NIGHT]);
        const art = methods.yardGroundArt.call(f.subject, room).house!;
        expect(art).toMatchObject({ def: V2, texture: DAY_KEY, frame: cell(0), visual: VISUAL, nightTexture: NIGHT_KEY });
        expect(art.door).toEqual({ x: 60, y: 60 });
        expect(methods.home3dYardFacts.call(f.subject)!.house!.visual).toEqual(VISUAL);
        // Everything already in: nothing new, no redraw.
        expect(await methods.loadYardArt.call(f.subject)).toBe(false);
    });

    it('hands the 3D yard the structure it stands for, so it asks a themed house\'s model first (doc 77 §3.2, B1)', async () => {
        const hero = getHouse('h1s04')!;
        const f = yardScene({ standing: hero });
        await methods.loadYardArt.call(f.subject);
        const house = methods.home3dYardFacts.call(f.subject)!.house!;
        expect(house).toMatchObject({ structure: V2.id, intended: hero.id });
        // Drawn as itself, there is no `intended` to carry.
        const plain = yardScene();
        expect(methods.home3dYardFacts.call(plain.subject)!.house!).not.toHaveProperty('intended');
    });

    it('a failed night load is a day-only facade, and a stale visit asks for no night at all', async () => {
        const failed = yardScene({ nightLoads: false });
        expect(await methods.loadYardArt.call(failed.subject)).toBe(true);
        const art = methods.yardGroundArt.call(failed.subject, room).house!;
        expect(art.visual).toEqual(DAY_ONLY);
        expect(art.nightTexture).toBeUndefined();
        expect(methods.home3dYardFacts.call(failed.subject)!.house!.visual!.night).toBeNull();

        const stale = yardScene();
        stale.subject.sheetLoader.ensureLoaded.mockImplementationOnce(async () => {
            stale.subject.stagingGeneration++;
            return true;
        });
        await methods.loadYardArt.call(stale.subject);
        expect(stale.subject.sheetLoader.ensureLoaded).toHaveBeenCalledOnce();
    });

    it('missing day art draws the legacy painting with no authored metadata anywhere', async () => {
        const f = yardScene({ live: [], house: LEGACY });
        await methods.loadYardArt.call(f.subject);
        const art = methods.yardGroundArt.call(f.subject, room).house!;
        expect(art).toMatchObject({ def: LEGACY, frame: `${LEGACY.sheet}_000_000.png`, visual: null });
        expect(art.nightTexture).toBeUndefined();
        expect(methods.home3dYardFacts.call(f.subject)!.house!.visual).toBeUndefined();
    });

    it('a slot’s show home (#979) is drawn off the same contract: V2 with its night, legacy without the art', async () => {
        const slot = [0, 1, 2, 3, 4, 5, 6, 7].find(n => showHouseFor(n).id === 'house');
        expect(slot).toBeDefined();
        const lot = { slot: slot!, operation: 0, sold: false, room };
        const f = yardScene({ loaded: [] });
        Object.assign(f.subject, { friendPlots: { lot: lotSignal(lot) } });
        expect(await methods.loadYardArt.call(f.subject)).toBe(true);
        expect(f.subject.sheetLoader.ensureLoaded.mock.calls.map(call => call[2])).toEqual([DAY, NIGHT]);
        expect(methods.yardGroundArt.call(f.subject, room).house).toMatchObject({
            def: V2, visual: VISUAL, nightTexture: NIGHT_KEY, frame: cell(0),
        });
        // Already in: nothing new to redraw.
        expect(await methods.loadYardArt.call(f.subject)).toBe(false);

        const bare = yardScene({ live: [], loaded: [] });
        Object.assign(bare.subject, { friendPlots: { lot: lotSignal(lot) } });
        await methods.loadYardArt.call(bare.subject);
        expect(methods.yardGroundArt.call(bare.subject, room).house).toMatchObject({ def: LEGACY, visual: null });
    });

    it('a camp load that throws still draws what it has', async () => {
        const f = yardScene({ loaded: [] });
        f.subject['ensureDistrictAssets'] = () => Promise.reject(new Error('cdn'));
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        await expect(methods.loadYardArt.call(f.subject)).resolves.toBe(false);
        expect(methods.yardGroundArt.call(f.subject, room).house).toBeNull();
    });
});

describe('the selected structure', () => {
    it('is still the tier’s house; the visit’s structure decides the legacy fallback', () => {
        expect(houseForTier('house', 1)).toBe(V2);
        expect(houseForTier('house', 0).visual).toBeUndefined();
    });
});
