import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CAMP_3D_PILOT_TERRAINS, Camp3dWalkService, type PlotSceneSource } from './camp-3d-walk.service';
import { HOME_3D_DEVICE } from './home-3d-capability';
import { Home3dOverlayService } from './home-3d-overlay.service';
import { Home3dWalkService } from './home-3d-walk.service';
import { HomeEditorStore } from './home-editor.store';
import {
    HOME_DEVICE_CANNOT_DRAW_3D, SIMPLE_CAMP_STORAGE_KEY, View2dOnlyService, plainRoom, provideHome2dOnlyDevice, view2dOnly,
} from './view-2d-only.service';

/**
 * 2D-only mode (owner 2026-12-21): "if a person's device can't handle the
 * 3D part of our game, we just have a single default 2D base camp that they
 * can't customize", with a message asking for a bug report. One rule
 * (`view2dOnly`), kept in one leaf (`View2dOnlyService`); the scene's half
 * is `plot-2d-only.spec.ts`, the notice's `view-3d-fallback-notice.component.spec.ts`.
 */

function source(): PlotSceneSource {
    return {
        facts: () => ({
            terrainId: 'forest',
            painting: { key: 'plot-forest-below', image: 'feature/district/forest.png', w: 480, h: 336 },
            yardOrigin: { x: 200, y: 120 },
            yard: null,
            house: null,
            sign: null,
        }),
        frame: () => null,
    };
}

/** The walk services over a device that can (or cannot) draw 3D; the editor closed, the 3D switch on. */
function setup(cannot: boolean) {
    const editor = { open: signal(false), room: signal(null), close: vi.fn() };
    TestBed.configureTestingModule({ providers: [
        { provide: HomeEditorStore, useValue: editor },
        { provide: HOME_3D_DEVICE, useValue: () => (cannot ? 'no-webgl' : null) },
        { provide: HOME_DEVICE_CANNOT_DRAW_3D, useValue: () => cannot },
        { provide: CAMP_3D_PILOT_TERRAINS, useValue: ['forest'] },
    ] });
    TestBed.inject(Home3dOverlayService).setForced(true);
    return {
        modes: TestBed.inject(View2dOnlyService),
        camp: TestBed.inject(Camp3dWalkService),
        room: TestBed.inject(Home3dWalkService),
        editor,
    };
}

describe('2D-only mode: the rule (owner 2026-12-21)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('holds when the device cannot draw 3D, or when that surface\'s 3D failed this session; never otherwise', () => {
        expect(view2dOnly(false, false)).toBe(false);
        expect(view2dOnly(true, false)).toBe(true);
        expect(view2dOnly(false, true)).toBe(true);
        expect(view2dOnly(true, true)).toBe(true);
    });

    it('is off by default, so the unit suite (jsdom has no WebGL) plays like a device that can', () => {
        const modes = TestBed.inject(View2dOnlyService);
        expect([modes.camp(), modes.room(), modes.locked(), modes.cannotDraw()]).toEqual([false, false, false, false]);
    });

    it('a device that cannot draw 3D: the camp and the room are both 2D-only, and nothing is customizable', () => {
        TestBed.configureTestingModule({ providers: [{ provide: HOME_DEVICE_CANNOT_DRAW_3D, useValue: () => true }] });
        const modes = TestBed.inject(View2dOnlyService);
        expect([modes.camp(), modes.room(), modes.locked(), modes.cannotDraw()]).toEqual([true, true, true, true]);
    });

    it('a failure is its own surface\'s: the camp\'s makes the camp 2D-only, the room\'s the room; either locks editing', () => {
        const modes = TestBed.inject(View2dOnlyService);
        modes.campHeld.set(true);
        expect([modes.camp(), modes.room(), modes.locked()]).toEqual([true, false, true]);
        modes.campHeld.set(false);
        modes.roomHeld.set(true);
        expect([modes.camp(), modes.room(), modes.locked()]).toEqual([false, true, true]);
    });

    it('the app asks HOME_3D_DEVICE once (a trial WebGL context), on first read, and keeps the answer', () => {
        const device = vi.fn(() => 'no-webgl' as const);
        TestBed.configureTestingModule({ providers: [{ provide: HOME_3D_DEVICE, useValue: device }, provideHome2dOnlyDevice()] });
        const modes = TestBed.inject(View2dOnlyService);
        expect(device).not.toHaveBeenCalled();
        expect(modes.camp()).toBe(true);
        expect(modes.room()).toBe(true);
        modes.campHeld.set(true);
        expect(modes.camp()).toBe(true);
        expect(device).toHaveBeenCalledOnce();
    });

    it('the default room keeps its id and size, and drops every piece, the wallpaper and the floor', () => {
        const room = {
            id: 'main', w: 12, h: 8,
            wallpaper: { tileset: 'wall', variant: 'a' }, floor: { tileset: 'floor', variant: 'b' },
            placed: [{ instanceId: 'p', furnitureId: 'pot', x: 1, y: 1, rot: 0 as const, layer: 'object' as const }],
        };
        expect(plainRoom(room)).toEqual({ id: 'main', w: 12, h: 8, placed: [] });
        expect(room.placed, 'the room handed in is untouched').toHaveLength(1);
    });
});

describe('the simple camp by choice (owner 2026-12-29)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('is both surfaces and no failure, kept on this device, and undone by the same switch', () => {
        const modes = TestBed.inject(View2dOnlyService);
        expect(modes.simple(), 'never without being chosen').toBe(false);
        modes.choose(true);
        expect([modes.simple(), modes.camp(), modes.room(), modes.locked()]).toEqual([true, true, true, true]);
        expect([modes.campForced(), modes.roomForced(), modes.cannotDraw()]).toEqual([false, false, false]);

        TestBed.resetTestingModule();
        const next = TestBed.inject(View2dOnlyService);
        expect(next.simple(), 'the next time the game is opened').toBe(true);
        next.choose(false);
        expect([next.camp(), next.room(), next.locked()]).toEqual([false, false, false]);
        expect(localStorage.getItem(SIMPLE_CAMP_STORAGE_KEY)).toBeNull();
    });

    it('3D chosen again is tried again, where it had failed this session', () => {
        const modes = TestBed.inject(View2dOnlyService);
        modes.campHeld.set(true);
        modes.roomHeld.set(true);
        modes.choose(true);
        modes.choose(false);
        expect([modes.camp(), modes.room()]).toEqual([false, false]);
    });

    it('lasts for the session where nothing can be stored', () => {
        const store = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
        const modes = TestBed.inject(View2dOnlyService);
        modes.choose(true);
        expect(modes.camp()).toBe(true);
        store.mockRestore();
    });

    it('closes the camp in 3D, says nothing went wrong, and offers the way back, which ends the choice', () => {
        const { camp, modes } = setup(false);
        camp.attachSource(source());
        TestBed.tick();
        expect(camp.isOpen()).toBe(true);
        modes.choose(true);
        TestBed.tick();
        expect([camp.isOpen(), camp.interrupted(), camp.offered()]).toEqual([false, false, true]);
        camp.to3d();
        TestBed.tick();
        expect([modes.simple(), camp.isOpen()]).toEqual([false, true]);
    });

    it('fetches no 3D on the way to a camp, and gives no notice there', () => {
        const { camp, modes } = setup(false);
        modes.choose(true);
        camp.announce();
        expect(camp.coming()).toBe(false);
        camp.attachSource(source());
        TestBed.tick();
        expect([camp.isOpen(), camp.interrupted()]).toEqual([false, false]);
    });

    it('a room is entered in 2D with no notice', () => {
        const { room, modes } = setup(false);
        modes.choose(true);
        room.enterRoom();
        expect([room.willShow(), room.interrupted()]).toEqual([false, false]);
    });
});

describe('2D-only mode: the walk services (owner 2026-12-21)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('the camp: a device that cannot draw 3D gets the notice once per visit, with no 3D on offer', async () => {
        const { camp } = setup(true);
        camp.attachSource(source());
        TestBed.tick();
        expect(camp.isOpen()).toBe(false);
        expect(camp.offered(), 'no retry where the device cannot').toBe(false);
        expect(camp.interrupted()).toBe(true);
        camp.dismissInterruption();
        camp.attachSource(source());
        expect(camp.interrupted(), 'once per visit').toBe(false);
        await camp.leavePlot();
        camp.attachSource(source());
        expect(camp.interrupted(), 'the next visit says it again').toBe(true);
    });

    it('the camp: a device that can draw 3D gets no notice on arrival', () => {
        const { camp } = setup(false);
        camp.attachSource(source());
        expect(camp.interrupted()).toBe(false);
    });

    it('the camp\'s failure is the mode\'s camp hold, closes an open editor, and a retry lifts it', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { camp, modes, editor } = setup(false);
        camp.attachSource(source());
        TestBed.tick();
        editor.open.set(true);
        camp.fail('context-lost');
        expect(modes.camp()).toBe(true);
        expect(modes.room()).toBe(false);
        expect(editor.close, 'nothing is customizable in the mode').toHaveBeenCalledOnce();
        editor.open.set(false);
        camp.to3d();
        expect(modes.camp()).toBe(false);
    });

    it('the room: a device that cannot draw 3D gets the notice once per visit to the house; a door between rooms does not repeat it', async () => {
        const { room } = setup(true);
        room.enterRoom();
        expect(room.interrupted()).toBe(true);
        room.dismissInterruption();
        await room.leaveRoom(false);
        room.enterRoom();
        expect(room.interrupted(), 'a door between rooms').toBe(false);
        await room.leaveRoom(true);
        room.enterRoom();
        expect(room.interrupted(), 'the next visit to the house').toBe(true);
    });

    it('the room\'s failure is the mode\'s room hold', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { room, modes } = setup(false);
        room.fail('timeout');
        expect(modes.room()).toBe(true);
        expect(modes.camp()).toBe(false);
        expect(room.held()).toBe(true);
    });
});
