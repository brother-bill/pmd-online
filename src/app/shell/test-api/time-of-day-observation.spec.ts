import { enableProdMode, isDevMode } from '@angular/core';
import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { environment } from '../../../environments/environment';
import { TestApiService } from './test-api.service';
import { observeTimeOfDay, rectContains, rectsCover, type TimeOfDayObservation } from './time-of-day-observation';

interface Api { timeOfDayLayer(): TimeOfDayObservation | null }
const testWindow = window as unknown as { __pmdTestApi?: Api };
const initialDebug = environment.debugHooks;
afterEach(() => {
    delete testWindow.__pmdTestApi;
    environment.debugHooks = initialDebug;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

function image(texture: string, frame: string, extra: Record<string, unknown> = {}) {
    return { texture: { key: texture }, frame: { name: frame }, x: 0, y: 0, originX: 0, originY: 0,
        displayWidth: 480, displayHeight: 312, visible: true, alpha: 1, depth: 0, ...extra };
}

/** A Friend Area at night: a 480×312 painting, its dusk twin, and the left backdrop mirror (unpaired, a stale bake). */
function district(
    view: { x: number; y: number; width: number; height: number },
    twin: Record<string, unknown> = {},
    mirrorExtra: Record<string, unknown> = {},
) {
    const painting = image('zone-volcanic-pit', '__BASE');
    const dusk = image('__dusk-1', '__BASE', { alpha: 0.9, ...twin });
    // Flipped left-right: Phaser keeps the display width positive and flips the draw.
    const mirror = image('zone-volcanic-pit', 'letterbox:left:0,0,160,312', { x: -160, displayWidth: 160, depth: -10, ...mirrorExtra });
    const scene = {
        scene: { key: 'ZoneScene', isActive: () => true },
        cameras: { main: {
            zoom: 4, worldView: view, useBounds: true,
            getBounds: () => ({ x: 0, y: 0, width: 480, height: 312 }),
        } },
        worldArt: { below: painting },
        timeOfDayDraws: () => [{ day: painting, night: dusk }, { day: mirror }],
        outdoorLightingFrame: () => ({ tint: 0x6070a0, duskMix: 1, nightStrength: 1, emissiveStrength: 1, shadow: { x: 0, y: 0 }, lightModulation: 1 }),
    };
    return scene as unknown as Phaser.Scene;
}

describe('time-of-day observation (__pmdTestApi.timeOfDayLayer)', () => {
    it('reads only a live scene that reports its lit surfaces', () => {
        expect(observeTimeOfDay(undefined)).toBeNull();
        expect(observeTimeOfDay({ scene: { key: 'Title', isActive: () => true } } as unknown as Phaser.Scene)).toBeNull();
        const parked = district({ x: 0, y: 0, width: 480, height: 270 });
        (parked as unknown as { scene: { isActive: () => boolean } }).scene.isActive = () => false;
        expect(observeTimeOfDay(parked)).toBeNull();
    });

    it('a filled view: the painting and its night twin share one rect and cover the view', () => {
        const observed = observeTimeOfDay(district({ x: 0, y: 21, width: 480, height: 270 }))!;
        expect(observed.scene).toBe('ZoneScene');
        expect(observed.zoom).toBe(4);
        expect(observed.bounds).toEqual({ x: 0, y: 0, width: 480, height: 312 });
        expect(observed.lighting).toEqual({ tint: 0x6070a0, duskMix: 1, nightStrength: 1 });
        expect(observed.draws.map(d => [d.kind, d.painting, d.texture])).toEqual([
            ['day', true, 'zone-volcanic-pit'], ['night', true, '__dusk-1'], ['day', false, 'zone-volcanic-pit'],
        ]);
        expect(observed.draws[2].rect).toEqual({ x: -160, y: 0, width: 160, height: 312 });
        expect(observed.paintingRect).toEqual({ x: 0, y: 0, width: 480, height: 312 });
        expect(observed.viewInsideBounds).toBe(true);
        expect(observed.coversView).toBe(true);
    });

    it('the 2026-11-22 Volcanic Pit: a view wider than the painting is neither inside the map nor covered', () => {
        // Zoom 3 on a 1920×1080 game: 640×360 world px over a 480×312 painting, centred.
        const observed = observeTimeOfDay(district({ x: -80, y: -24, width: 640, height: 360 }))!;
        expect(observed.viewInsideBounds).toBe(false);
        expect(observed.coversView).toBe(false);
    });

    it('a side margin the lit mirror fills is covered; one past the mirror, or an unlit mirror, is not', () => {
        // Zoom 5 on a phone's 2338-wide game over a 456-wide painting: 12 world px past each side.
        const margin = { x: -6, y: 0, width: 480, height: 216 };
        const lit = observeTimeOfDay(district(margin))!;
        expect(lit.viewInsideBounds).toBe(false);
        expect(lit.coversView).toBe(true);
        // The right side has no mirror in this double: the view's right edge past 480 is a hole.
        expect(observeTimeOfDay(district({ x: -6, y: 0, width: 490, height: 216 }))!.coversView).toBe(false);
        // A mirror that is hidden does not count.
        expect(observeTimeOfDay(district(margin, {}, { visible: false }))!.coversView).toBe(false);
    });

    it('a night twin drawn at other bounds than its day draw is caught', () => {
        const observed = observeTimeOfDay(district({ x: 0, y: 0, width: 480, height: 270 }, { displayHeight: 200 }))!;
        expect(observed.paintingRect).toEqual({ x: 0, y: 0, width: 480, height: 200 });
        expect(observed.coversView).toBe(false);
    });

    it('rectsCover: exact over a union, holes included', () => {
        const view = { x: 0, y: 0, width: 100, height: 100 };
        expect(rectsCover([{ x: 0, y: 0, width: 50, height: 100 }, { x: 50, y: 0, width: 50, height: 100 }], view)).toBe(true);
        // A corner left out (the flat matte block of the report).
        expect(rectsCover([
            { x: 0, y: 0, width: 100, height: 80 }, { x: 0, y: 80, width: 80, height: 20 },
        ], view)).toBe(false);
        expect(rectsCover([], view)).toBe(false);
        expect(rectsCover([], { x: 0, y: 0, width: 0, height: 0 })).toBe(true);
    });

    it('rectContains allows half a px of float, no more', () => {
        const outer = { x: 0, y: 0, width: 480, height: 312 };
        expect(rectContains(outer, { x: -0.25, y: 0, width: 480.5, height: 312 })).toBe(true);
        expect(rectContains(outer, { x: -1, y: 0, width: 480, height: 312 })).toBe(false);
    });

    it('stays closed in optimized production without debug hooks', () => {
        const scene = district({ x: 0, y: 0, width: 480, height: 270 });
        const service = Object.create(TestApiService.prototype) as TestApiService;
        Object.assign(service, { scenes: { getCurrentScene: () => scene }, installEventLogs: vi.fn().mockResolvedValue(undefined) });
        (service as unknown as { installHooks(): void }).installHooks();
        const api = testWindow.__pmdTestApi!;
        vi.stubGlobal('ngDevMode', true);
        enableProdMode();
        expect(isDevMode()).toBe(false);
        environment.debugHooks = false;
        expect(api.timeOfDayLayer()).toBeNull();
        environment.debugHooks = true;
        expect(api.timeOfDayLayer()?.coversView).toBe(true);
    });
});
