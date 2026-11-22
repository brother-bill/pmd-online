import { EventEmitter } from 'node:events';
import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import type { DistrictAmbience } from '../../../../core/scenes/district-kit/ambience/district-ambience';
import type { GraphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import type { ZoneAmbienceDependencies } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { zoneAmbienceQuality } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { DistrictScene } from './district.scene';

/**
 * `DistrictScene.mountDistrictAmbience` hands the zone ambience the video
 * setting's two steps, read live from `GraphicsSettingsService.preset`: Low
 * and the software row are Light, every other preset (and Custom) Full.
 */
function mount(preset: GraphicsPreset | null) {
    const current = signal<GraphicsPreset | null>(preset);
    const scene = Object.assign(Object.create(DistrictScene.prototype) as DistrictScene, {
        descriptor: { key: 'test-zone', image: 'test-zone.png' },
        worldArt: { below: { frame: { realWidth: 64, realHeight: 48 } } },
        lightingVisit: { current: () => () => true },
        scene: { isActive: () => true },
        events: new EventEmitter(),
        poiSheets: { initFromCache: vi.fn() },
        assetService: { getAssetUrl: (key: string) => key },
        ambienceSettings: { alwaysDaytime: () => false, reduceMotion: () => false },
        ambienceGraphics: { preset: current },
        effectiveReducedMotion: () => false,
    });
    Reflect.apply(Reflect.get(scene, 'mountDistrictAmbience') as (options: object) => void, scene, [{ slug: 'test-zone' }]);
    const ambience = Reflect.get(scene, 'districtAmbience') as DistrictAmbience;
    const dependencies = Reflect.get(ambience, 'dependencies') as ZoneAmbienceDependencies;
    return { ambience, dependencies, current };
}

describe('district ambience quality', () => {
    it.each([['software', 'light'], ['low', 'light'], ['medium', 'full'], ['high', 'full'], ['ultra', 'full'], [null, 'full']] as const)(
        'supplies %s as %s', async (preset, quality) => {
            const h = mount(preset);
            expect(zoneAmbienceQuality(h.dependencies)).toBe(quality);
            await h.ambience.ready;
            h.ambience.destroy();
        });

    it('reads the preset live, not once at mount', async () => {
        const h = mount('high');
        expect(h.dependencies.quality?.()).toBe('full');
        h.current.set('low');
        expect(h.dependencies.quality?.()).toBe('light');
        await h.ambience.ready;
        h.ambience.destroy();
    });
});
