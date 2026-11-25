import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_VFX } from '../../config/camp-3d-vfx.config';
import { graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { CampFire, CampLazyFireVfx, type CampFireVfxChunk } from './camp-3d-fire-host';
import { CampFlame, flameTongues } from './camp-3d-flame';
import { CampSmokeColumn } from './camp-3d-smoke';
import { campWindGust } from '../../lib/flower-sway';
import * as Camp3dVfx from './camp-3d-vfx';
import { FIRE_COLOURS } from './camp-3d-vfx';

/**
 * The campfire's look (owner 2026-11-04: at Medium it read as a white-hot
 * blob under bloom). A warm fire that flickers, and a static glow under
 * reduced motion. Its light and glow are the camp chunk's
 * (`camp-3d-fire-host.ts`); its flame (`camp-3d-flame.ts`), embers and
 * smoke (`camp-3d-smoke.ts`) are the effects chunk's (`camp-3d-vfx.ts`), joining the fire when
 * that lands.
 */

/** A fire with its particles, as the effects chunk dresses it once it lands. */
function litFire(): CampFire {
    const fire = new CampFire(new THREE.Vector3());
    fire.addParticles(Camp3dVfx);
    return fire;
}

const byName = (fire: CampFire, name: string) => fire.group.getObjectByName(`camp-3d-fire-${name}`) as THREE.Mesh | THREE.Points;

/** A drawn layer of the fire: the flame's mesh or a point set (the glow is a sprite, neither). */
const isLayer = (object: THREE.Object3D) => object instanceof THREE.Mesh || object instanceof THREE.Points;

/** Hue in degrees and saturation of a linear RGB triple. */
function hueSat([r, g, b]: readonly number[]): { hue: number; sat: number } {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    const hue = d === 0 ? 0 : max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
    return { hue: (hue + 360) % 360, sat: max === 0 ? 0 : d / max };
}

describe('CampFire', () => {
    it('blends its flame rather than adding it, so where tongues overlap the flame colour shows instead of a sum to white', () => {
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
        // The body and the tips stay under the root: the brightest flame pixel is the root's.
        for (const [rgb, gain] of [[FIRE_COLOURS.body, FIRE_COLOURS.bodyGain], [FIRE_COLOURS.tip, FIRE_COLOURS.tipGain]] as const) {
            expect(Math.max(...rgb.map(v => v * gain))).toBeLessThanOrEqual(Math.max(...root));
        }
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
        expect(fire.group.children.filter(isLayer)).toHaveLength(3);
        fire.dispose();
    });

    it('frees particles that land on a fire already put out', () => {
        const fire = new CampFire(new THREE.Vector3());
        fire.dispose();
        const made = vi.fn(Camp3dVfx.campFireParticles);
        fire.addParticles({ campFireParticles: made, campPieceFlames: Camp3dVfx.campPieceFlames, campChimneySmoke: Camp3dVfx.campChimneySmoke });
        expect(made).not.toHaveBeenCalled();
        expect(fire.hasParticles).toBe(false);
    });
});

describe('CampFlame', () => {
    const time = () => ({ value: 0 });

    it('is one draw for every kind: one mesh, one card of four corners a tongue', () => {
        for (const kind of Object.keys(CAMP_3D_VFX.flame.kinds) as (keyof typeof CAMP_3D_VFX.flame.kinds)[]) {
            const flame = new CampFlame({ kind, size: 0.5, seed: 3, time: time() });
            const group = new THREE.Group().add(flame.mesh);
            let draws = 0;
            group.traverse(object => {
                if (isLayer(object)) draws++;
            });
            expect(draws, kind).toBe(1);
            const tongues = CAMP_3D_VFX.flame.kinds[kind].tongues;
            expect(flame.mesh.geometry.getAttribute('position').count, kind).toBe(tongues * 4);
            expect(flame.mesh.geometry.index!.count, kind).toBe(tongues * 6);
            flame.dispose();
            expect(flame.mesh.parent).toBeNull();
        }
    });

    it('takes a size: every tongue scales with it, the middle one exactly that tall, and none taller', () => {
        for (const kind of ['campfire', 'torch', 'lantern'] as const) {
            const small = flameTongues(kind, 0.1, 7);
            const big = flameTongues(kind, 0.5, 7);
            expect(big.at(-1)!.height, kind).toBeCloseTo(0.5, 9);
            for (const [i, tongue] of big.entries()) {
                expect(tongue.height, kind).toBeLessThanOrEqual(0.5);
                expect(tongue.height, kind).toBeCloseTo(small[i].height * 5, 9);
                expect(tongue.halfWidth, kind).toBeCloseTo(small[i].halfWidth * 5, 9);
                expect(tongue.x, kind).toBeCloseTo(small[i].x * 5, 9);
            }
        }
    });

    it('lays the ring out beside and behind the middle tongue, which is drawn last, in front, and hottest', () => {
        const tongues = flameTongues('campfire', 1, 1);
        const middle = tongues.at(-1)!;
        expect([middle.x, middle.z, middle.heat]).toEqual([0, 0, 1]);
        const ring = tongues.slice(0, -1);
        expect(ring).toHaveLength(CAMP_3D_VFX.flame.kinds.campfire.tongues - 1);
        // Both sides of the view, every one behind, far to near.
        expect(ring.some(t => t.x < 0) && ring.some(t => t.x > 0)).toBe(true);
        for (const tongue of ring) {
            expect(tongue.z).toBeLessThan(0);
            expect(tongue.heat).toBeLessThan(1);
        }
        expect(ring.map(t => t.z)).toEqual([...ring.map(t => t.z)].sort((a, b) => a - b));
        // A lantern is the middle tongue alone.
        expect(flameTongues('lantern', 1, 1)).toHaveLength(1);
    });

    it('is the same flame for the same seed, and another for another seed', () => {
        expect(flameTongues('campfire', 1, 4)).toEqual(flameTongues('campfire', 1, 4));
        expect(flameTongues('campfire', 1, 4)).not.toEqual(flameTongues('campfire', 1, 5));
    });

    it('licks by its clock uniform alone, and is blended, unlit, out of the depth buffer and out of the shadows', () => {
        const clock = time();
        const flame = new CampFlame({ kind: 'torch', size: 0.2, seed: 1, time: clock });
        const material = flame.mesh.material;
        expect(material.uniforms['uTime']).toBe(clock);
        // No wall clock in the shader or the class: the frozen capture clock drives it through `step`.
        expect(material.vertexShader + material.fragmentShader).not.toMatch(/Date|performance/);
        expect(material.blending).toBe(THREE.NormalBlending);
        expect(material.transparent).toBe(true);
        expect(material.depthWrite).toBe(false);
        expect(material).toBeInstanceOf(THREE.ShaderMaterial);
        expect(flame.mesh.castShadow).toBe(false);
        expect(flame.mesh.userData['castsNoShadow']).toBe(true);
        // Crisp edges: one pixel of antialiasing off the field's own derivative, not a soft falloff.
        expect(material.fragmentShader).toContain('fwidth');
        flame.dispose();
    });

    it('bakes FIRE_COLOURS into its shader: the root at its gain, the body and tips under it, never white', () => {
        const flame = new CampFlame({ kind: 'campfire', size: 0.5, seed: 1, time: time() });
        const vectors = [...flame.mesh.material.fragmentShader.matchAll(/vec3\(([\d.]+), ([\d.]+), ([\d.]+)\)/g)]
            .map(match => match.slice(1, 4).map(Number));
        const root = FIRE_COLOURS.root.map(v => Number((v * FIRE_COLOURS.flameGain).toFixed(3)));
        expect(vectors).toContainEqual(root);
        for (const rgb of vectors) {
            const { hue, sat } = hueSat(rgb);
            expect(hue, `${rgb}`).toBeLessThanOrEqual(45);
            expect(sat, `${rgb}`).toBeGreaterThan(0.8);
            expect(Math.max(...rgb)).toBeLessThanOrEqual(Math.max(...root));
        }
        flame.dispose();
    });

    it('holds one still shape under reduced motion: the fire hands it a clock stopped at 0', () => {
        const fire = litFire();
        const flame = byName(fire, 'flames') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
        fire.step(2.5, false);
        expect(flame.material.uniforms['uTime'].value).toBe(2.5);
        fire.step(3.7, true);
        expect(flame.material.uniforms['uTime'].value).toBe(0);
        fire.step(9.1, true);
        expect(flame.material.uniforms['uTime'].value).toBe(0);
        expect(flame.visible).toBe(true);
        fire.dispose();
    });
});

describe('CampSmokeColumn', () => {
    const time = () => ({ value: 0 });
    const column = (clock = time()) => new CampSmokeColumn({ kind: 'campfire', height: 2.4, seed: 3, time: clock });
    const uniform = <T>(smoke: CampSmokeColumn, name: string) => smoke.mesh.material.uniforms[name].value as T;

    it('is one draw: one ribbon of two corners a row, rising from its source', () => {
        const smoke = column();
        const { segments } = CAMP_3D_VFX.smoke;
        const geometry = smoke.mesh.geometry;
        expect(geometry.getAttribute('position').count).toBe((segments + 1) * 2);
        expect(geometry.index!.count).toBe(segments * 6);
        const heights = Array.from({ length: geometry.getAttribute('corner').count }, (_, i) => geometry.getAttribute('corner').getY(i));
        expect(Math.min(...heights)).toBe(0);
        expect(Math.max(...heights)).toBe(1);
        const group = new THREE.Group().add(smoke.mesh);
        smoke.dispose();
        expect(group.children).toHaveLength(0);
    });

    it('is narrow at the source and widens as it rises, every kind', () => {
        for (const [kind, row] of Object.entries(CAMP_3D_VFX.smoke.kinds)) {
            expect(row.base, kind).toBeGreaterThan(0);
            expect(row.top, kind).toBeGreaterThan(row.base * 3);
            // Thin: never wider than a fifth of its height.
            expect(row.top, kind).toBeLessThanOrEqual(0.2);
        }
        const smoke = column();
        expect(smoke.mesh.material.vertexShader).toContain('mix(uBase, uTop');
        // Thinning to nothing at the top, its edge broken by noise.
        expect(smoke.mesh.material.fragmentShader).toContain('pow(max(1.0 - h');
        expect(smoke.mesh.material.fragmentShader).toContain('smokeFbm');
        smoke.dispose();
    });

    it('takes the light by time of day: gray-white by day, warm at golden hour, cool and faint at night', () => {
        const smoke = column();
        const read = (t: 'day' | 'golden' | 'night') => {
            smoke.setTimeOfDay(t);
            const { r, g, b } = uniform<THREE.Color>(smoke, 'uColor');
            return { r, g, b, alpha: uniform<number>(smoke, 'uAlpha'), foot: uniform<number>(smoke, 'uFoot') };
        };
        const day = read('day');
        const golden = read('golden');
        const night = read('night');
        // Day: near gray, light.
        expect(Math.max(day.r, day.g, day.b) - Math.min(day.r, day.g, day.b)).toBeLessThan(0.05);
        expect(day.g).toBeGreaterThan(0.5);
        // Golden: warm, red over green over blue.
        expect(golden.r).toBeGreaterThan(golden.g);
        expect(golden.g).toBeGreaterThan(golden.b);
        // Night: cool and darker, and fainter than by day.
        expect(night.b).toBeGreaterThan(night.r);
        expect(night.g).toBeLessThan(day.g / 2);
        expect(night.alpha).toBeLessThan(day.alpha * 0.6);
        // The fire lights the foot only after dusk: none by day, all of it at night.
        expect(day.foot).toBe(0);
        expect(golden.foot).toBeGreaterThan(0);
        expect(golden.foot).toBeLessThan(night.foot);
        expect(night.foot).toBe(CAMP_3D_VFX.smoke.kinds.campfire.footGlow);
        // A blend mixes the rows.
        smoke.setTimeOfDay({ day: 0.5, golden: 0, night: 0.5 });
        expect(uniform<number>(smoke, 'uAlpha')).toBeCloseTo((day.alpha + night.alpha) / 2, 9);
        smoke.dispose();
    });

    it('makes a chimney\'s narrower and paler than a campfire\'s, fainter, with no fire under it (the chimney smoke ticket)', () => {
        const fire = CAMP_3D_VFX.smoke.kinds.campfire;
        const chimney = CAMP_3D_VFX.smoke.kinds.chimney;
        const fireHeight = CAMP_3D_VFX.fire.smoke.height * CAMP_3D_VFX.fire.scale;
        const chimneyHeight = CAMP_3D_VFX.chimney.smoke.height;
        // Narrower where it is widest, in world units, at the heights each stands at.
        expect(chimney.top * chimneyHeight).toBeLessThan(fire.top * fireHeight * 0.6);
        expect(chimney.footGlow).toBe(0);
        expect(chimney.density).toBeLessThan(fire.density);
        const campfire = column();
        const flue = new CampSmokeColumn({ kind: 'chimney', height: chimneyHeight, seed: 3, time: time() });
        for (const t of ['day', 'golden', 'night'] as const) {
            campfire.setTimeOfDay(t);
            flue.setTimeOfDay(t);
            const a = uniform<THREE.Color>(campfire, 'uColor');
            const b = uniform<THREE.Color>(flue, 'uColor');
            // Paler: each channel lifted `pale` of the way to white, so the hue keeps the hour's.
            for (const channel of ['r', 'g', 'b'] as const) expect(b[channel], `${t} ${channel}`).toBeCloseTo(a[channel] + (1 - a[channel]) * chimney.pale, 6);
            expect(uniform<number>(flue, 'uAlpha'), t).toBeLessThan(uniform<number>(campfire, 'uAlpha'));
            expect(uniform<number>(flue, 'uFoot'), t).toBe(0);
        }
        campfire.dispose();
        flue.dispose();
    });

    it('drifts with the camp\'s gust where it stands: the foot on the gust of now, the top on the gust its smoke left in', () => {
        const smoke = column();
        smoke.mesh.position.set(6, 0, -3);
        smoke.mesh.updateMatrixWorld();
        smoke.step(4.2);
        const gust = uniform<THREE.Vector2>(smoke, 'uGust');
        const climb = 2.4 / CAMP_3D_VFX.smoke.kinds.campfire.rise;
        expect(gust.x).toBeCloseTo(campWindGust(4.2, 6, -3), 12);
        expect(gust.y).toBeCloseTo(campWindGust(4.2 - climb, 6, -3), 12);
        // Down the lawn's wind, as the grass bends.
        const [x, z] = CAMP_3D.blades.wind.dir;
        const dir = uniform<THREE.Vector2>(smoke, 'uDir');
        expect(dir.length()).toBeCloseTo(1, 9);
        expect(dir.x / dir.y).toBeCloseTo(x / z, 9);
        smoke.dispose();
    });

    it('climbs by its clock uniform and step\'s seconds alone, and is blended, unlit, out of the depth buffer and the shadows', () => {
        const clock = time();
        const smoke = column(clock);
        const material = smoke.mesh.material;
        expect(material.uniforms['uTime']).toBe(clock);
        expect(material.vertexShader + material.fragmentShader).not.toMatch(/Date|performance/);
        expect(material).toBeInstanceOf(THREE.ShaderMaterial);
        expect(material.blending).toBe(THREE.NormalBlending);
        expect(material.transparent).toBe(true);
        expect(material.depthWrite).toBe(false);
        expect(smoke.mesh.castShadow).toBe(false);
        expect(smoke.mesh.userData['castsNoShadow']).toBe(true);
        // Behind the fire's glow and flame: the flame stands in front of its smoke.
        expect(smoke.mesh.renderOrder).toBeLessThan(CAMP_3D_VFX.flame.renderOrder);
        smoke.dispose();
    });

    it('is the fire\'s smoke: the fire hands it its time of day, before and after it lands, and its step\'s seconds', () => {
        const fire = new CampFire(new THREE.Vector3(1, 0, 2));
        fire.setTimeOfDay('night');
        fire.addParticles(Camp3dVfx);
        const smoke = byName(fire, 'smoke') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
        expect(smoke).toBeInstanceOf(THREE.Mesh);
        expect(smoke.material.uniforms['uFoot'].value).toBe(1);
        fire.setTimeOfDay('day');
        expect(smoke.material.uniforms['uFoot'].value).toBe(0);
        fire.group.updateMatrixWorld();
        fire.step(7.5, false);
        expect(smoke.material.uniforms['uTime'].value).toBe(7.5);
        expect((smoke.material.uniforms['uGust'].value as THREE.Vector2).x).toBeCloseTo(campWindGust(7.5, 1, 2), 12);
        fire.dispose();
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
