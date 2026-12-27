import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CAMP_3D_TERRAINS, isCamp3dTerrain } from '../../../shared/config/camp-3d-pilot.config';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import { CAMP_3D_PILOT_TERRAINS, Camp3dWalkService } from './camp-3d-walk.service';
import type { PlotFacts, PlotFrame, PlotSceneSource } from './camp-3d-walk.service';
import { CAMP_RENDERER_STORAGE_KEY, CampRendererPreferenceService } from './camp-renderer-preference.service';
import { HOME_3D_DEVICE, type Home3dDeviceBlock } from './home-3d-capability';
import { Home3dOverlayService } from './home-3d-overlay.service';
import { HomeEditorStore } from './home-editor.store';
import { HOME_RENDERER_STORAGE_KEY, HomeRendererPreferenceService } from './home-renderer-preference.service';
import { PhaserLoopPark } from '../../../shared/lib/rendering/phaser-park';
import { StageSetCamera } from '../../../shared/lib/three/stage-set-camera';
import { CAMP_3D } from '../config/camp-3d.config';
import type { WalkCamera } from './camp-3d-walk.service';

function facts(terrainId: TerrainId = 'forest'): PlotFacts {
    return {
        terrainId,
        painting: { key: 'plot-forest-below', image: 'feature/district/forest.png', w: 480, h: 336 },
        yardOrigin: { x: 200, y: 120 },
        yard: null,
        house: null,
        sign: { x: 300, y: 200 },
    };
}

/** A view's camera as far as the walker's turn reads it: its azimuth. */
function yawCamera(azimuth: number): WalkCamera {
    return { ...new StageSetCamera({ reducedMotion: true }), azimuth } as unknown as WalkCamera;
}

/** A real camera on the camp's numbers, at `dist` (absent: its start). */
function stageCamera(dist?: number): StageSetCamera {
    const camera = new StageSetCamera({ reducedMotion: false, config: CAMP_3D.camera, ...(dist !== undefined ? { startDistance: dist } : {}) });
    camera.step(1, null);
    return camera;
}

function source(terrainId: TerrainId = 'forest', frame: PlotFrame | null = null): PlotSceneSource {
    return { facts: () => facts(terrainId), frame: () => frame };
}

function setup(opts: { block?: Home3dDeviceBlock | null; pilot?: readonly TerrainId[]; enabled?: boolean } = {}) {
    // The 3D switch is `BALANCE.home3dEnabled || forced`; the balance flag is
    // on in this build, so the switch is held true here and its off side is
    // the overlay's own spec's to prove.

    const editorOpen = signal(false);
    const device = vi.fn(() => opts.block ?? null);
    TestBed.configureTestingModule({ providers: [
        { provide: HomeEditorStore, useValue: { open: editorOpen } },
        { provide: HOME_3D_DEVICE, useValue: device },
        { provide: CAMP_3D_PILOT_TERRAINS, useValue: opts.pilot ?? ['forest'] },
    ] });
    const walk = TestBed.inject(Camp3dWalkService);
    const overlay = TestBed.inject(Home3dOverlayService);
    overlay.setForced(opts.enabled ?? true);
    const preference = TestBed.inject(CampRendererPreferenceService);
    const flush = () => TestBed.tick();
    return { walk, overlay, preference, editorOpen, device, flush };
}

describe('the camp pilot list (ticket #3303)', () => {
    it('ships every camp', () => {
        expect(CAMP_3D_TERRAINS).toEqual(['forest', 'cavestop', 'spring', 'cliff']);
        expect(isCamp3dTerrain('forest')).toBe(true);
        expect(isCamp3dTerrain('cavestop')).toBe(true);
        expect(isCamp3dTerrain('spring')).toBe(true);
        expect(isCamp3dTerrain('cliff')).toBe(true);
        expect(isCamp3dTerrain('forest', [])).toBe(false);
        expect(isCamp3dTerrain('cavestop', ['forest'])).toBe(false);
    });

    it('is what the service reads by default: Forest is offered, and opens in 3D with nothing chosen', () => {
        localStorage.removeItem(CAMP_RENDERER_STORAGE_KEY);
        TestBed.configureTestingModule({ providers: [
            { provide: HomeEditorStore, useValue: { open: signal(false) } },
            { provide: HOME_3D_DEVICE, useValue: () => null },
        ] });
        const walk = TestBed.inject(Camp3dWalkService);
        expect(walk.pilots('forest')).toBe(true);
        TestBed.inject(Home3dOverlayService).setForced(true);
        walk.attachSource(source('forest'));
        TestBed.tick();
        expect(walk.offered()).toBe(true);
        expect(walk.isOpen()).toBe(true);
        expect(TestBed.inject(CampRendererPreferenceService).choice()).toBeNull();
        localStorage.removeItem(CAMP_RENDERER_STORAGE_KEY);
        TestBed.resetTestingModule();
    });
});

describe('Camp3dWalkService (ticket #3303)', () => {
    describe('a plot on its way in (`coming`)', () => {
        it('is told to the host until the view opens in its place', () => {
            const { walk, flush } = setup();
            walk.announce();
            expect([walk.coming(), walk.isOpen()]).toEqual([true, false]);
            walk.attachSource(source());
            expect(walk.coming()).toBe(true);
            flush();
            expect([walk.coming(), walk.isOpen()]).toEqual([false, true]);
        });

        it('is over when the plot is left before it stood, or the device cannot draw it after all', async () => {
            const left = setup({ block: 'no-webgl' }).walk;
            left.announce();
            left.attachSource(source());
            expect(left.coming()).toBe(false);
            left.announce();
            await left.leavePlot();
            expect(left.coming()).toBe(false);
        });

        it('fetches nothing where the camp stays 2D: the player chose it, or 3D failed', () => {
            const { walk, preference } = setup();
            preference.setRenderer('2d');
            walk.announce();
            expect(walk.coming()).toBe(false);
            preference.setRenderer('3d');
            walk.fail('timeout');
            walk.announce();
            expect(walk.coming()).toBe(false);
        });
    });

    beforeEach(() => {
        TestBed.resetTestingModule();
        localStorage.removeItem(CAMP_RENDERER_STORAGE_KEY);
        localStorage.removeItem(HOME_RENDERER_STORAGE_KEY);
    });
    afterEach(() => {
        localStorage.removeItem(CAMP_RENDERER_STORAGE_KEY);
        localStorage.removeItem(HOME_RENDERER_STORAGE_KEY);
    });

    it('opens in 3D by default (owner 2026-11-05): a source on a pilot camp, a capable device, nothing stored', () => {
        const { walk, preference, flush, device } = setup();
        walk.attachSource(source());
        expect(walk.willShow()).toBe(true);
        flush();
        expect(walk.isOpen()).toBe(true);
        expect(device).toHaveBeenCalledTimes(1);
        expect(preference.choice()).toBeNull();
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBeNull();
    });

    it("tells a shutting-down scene whether the next scene's source has replaced its own", () => {
        const { walk } = setup();
        const camp = source();
        expect(walk.holdsOther(camp)).toBe(false);
        walk.attachSource(camp);
        expect(walk.holdsOther(camp)).toBe(false);
        expect(walk.holdsOther(undefined)).toBe(true);
        const slot = source();
        walk.attachSource(slot);
        expect(walk.holdsOther(camp)).toBe(true);
        expect(walk.holdsOther(slot)).toBe(false);
    });

    it('shows with every term true, and closes when any one of them goes', () => {
        const { walk, preference, editorOpen, flush } = setup();
        const detach = walk.attachSource(source());
        flush();
        expect(walk.isOpen()).toBe(true);

        editorOpen.set(true);
        flush();
        expect(walk.isOpen()).toBe(false);
        editorOpen.set(false);
        flush();
        expect(walk.isOpen()).toBe(true);

        preference.setRenderer('2d');
        flush();
        expect(walk.isOpen()).toBe(false);
        preference.setRenderer('3d');
        flush();
        expect(walk.isOpen()).toBe(true);

        detach();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(walk.plotFacts()).toBeNull();
    });

    it('never shows on a camp outside the pilot, and offers nothing there', () => {
        const { walk, preference, flush } = setup({ pilot: ['forest'] });
        walk.attachSource(source('cavestop'));
        flush();
        expect(walk.isOpen()).toBe(false);
        preference.setRenderer('2d');
        expect(walk.offered()).toBe(false);
        walk.to3d();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(preference.renderer()).toBe('2d');
        // The same device, a pilot camp: up.
        walk.attachSource(source('forest'));
        preference.setRenderer('3d');
        flush();
        expect(walk.isOpen()).toBe(true);
    });

    it('stays in 2D on a device without WebGL2, and "3D view" does nothing', () => {
        const { walk, flush } = setup({ block: 'no-webgl' });
        walk.attachSource(source());
        flush();
        expect(walk.isOpen()).toBe(false);
        walk.to3d();
        flush();
        expect(walk.isOpen()).toBe(false);
    });

    it('stays closed with no source attached', () => {
        const { walk, flush } = setup();
        flush();
        expect(walk.isOpen()).toBe(false);
        walk.to3d();
        flush();
        expect(walk.isOpen()).toBe(false);
    });

    it("reads the camp's own pin, never the room's", () => {
        const { walk, flush } = setup();
        TestBed.inject(HomeRendererPreferenceService).setRenderer('2d');
        walk.attachSource(source());
        flush();
        expect(walk.isOpen()).toBe(true);
    });

    it('walks in 3D for a player whose device stored 2D before the choice was gone', () => {
        localStorage.setItem(CAMP_RENDERER_STORAGE_KEY, '2d');
        const { walk, preference, flush } = setup();
        walk.attachSource(source());
        flush();
        expect(walk.isOpen()).toBe(true);
        expect(preference.choice()).toBeNull();
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBeNull();
    });

    it("keeps a test's pinned 2D on the next plot visit", async () => {
        const { walk, preference, flush } = setup();
        preference.setRenderer('2d');
        walk.attachSource(source());
        flush();
        expect(walk.isOpen()).toBe(false);
        await walk.leavePlot();
        walk.attachSource(source());
        expect(walk.willShow()).toBe(false);
        flush();
        expect(walk.isOpen()).toBe(false);
    });

    it('a lost context closes the view with one notice, and stores nothing', () => {
        const { walk, preference, flush } = setup();
        walk.attachSource(source());
        flush();
        walk.contextLost();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(walk.interrupted()).toBe(true);
        expect(preference.choice()).toBeNull();
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBeNull();
        walk.dismissInterruption();
        flush();
        expect(walk.interrupted()).toBe(false);
        expect(walk.isOpen()).toBe(false);
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBeNull();
    });

    it('the plot visit after a lost context stays 2D this session (owner 2026-11-19)', async () => {
        const { walk, preference, flush } = setup();
        walk.attachSource(source());
        flush();
        expect(walk.isOpen()).toBe(true);
        walk.contextLost();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(preference.choice()).toBeNull();
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBeNull();
        await walk.leavePlot();
        // The notice goes with the plot; the hold does not.
        expect(walk.interrupted()).toBe(false);
        walk.attachSource(source());
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(walk.held()).toBe(true);
        // 2D-only mode (owner 2026-12-21): the notice once on this visit too.
        expect(walk.interrupted()).toBe(true);
        walk.dismissInterruption();
        // An attach again on the same visit (an exit cancelled) does not repeat it.
        walk.attachSource(source());
        expect(walk.interrupted()).toBe(false);
    });

    it('after a lost context "3D view" brings 3D back', () => {
        const { walk, preference, flush } = setup();
        walk.attachSource(source());
        flush();
        walk.contextLost();
        flush();
        walk.to3d();
        flush();
        expect(preference.renderer()).toBe('3d');
        expect(walk.interrupted()).toBe(false);
        expect(walk.isOpen()).toBe(true);
    });

    it('leavePlot drops the source and waits for the mounted renderer to dispose', async () => {
        const { walk, flush } = setup();
        walk.attachSource(source());
        flush();
        expect(walk.isOpen()).toBe(true);
        const detach = walk.attach();
        const settled = vi.fn();
        const leaving = walk.leavePlot().then(settled);
        flush();
        await Promise.resolve();
        expect(walk.isOpen()).toBe(false);
        expect(walk.plotFacts()).toBeNull();
        expect(settled).not.toHaveBeenCalled();
        detach();
        await leaving;
        expect(settled).toHaveBeenCalledOnce();
    });

    it('leavePlot with nothing mounted resolves at once, and an old source cannot detach its replacement', async () => {
        const { walk, flush } = setup();
        const detachFirst = walk.attachSource(source('forest'));
        const second = source('forest');
        walk.attachSource(second);
        detachFirst();
        flush();
        expect(walk.plotFacts()?.terrainId).toBe('forest');
        await walk.leavePlot();
        expect(walk.plotFacts()).toBeNull();
        expect(walk.plotFrame()).toBeNull();
    });

    it("keeps the camera's cover as the plot is left, the fade's last step included, until a source attaches again", async () => {
        const { walk } = setup();
        // Phaser's fade-out: alpha 0.97 on the last frame the view drew, then
        // 1 and FADE_OUT_COMPLETE in one step, whose handler leaves the plot.
        let alpha = 0.97;
        walk.attachSource({ ...source(), shade: () => ({ alpha, color: 'rgb(0, 0, 0)' }) });
        expect(walk.partingFrame()).toBeNull();
        alpha = 1;
        // Not awaited: the view would still be drawing (a mounted one is the next test's).
        void walk.leavePlot();
        expect(walk.plotFrame()).toBeNull();
        expect(walk.partingFrame()).toEqual({ shade: { alpha: 1, color: 'rgb(0, 0, 0)' } });
        // The shutdown's second leave, with the source already gone, keeps it.
        void walk.leavePlot();
        expect(walk.partingFrame()).toEqual({ shade: { alpha: 1, color: 'rgb(0, 0, 0)' } });
        // The next camp starts with nothing over it.
        walk.attachSource(source());
        expect(walk.partingFrame()).toBeNull();
        // A camp left with nothing over it (or a source with no camera) leaves no cover.
        void walk.leavePlot();
        expect(walk.partingFrame()).toBeNull();
        walk.attachSource({ ...source(), shade: () => null });
        void walk.leavePlot();
        expect(walk.partingFrame()).toBeNull();
        await Promise.resolve();
    });

    it('drops the parting cover once the view that was left has unmounted, so the next view (the docked editor) never mounts under it', async () => {
        const { walk, flush } = setup();
        walk.attachSource({ ...source(), shade: () => ({ alpha: 1, color: 'rgb(0, 0, 0)' }) });
        flush();
        expect(walk.isOpen()).toBe(true);
        const detach = walk.attach();
        const leaving = walk.leavePlot();
        flush();
        await Promise.resolve();
        // The view still draws: it lays the black.
        expect(walk.partingFrame()).toEqual({ shade: { alpha: 1, color: 'rgb(0, 0, 0)' } });
        detach();
        await leaving;
        expect(walk.partingFrame()).toBeNull();
    });

    it('offers the camp in 3D exactly when the toggle would act: a pilot camp, a capable device, the switch on, the editor shut', () => {
        const { walk, overlay, editorOpen, flush } = setup();
        expect(walk.offered()).toBe(false);
        walk.attachSource(source('cavestop'));
        flush();
        expect(walk.offered()).toBe(false);
        walk.attachSource(source('forest'));
        flush();
        expect(walk.offered()).toBe(true);
        editorOpen.set(true);
        expect(walk.offered()).toBe(false);
        editorOpen.set(false);
        overlay.setForced(false);
        // The balance flag ships on, so the switch stays on without the force.
        expect(walk.offered()).toBe(overlay.enabled());
        overlay.setForced(true);
        expect(walk.offered()).toBe(true);
    });

    it('is never offered on a device that cannot draw it', () => {
        const { walk, flush } = setup({ block: 'no-webgl' });
        walk.attachSource(source());
        flush();
        expect(walk.offered()).toBe(false);
    });

    it('the dock\'s "3D view" lifts a lost context\'s hold and opens, and stores nothing', () => {
        const { walk, flush } = setup();
        walk.attachSource(source());
        flush();
        walk.contextLost();
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(walk.interrupted()).toBe(true);
        expect(walk.offered()).toBe(true);
        walk.to3d();
        flush();
        expect(walk.interrupted()).toBe(false);
        expect(walk.held()).toBe(false);
        expect(walk.isOpen()).toBe(true);
        expect(localStorage.getItem(CAMP_RENDERER_STORAGE_KEY)).toBeNull();
    });

    it('the dock\'s "3D view" does nothing off the pilot or with the editor open', () => {
        const { walk, preference, editorOpen, flush } = setup();
        walk.attachSource(source('cavestop'));
        flush();
        walk.to3d();
        flush();
        expect(preference.choice()).toBeNull();
        walk.attachSource(source('forest'));
        editorOpen.set(true);
        flush();
        walk.to3d();
        flush();
        expect(preference.choice()).toBeNull();
        expect(walk.isOpen()).toBe(false);
    });

    describe('the first frame (on a fake clock: the hold, its limit and the two frames after)', () => {
        /** Two animation frames on the fake clock, with room to spare: the "drawn" report's own wait. */
        const TWO_FRAMES_MS = 50;

        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());

        it("holds the first frame's report on what the view asked (its house's model), then reports it drawn", async () => {
            const { walk, flush } = setup();
            walk.attachSource(source());
            flush();
            expect(walk.isOpen()).toBe(true);
            // The view built the camp: past the mount deadline, only the first frame's hold waits.
            walk.viewReady();
            let land!: () => void;
            walk.holdFirstFrame(new Promise<void>(resolve => { land = resolve; }), 60_000);
            const drawn = vi.fn();
            void walk.whenDrawn().then(drawn);
            const game = { loop: { callback: () => undefined, sleep: vi.fn(), wake: vi.fn() }, headlessStep: vi.fn() };
            const park = new PhaserLoopPark();
            park.simulate(game);
            // Most of the limit goes by with the model still out: nothing is drawn.
            await vi.advanceTimersByTimeAsync(59_000);
            expect(drawn).not.toHaveBeenCalled();
            land();
            await vi.advanceTimersByTimeAsync(TWO_FRAMES_MS);
            expect(drawn).toHaveBeenCalledOnce();
            park.wake();
        });

        it('rests while the player is indoors, and is back once the view has drawn, or after a limit', async () => {
            const { walk, flush } = setup();
            walk.attachSource(source());
            flush();
            const wake = walk.rest();
            expect(walk.resting()).toBe(true);
            const back = vi.fn();
            void wake(1000).then(back);
            expect(walk.resting()).toBe(false);
            await vi.advanceTimersByTimeAsync(0);
            expect(back).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(2 * TWO_FRAMES_MS);
            expect(back).toHaveBeenCalledOnce();
            // A page that draws no frame does not stay black.
            vi.stubGlobal('requestAnimationFrame', () => 0);
            void walk.rest()(1000).then(back);
            await vi.advanceTimersByTimeAsync(1000);
            expect(back).toHaveBeenCalledTimes(2);
            vi.unstubAllGlobals();
        });

        it("waits for what the first frame requires past the limit: the house's model, however long it takes", async () => {
            const { walk, flush } = setup();
            walk.attachSource(source());
            flush();
            walk.viewReady();
            let houseIn!: () => void;
            // The yard never answers (its limit lets it go); the house answers late.
            walk.holdFirstFrame(new Promise<void>(() => undefined), 20, new Promise<void>(resolve => { houseIn = resolve; }));
            const drawn = vi.fn();
            void walk.whenDrawn().then(drawn);
            const game = { loop: { callback: () => undefined, sleep: vi.fn(), wake: vi.fn() }, headlessStep: vi.fn() };
            const park = new PhaserLoopPark();
            park.simulate(game);
            await vi.advanceTimersByTimeAsync(10_000);
            expect(drawn).not.toHaveBeenCalled();
            houseIn();
            await vi.advanceTimersByTimeAsync(TWO_FRAMES_MS);
            expect(drawn).toHaveBeenCalledOnce();
            park.wake();
        });

        it('a first-frame hold never outlasts its time limit', async () => {
            const { walk, flush } = setup();
            walk.attachSource(source());
            flush();
            walk.holdFirstFrame(new Promise<void>(() => undefined), 20);
            const drawn = vi.fn();
            void walk.whenDrawn().then(drawn);
            const game = { loop: { callback: () => undefined, sleep: vi.fn(), wake: vi.fn() }, headlessStep: vi.fn() };
            const park = new PhaserLoopPark();
            park.simulate(game);
            await vi.advanceTimersByTimeAsync(19);
            expect(drawn).not.toHaveBeenCalled();
            // The limit, then the view's two frames: drawn, with the model never landing.
            await vi.advanceTimersByTimeAsync(1 + TWO_FRAMES_MS);
            expect(drawn).toHaveBeenCalledOnce();
            park.wake();
        });
    });

    it("stops answering a 3D view's simulate once its injector is destroyed, even left open", async () => {
        // The listener set is module state shared by every spec in a worker:
        // an open service from a torn-down TestBed used to queue animation
        // frames inside a later file's fake-timer test (reset-game.spec).
        const { walk, flush } = setup();
        walk.attachSource(source());
        flush();
        expect(walk.isOpen()).toBe(true);
        TestBed.resetTestingModule();
        const frame = vi.spyOn(globalThis, 'requestAnimationFrame');
        const game = { loop: { callback: () => undefined, sleep: vi.fn(), wake: vi.fn() }, headlessStep: vi.fn() };
        const park = new PhaserLoopPark();
        park.simulate(game);
        await Promise.resolve();
        await Promise.resolve();
        expect(frame).not.toHaveBeenCalled();
        park.wake();
    });

    it("hands the walker the open view's camera azimuth, and 0 whenever the view is down (doc 77 §6, W1)", () => {
        const { walk, preference, flush } = setup();
        // Nothing attached, nothing open: grid-aligned, whatever was reported.
        walk.reportCamera(yawCamera(0.4));
        expect(walk.inputYaw()).toBe(0);
        walk.attachSource(source());
        flush();
        expect(walk.isOpen()).toBe(true);
        walk.reportCamera(yawCamera(0.4));
        expect(walk.inputYaw()).toBe(0.4);
        walk.reportCamera(yawCamera(-0.4));
        expect(walk.inputYaw()).toBe(-0.4);
        // A broken report is no turn, and so is none.
        walk.reportCamera(yawCamera(Number.NaN));
        expect(walk.inputYaw()).toBe(0);
        walk.reportCamera(null);
        expect(walk.inputYaw()).toBe(0);
        walk.reportCamera(yawCamera(0.4));
        // The 2D camp: the view goes, and so does the turn.
        preference.setRenderer('2d');
        flush();
        expect(walk.isOpen()).toBe(false);
        expect(walk.inputYaw()).toBe(0);
    });

    it("keeps the open view's framing, and puts the next view's camera on a kept one at once, once; dropped with the plot (owner 2026-11-21)", async () => {
        const { walk, preference, flush } = setup();
        const { step } = CAMP_3D.camera.free;
        const first = stageCamera(9);
        walk.reportCamera(first);
        // Not drawn in 3D: nothing to keep.
        expect(walk.framing()).toBeNull();
        walk.attachSource(source());
        flush();
        expect(walk.framing()).toEqual({ az: 0, dist: 9 });
        first.turn(1);
        first.zoomTo(7);
        expect(walk.framing()).toEqual({ az: step, dist: 7 });
        walk.reportCamera(null);
        expect(walk.framing()).toBeNull();

        // The next view's first report takes the kept framing, snapped: no turn left to ease.
        const kept = { az: 3, dist: 7 };
        walk.resumeFraming(kept);
        const back = stageCamera();
        walk.reportCamera(back);
        expect(back.goal.az).toBe(3);
        expect(back.goal.dist).toBe(7);
        expect(back.azimuth).toBe(3);
        expect(back.isTurning).toBe(false);
        // Its later reports, and a later view, are left alone.
        back.swing(-1);
        walk.reportCamera(back);
        expect(back.goal.az).toBe(2);
        const later = stageCamera();
        walk.reportCamera(later);
        expect(later.goal.az).toBe(0);

        walk.resumeFraming(kept);
        preference.setRenderer('2d');
        flush();
        await walk.leavePlot();
        const after = stageCamera();
        walk.reportCamera(after);
        expect(after.goal.az).toBe(0);
    });

    it('serves the facts and the frame the scene registered', () => {
        const frame: PlotFrame = {
            terrainId: 'forest',
            leader: { species: 'Pikachu', variant: {}, x: 1, y: 2, dir: 'down', moving: false, running: false, sitting: false },
            ghosts: [], residents: [], prompt: null, chat: [], pickups: [], stageActors: [],
            camera: { x: 0, y: 0, following: true },
        };
        const { walk } = setup();
        walk.attachSource(source('forest', frame));
        expect(walk.plotFacts()).toEqual(facts('forest'));
        expect(walk.plotFrame()).toBe(frame);
    });

    it("hands a canvas tap and the held right button's ground point to the attached source, and to nothing once it detaches (doc 77 §6, W2; owner 2026-11-21)", () => {
        const { walk } = setup();
        expect(() => walk.tap()).not.toThrow();
        const tap = vi.fn();
        const face = vi.fn();
        const detach = walk.attachSource({ ...source('forest'), tap, face });
        const at = { point: { x: 120, y: 340 }, piece: 'table-1' };
        walk.tap(at);
        walk.tap();
        walk.face({ x: 80, y: 90 });
        expect(tap.mock.calls).toEqual([[at], [null]]);
        expect(face).toHaveBeenCalledExactlyOnceWith({ x: 80, y: 90 });
        detach();
        walk.tap(at);
        walk.face({ x: 80, y: 90 });
        expect(tap).toHaveBeenCalledTimes(2);
        expect(face).toHaveBeenCalledOnce();
        // A source with no tap or face of its own is fine too.
        walk.attachSource(source('forest'));
        expect(() => walk.tap(at)).not.toThrow();
        expect(() => walk.face({ x: 1, y: 1 })).not.toThrow();
    });
});
