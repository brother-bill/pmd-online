import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_VFX } from '../../config/camp-3d-vfx.config';
import { graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { CampFire, CampLazyFireVfx, type CampFireVfxChunk } from './camp-3d-fire-host';
import * as Camp3dVfx from './camp-3d-vfx';
import { FIRE_COLOURS } from './camp-3d-vfx';

/**
 * The campfire's look (owner 2026-11-04: at Medium it read as a white-hot
 * blob under bloom). A warm fire that flickers, and a static glow under
 * reduced motion. Its light and glow are the camp chunk's
 * (`camp-3d-fire-host.ts`); its flames, embers and smoke are the effects
 * chunk's (`camp-3d-vfx.ts`), joining the fire when that lands.
 */

/** A fire with its particles, as the effects chunk dresses it once it lands. */
function litFire(): CampFire {
    const fire = new CampFire(new THREE.Vector3());
    fire.addParticles(Camp3dVfx);
    return fire;
}

const byName = (fire: CampFire, name: string) => fire.group.getObjectByName(`camp-3d-fire-${name}`) as THREE.Points;

/** Hue in degrees and saturation of a linear RGB triple. */
function hueSat([r, g, b]: readonly number[]): { hue: number; sat: number } {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    const hue = d === 0 ? 0 : max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
    return { hue: (hue + 360) % 360, sat: max === 0 ? 0 : d / max };
}

describe('CampFire', () => {
    it('blends its flames rather than adding them, so their overlap converges on the flame colour instead of summing to white', () => {
        const fire = litFire();
        const flames = byName(fire, 'flames').material as THREE.ShaderMaterial;
        expect(flames.blending).toBe(THREE.NormalBlending);
        expect(flames.transparent).toBe(true);
        expect(flames.depthWrite).toBe(false);
        // The tiny embers may still add: they never stack.
        expect((byName(fire, 'embers').material as THREE.ShaderMaterial).blending).toBe(THREE.AdditiveBlending);
        fire.dispose();
    });

    it('draws a warm yellow-to-red flame, saturated and never white, bright enough for the bloom to catch in its hue', () => {
        for (const rgb of [FIRE_COLOURS.root, FIRE_COLOURS.body, FIRE_COLOURS.tip, FIRE_COLOURS.ember]) {
            const { hue, sat } = hueSat(rgb);
            expect(hue, `${rgb}`).toBeGreaterThanOrEqual(0);
            expect(hue, `${rgb}`).toBeLessThanOrEqual(45);
            expect(sat, `${rgb}`).toBeGreaterThan(0.8);
        }
        // The brightest flame channel clears the bloom's threshold; blue stays far under it.
        const root = FIRE_COLOURS.root.map(v => v * FIRE_COLOURS.flameGain);
        expect(Math.max(...root)).toBeGreaterThan(CAMP_3D.post.bloom.threshold);
        expect(root[2]).toBeLessThan(CAMP_3D.post.bloom.threshold * 0.5);
        expect(FIRE_COLOURS.flameGain).toBeLessThanOrEqual(1.5);
    });

    it('burns by the time of day\'s blend: half way into the night, half way between the two factors', () => {
        const fire = litFire();
        const { timeFactor, light } = CAMP_3D_VFX.fire;
        fire.setTimeOfDay({ day: 0, golden: 0.5, night: 0.5 });
        fire.step(0, true);
        // Reduced motion holds the flicker at 0.9.
        expect(fire.light.intensity).toBeCloseTo(light.intensity * 0.9 * (timeFactor.golden + timeFactor.night) / 2, 9);
        fire.setTimeOfDay('day');
        fire.step(0, true);
        expect(fire.light.intensity).toBeCloseTo(light.intensity * 0.9 * timeFactor.day, 9);
        fire.dispose();
    });

    it('flickers its light while motion is allowed', () => {
        const fire = litFire();
        const seen = new Set<number>();
        for (let i = 0; i < 6; i++) {
            fire.step(i * 0.137, false);
            seen.add(Number(fire.light.intensity.toFixed(4)));
        }
        expect(seen.size).toBeGreaterThan(3);
        expect(fire.drawCalls).toBe(4);
        fire.dispose();
    });

    it('under reduced motion is a static glow: a steady light, still flames, and no embers or smoke hanging in the air', () => {
        const fire = litFire();
        fire.applyGraphics(graphicsPreset('medium'));
        fire.step(1.3, true);
        const steady = fire.light.intensity;
        fire.step(2.9, true);
        expect(fire.light.intensity).toBe(steady);
        expect(byName(fire, 'flames').visible).toBe(true);
        expect(byName(fire, 'embers').visible).toBe(false);
        expect(byName(fire, 'smoke').visible).toBe(false);
        expect(fire.drawCalls).toBe(2);
        // Motion back on: the embers and smoke return.
        fire.step(3.1, false);
        expect(byName(fire, 'embers').visible).toBe(true);
        expect(byName(fire, 'smoke').visible).toBe(true);
        // Low still shows the glow alone, whatever the motion.
        fire.applyGraphics(graphicsPreset('low'));
        fire.step(3.2, true);
        expect(fire.drawCalls).toBe(1);
        fire.dispose();
    });

    it('stands its light and glow before the particles come, and they take its state when they join', () => {
        const fire = new CampFire(new THREE.Vector3());
        fire.applyGraphics(graphicsPreset('medium'));
        fire.step(1, true);
        // The light is in the light count from the first frame: the particles bring none.
        expect(fire.light.visible).toBe(true);
        expect(fire.hasParticles).toBe(false);
        expect(fire.drawCalls).toBe(1);
        expect(fire.group.getObjectByName('camp-3d-fire-glow')).toBeDefined();
        fire.addParticles(Camp3dVfx);
        // Reduced motion already held: the flames join still, the embers and smoke stay out.
        expect(byName(fire, 'flames').visible).toBe(true);
        expect(byName(fire, 'embers').visible).toBe(false);
        expect(fire.drawCalls).toBe(2);
        let lights = 0;
        fire.group.traverse(object => {
            if (object instanceof THREE.Light) lights++;
        });
        expect(lights).toBe(1);
        // Dressed once: a second landing adds nothing.
        fire.addParticles(Camp3dVfx);
        expect(fire.group.children.filter(child => child instanceof THREE.Points)).toHaveLength(3);
        fire.dispose();
    });

    it('frees particles that land on a fire already put out', () => {
        const fire = new CampFire(new THREE.Vector3());
        fire.dispose();
        const made = vi.fn(Camp3dVfx.campFireParticles);
        fire.addParticles({ campFireParticles: made });
        expect(made).not.toHaveBeenCalled();
        expect(fire.hasParticles).toBe(false);
    });
});

describe('CampLazyFireVfx', () => {
    it('asks for no chunk on Low or the software row, and once from the first setting that lights a fire', async () => {
        const load = vi.fn(async (): Promise<CampFireVfxChunk> => Camp3dVfx);
        const landed = vi.fn();
        const vfx = new CampLazyFireVfx(load, landed);
        vfx.want(graphicsPreset('low'));
        vfx.want(graphicsPreset('software'));
        await vfx.ready;
        expect(load).not.toHaveBeenCalled();
        expect(vfx.chunk).toBeNull();
        vfx.want(graphicsPreset('medium'));
        vfx.want(graphicsPreset('high'));
        await vfx.ready;
        expect(load).toHaveBeenCalledTimes(1);
        expect(landed).toHaveBeenCalledWith(Camp3dVfx);
        expect(vfx.chunk).toBe(Camp3dVfx);
        vfx.dispose();
    });

    it('asks again after a chunk that failed to arrive, and dresses nothing once disposed', async () => {
        const load = vi.fn<() => Promise<CampFireVfxChunk>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(Camp3dVfx);
        const landed = vi.fn();
        const vfx = new CampLazyFireVfx(load, landed);
        vfx.want(graphicsPreset('high'));
        await vfx.ready;
        expect(vfx.chunk).toBeNull();
        vfx.want(graphicsPreset('high'));
        const ready = vfx.ready;
        vfx.dispose();
        await ready;
        expect(load).toHaveBeenCalledTimes(2);
        expect(landed).not.toHaveBeenCalled();
    });

    it('with no loader, burns without particles and never asks', async () => {
        const vfx = new CampLazyFireVfx(null, vi.fn());
        vfx.want(graphicsPreset('ultra'));
        await vfx.ready;
        expect(vfx.chunk).toBeNull();
    });
});
