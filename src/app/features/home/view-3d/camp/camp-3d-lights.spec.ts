import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_VFX } from '../../config/camp-3d-vfx.config';
import { CAMP_3D_LIGHTS, CAMP_LIGHT_POOL_MAX } from '../../config/camp-3d-lights.config';
import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { BALANCE } from '../../../../shared/config/balance.config';
import { GRAPHICS } from '../../../../shared/config/graphics.config';
import { graphicsPreset, withGraphicsControl, type GraphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { campFireAlive } from './camp-3d-fire-host';
import { burnsAsCampFire, Camp3dLights, campLightPool, campLightStrength, type Camp3dLampSource } from './camp-3d-lights';
import { campTimeBlend } from './camp-time-of-day';
import { useFurnitureShapes } from '../../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * The camp's furniture lights (the camp 3D furniture lights ticket): the
 * pool's share by tier, the strength by the hour, a burning piece's light
 * given once, and the glow tier's ground pools and actor tint.
 */

function lamp(id: string, x: number, over: Partial<Camp3dLampSource> = {}): Camp3dLampSource {
    return {
        id, x, y: 0.6, z: 0, ground: 0.25, fire: false,
        light: { color: 0xff9a3c, intensity: 0.9, distance: 2, decay: 1, lift: 0.35, flicker: true },
        ...over,
    };
}

/** Every point light in the group, and the ones in the scene's light count (visible). */
function pointLights(group: THREE.Object3D): { all: number; counted: number } {
    let all = 0;
    let counted = 0;
    group.traverse(child => {
        if (child instanceof THREE.PointLight) all++;
    });
    group.traverseVisible(child => {
        if (child instanceof THREE.PointLight) counted++;
    });
    return { all, counted };
}

describe('campLightPool — the point lights a tier affords', () => {
    it('hands out none on the phone model tier, and lights only where the campfire lights', () => {
        const byPreset = Object.fromEntries((Object.keys(GRAPHICS.presets) as GraphicsPreset[]).map(preset => [preset, campLightPool(graphicsPreset(preset))]));
        expect(byPreset).toEqual({ software: 0, low: 0, medium: 0, high: 4, ultra: 6 });
        for (const preset of Object.keys(GRAPHICS.presets) as GraphicsPreset[]) {
            const settings = graphicsPreset(preset);
            if (campLightPool(settings) > 0) expect(campFireAlive(settings), preset).toBe(true);
            if (settings.modelTier === 'phone') expect(campLightPool(settings), preset).toBe(0);
        }
        expect(CAMP_LIGHT_POOL_MAX).toBe(6);
    });

    it('reads a Custom row by its own tier and cover: High with the cover under the fire\'s glows', () => {
        const thin = withGraphicsControl(graphicsPreset('high'), 'foliageDensity', CAMP_3D_VFX.fire.fromDensity - 0.05);
        expect(campLightPool(thin)).toBe(0);
        // A row whose textures are the high tier's (the Texture quality control sets the tier).
        const rich = withGraphicsControl(graphicsPreset('medium'), 'textureSize', GRAPHICS.presets.ultra.textureSize);
        expect(rich.modelTier).toBe('high');
        expect(campLightPool(rich)).toBe(CAMP_3D_LIGHTS.pointLights.high);
    });
});

describe('campLightStrength — rising with the night', () => {
    it('is none by day, part at golden hour, all of it at night, and in between on a blend', () => {
        expect(campLightStrength(campTimeBlend('day'))).toBe(0);
        expect(campLightStrength(campTimeBlend('golden'))).toBeCloseTo(1 - CAMP_3D_LIGHTS.daylight.golden, 12);
        expect(campLightStrength(campTimeBlend('night'))).toBe(1);
        const dusk = campLightStrength({ day: 0, golden: 0.5, night: 0.5 });
        expect(dusk).toBeGreaterThan(campLightStrength(campTimeBlend('golden')));
        expect(dusk).toBeLessThan(1);
    });
});

describe('burnsAsCampFire', () => {
    it('burns the explorer campfire set, a real outdoor row that gives light, and nothing plain', () => {
        expect(burnsAsCampFire('explorer_campfire_set')).toBe(true);
        expect(getFurnitureDef('explorer_campfire_set')?.emissive?.flicker).toBe(true);
        expect(getFurnitureDef('explorer_campfire_set')?.outdoors).toBe(true);
        expect(burnsAsCampFire('bench')).toBe(false);
        for (const id of CAMP_3D_LIGHTS.campFirePieces) expect(getFurnitureDef(id), id).toBeDefined();
    });
});

describe('Camp3dLights — a fixed pool, the tier\'s share in the light count', () => {
    it('builds the largest tier\'s pool once, and a setting only hides or shows its lights', () => {
        const lights = new Camp3dLights();
        expect(pointLights(lights.group).all).toBe(CAMP_LIGHT_POOL_MAX);
        const counted: Record<string, number> = {};
        for (const preset of ['ultra', 'high', 'medium', 'low', 'software', 'high'] as const) {
            lights.applyGraphics(graphicsPreset(preset));
            counted[preset] = pointLights(lights.group).counted;
            expect(pointLights(lights.group).all, preset).toBe(CAMP_LIGHT_POOL_MAX);
            expect(lights.state().pool, preset).toBe(campLightPool(graphicsPreset(preset)));
        }
        expect(counted).toEqual({ ultra: 6, high: 4, medium: 0, low: 0, software: 0 });
        lights.dispose();
    });

    it('says when the light count changed, and never for the same setting twice', () => {
        const lights = new Camp3dLights();
        expect(lights.applyGraphics(graphicsPreset('ultra'))).toBe(false);
        expect(lights.applyGraphics(graphicsPreset('ultra'))).toBe(false);
        expect(lights.applyGraphics(graphicsPreset('high'))).toBe(true);
        expect(lights.applyGraphics(graphicsPreset('medium'))).toBe(true);
        // Low and Medium both draw none: the count holds.
        expect(lights.applyGraphics(graphicsPreset('low'))).toBe(false);
        expect(lights.applyGraphics(graphicsPreset('high'))).toBe(true);
        lights.dispose();
    });

    it('keeps the count through the hours and the yard: an idle light is dark, never taken out', () => {
        const lights = new Camp3dLights();
        lights.applyGraphics(graphicsPreset('high'));
        const sources = [lamp('a', 0), lamp('b', 1), lamp('c', 2)];
        for (const [time, yard] of [['day', sources], ['night', sources], ['night', []], ['golden', sources.slice(0, 1)]] as const) {
            lights.setSources(yard);
            lights.setTime(campTimeBlend(time));
            lights.step(0, true, { x: 0, z: 0 });
            expect(pointLights(lights.group).counted, `${time} ${yard.length}`).toBe(4);
        }
        lights.setSources([]);
        lights.step(16, true, { x: 0, z: 0 });
        expect(lights.poolLights().every(light => light.intensity === 0)).toBe(true);
        lights.dispose();
    });

    it('hands the pool to the pieces nearest the pivot at the night\'s strength, none by day', () => {
        const lights = new Camp3dLights();
        lights.applyGraphics(graphicsPreset('high'));
        lights.setSources(Array.from({ length: 6 }, (_, n) => lamp(`p${n}`, n)));
        lights.setTime(campTimeBlend('night'));
        lights.step(0, true, { x: 5.2, z: 0 });
        expect(lights.state().lights.map(light => light.id)).toEqual(['p5', 'p4', 'p3', 'p2']);
        for (const light of lights.state().lights) expect(light.intensity).toBeCloseTo(0.9, 12);
        lights.setTime(campTimeBlend('day'));
        lights.step(16, true, { x: 5.2, z: 0 });
        expect(lights.state().lights).toEqual([]);
        lights.dispose();
    });

    it('holds a flame steady under Reduce Motion, and lets it breathe without it', () => {
        const lights = new Camp3dLights();
        lights.applyGraphics(graphicsPreset('ultra'));
        lights.setSources([lamp('flame', 0)]);
        lights.setTime(campTimeBlend('night'));
        const levels = new Set<number>();
        for (let ms = 0; ms < 8_000; ms += 400) {
            lights.step(ms, false, { x: 0, z: 0 });
            levels.add(lights.poolLights()[0].intensity);
        }
        expect(levels.size).toBeGreaterThan(1);
        for (let ms = 0; ms < 8_000; ms += 400) {
            lights.step(ms, true, { x: 0, z: 0 });
            expect(lights.poolLights()[0].intensity).toBeCloseTo(0.9, 12);
        }
        lights.dispose();
    });
});

describe('Camp3dLights — a burning piece gives its light once', () => {
    const fire = lamp('fire', 0, { fire: true });
    const lantern = lamp('lantern', 1);

    it('leaves a burning piece to its own fire where the fire lights: no pool light, no glow', () => {
        const lights = new Camp3dLights();
        lights.setSources([fire, lantern]);
        lights.setTime(campTimeBlend('night'));
        for (const preset of ['ultra', 'high', 'medium'] as const) {
            lights.applyGraphics(graphicsPreset(preset));
            lights.step(0, true, { x: 0, z: 0 });
            const state = lights.state();
            expect([...state.lights.map(light => light.id), ...(state.glows ? ['glow'] : [])], preset)
                .toEqual(state.mode === 'lights' ? ['lantern'] : ['glow']);
            // On Medium the lantern glows alone: the fire's own light is its fire's.
            if (state.mode === 'glow') expect(state.glows, preset).toBe(1);
        }
        lights.dispose();
    });

    it('lays its glow where the fire does not light (Low, software): the glow stands in for its light', () => {
        const lights = new Camp3dLights();
        lights.setSources([fire, lantern]);
        lights.setTime(campTimeBlend('night'));
        for (const preset of ['low', 'software'] as const) {
            lights.applyGraphics(graphicsPreset(preset));
            lights.step(0, true, { x: 0, z: 0 });
            expect(lights.state(), preset).toMatchObject({ mode: 'glow', glows: 2, lights: [], pool: 0 });
        }
        lights.dispose();
    });
});

describe('Camp3dLights — the glow tiers', () => {
    it('keeps every pool under the campfire\'s own glow, at the flicker\'s high, at night', () => {
        // Operator screenshots 2026-11-19: three lanterns' pools were far
        // brighter than anything else in the night scene.
        const peak = CAMP_3D_LIGHTS.glow.glowAlpha * (1 + BALANCE.furnitureLight3d.flickerAmount);
        expect(peak).toBeLessThan(CAMP_3D_VFX.fire.glow.opacity);
        const lights = new Camp3dLights();
        lights.applyGraphics(GRAPHICS.presets.software);
        lights.setSources([lamp('lantern', 0, { light: { color: 0xffffff, intensity: 0.9, distance: 2, decay: 1, lift: 0.35, flicker: true } })]);
        lights.setTime(campTimeBlend('night'));
        for (let ms = 0; ms < 4000; ms += 97) {
            lights.step(ms, false, { x: 0, z: 0 });
            const colour = new THREE.Color();
            lights.glowMesh.getColorAt(0, colour);
            // A white lamp's instance colour is its level: never past the fire's glow.
            expect(Math.max(colour.r, colour.g, colour.b)).toBeLessThan(CAMP_3D_VFX.fire.glow.opacity);
        }
        lights.dispose();
    });

    it('lays a ROUND pool, never a square: the alpha map\'s green, the channel three reads, is clear along every edge', () => {
        // Operator screenshots 2026-11-19: the Forest campfire's glow on the
        // software preset drew as a straight-edged gold quad over the yard,
        // its falloff written into alpha alone while three reads green.
        const lights = new Camp3dLights();
        lights.applyGraphics(GRAPHICS.presets.software);
        lights.setSources([lamp('campfire', 0, { fire: true })]);
        lights.setTime(campTimeBlend('golden'));
        lights.step(0, true, { x: 0, z: 0 });
        expect(lights.state()).toMatchObject({ mode: 'glow', glows: 1 });
        const map = (lights.glowMesh.material as THREE.MeshBasicMaterial).alphaMap as THREE.DataTexture;
        const { data, width, height } = map.image as { data: Uint8Array; width: number; height: number };
        const green = (x: number, y: number) => data[(y * width + x) * 4 + 1];
        for (let i = 0; i < width; i++) {
            for (const [x, y] of [[i, 0], [i, height - 1], [0, i], [width - 1, i]]) expect(green(x, y), `${x},${y}`).toBe(0);
        }
        expect(green(width / 2, height / 2)).toBeGreaterThan(200);
        lights.dispose();
    });

    it('lays one ground pool a piece, on that piece\'s own ground, in ONE instanced draw', () => {
        const lights = new Camp3dLights();
        lights.applyGraphics(graphicsPreset('low'));
        lights.setSources([lamp('a', 0, { ground: 0.25 }), lamp('b', 3, { ground: 0.75 })]);
        lights.setTime(campTimeBlend('night'));
        lights.step(0, true, { x: 0, z: 0 });
        const meshes: THREE.Mesh[] = [];
        lights.group.traverseVisible(child => {
            if (child instanceof THREE.Mesh) meshes.push(child);
        });
        expect(meshes).toEqual([lights.glowMesh]);
        const glow = lights.glowMesh;
        expect(glow.count).toBe(2);
        const at = (i: number) => {
            const matrix = new THREE.Matrix4();
            glow.getMatrixAt(i, matrix);
            return new THREE.Vector3().setFromMatrixPosition(matrix);
        };
        // Instance matrices are float32.
        expect(at(0).y).toBeCloseTo(0.25 + CAMP_3D_LIGHTS.glow.glowLift, 6);
        expect(at(1).y).toBeCloseTo(0.75 + CAMP_3D_LIGHTS.glow.glowLift, 6);
        // Clear of the ground, over the contact blobs.
        expect(CAMP_3D_LIGHTS.glow.glowLift).toBeGreaterThan(CAMP_3D.view.shadowLift);
        // By day it draws nothing at all.
        lights.setTime(campTimeBlend('day'));
        lights.step(16, true, { x: 0, z: 0 });
        expect(glow.visible).toBe(false);
        lights.dispose();
    });

    it('tints an actor in a piece\'s reach with its colour, nearer more, and leaves one past it white', () => {
        const lights = new Camp3dLights();
        lights.applyGraphics(graphicsPreset('low'));
        lights.setSources([lamp('a', 0)]);
        lights.setTime(campTimeBlend('night'));
        lights.step(0, true, { x: 0, z: 0 });
        const near = lights.actorTint(0.2, 0, new THREE.Color());
        const nearer = lights.actorTint(0, 0, new THREE.Color());
        const far = lights.actorTint(5, 0, new THREE.Color());
        expect(far.getHex()).toBe(0xffffff);
        // Warm: the orange light lifts red over blue.
        expect(near.r).toBeGreaterThan(near.b);
        expect(near.r).toBeGreaterThan(1);
        expect(nearer.r).toBeGreaterThan(near.r);
        expect(nearer.r).toBeLessThanOrEqual(1 + CAMP_3D_LIGHTS.actorTint.gain);
        // By day, white.
        lights.setTime(campTimeBlend('day'));
        lights.step(16, true, { x: 0, z: 0 });
        expect(lights.actorTint(0, 0, new THREE.Color()).getHex()).toBe(0xffffff);
        lights.dispose();
    });

    it('leaves the actors white on a lit tier: the pool\'s lights light them as they light a card', () => {
        const lights = new Camp3dLights();
        lights.applyGraphics(graphicsPreset('high'));
        lights.setSources([lamp('a', 0)]);
        lights.setTime(campTimeBlend('night'));
        lights.step(0, true, { x: 0, z: 0 });
        expect(lights.actorTint(0, 0, new THREE.Color()).getHex()).toBe(0xffffff);
        lights.dispose();
    });

    it('holds the glow and the tint steady under Reduce Motion', () => {
        const lights = new Camp3dLights();
        lights.applyGraphics(graphicsPreset('low'));
        lights.setSources([lamp('a', 0)]);
        lights.setTime(campTimeBlend('night'));
        const tints = new Set<number>();
        const glows = new Set<number>();
        const colour = new THREE.Color();
        for (let ms = 0; ms < 8_000; ms += 400) {
            lights.step(ms, true, { x: 0, z: 0 });
            tints.add(lights.actorTint(0.3, 0, colour).r);
            lights.glowMesh.getColorAt(0, colour);
            glows.add(colour.r);
        }
        expect([tints.size, glows.size]).toEqual([1, 1]);
        lights.dispose();
    });
});
