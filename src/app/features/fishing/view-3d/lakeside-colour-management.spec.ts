import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../home/config/camp-3d.config';
import { campAtmosphere } from '../../home/config/camp-3d-atmosphere.config';
import { CampLook } from '../../home/view-3d/camp/camp-3d-look';
import { foliageUniforms } from '../../home/view-3d/camp/camp-3d-materials';
import { LakesideScene } from './lakeside-scene';

/**
 * three's `ColorManagement.enabled` is one switch for the whole module, and
 * specs (like the app) share that module. The lake used to turn it off in its
 * constructor and never put it back, so after one fishing visit the camp's
 * and the home room's colours changed for the rest of the session
 * (2026-11-19). The rule now (doc 44 §5.3): no 3D view writes the switch, and
 * the lake gets its unconverted look from its own pipeline instead.
 */

/** A WebGLRenderer with no GL behind it: what the lake's constructor and `dispose` touch. */
function headlessRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
    return {
        domElement: canvas,
        outputColorSpace: '',
        setAnimationLoop: () => undefined,
        setPixelRatio: () => undefined,
        setSize: () => undefined,
        getDrawingBufferSize: (target: THREE.Vector2) => target.set(640, 360),
        render: () => undefined,
        info: { render: { calls: 0, triangles: 0 } },
        getContext: () => ({ getExtension: () => null, getParameter: () => '' }),
        dispose: () => undefined,
        forceContextLoss: () => undefined,
    } as unknown as THREE.WebGLRenderer;
}

function buildLake(): LakesideScene {
    const offline = (): Promise<never> => Promise.reject(new Error('no sprites in this spec'));
    return new LakesideScene(document.createElement('canvas'), {
        night: 0.35,
        twilight: 'dusk',
        reducedMotion: true,
        resolveAssetUrl: rel => rel,
        createRenderer: headlessRenderer,
        spriteSheets: { fetchJson: offline, loadImage: offline },
    });
}

/** Every `THREE.Color` reachable from `root`: lights, fog, material colours, shader uniforms. */
function colours(root: THREE.Scene, extra: Record<string, THREE.Color> = {}): Record<string, number[]> {
    const out: Record<string, number[]> = {};
    const take = (path: string, value: unknown): void => {
        if (value instanceof THREE.Color) out[path] = value.toArray();
    };
    if (root.fog) take('fog', root.fog.color);
    let n = 0;
    root.traverse(object => {
        const at = `${n++}:${object.type}`;
        const light = object as THREE.Light & { groundColor?: THREE.Color };
        if (light.isLight) {
            take(`${at}.color`, light.color);
            take(`${at}.groundColor`, light.groundColor);
        }
        const material = (object as THREE.Mesh).material;
        for (const [m, mat] of (Array.isArray(material) ? material : material ? [material] : []).entries()) {
            for (const [key, value] of Object.entries(mat)) take(`${at}.material${m}.${key}`, value);
            const uniforms = (mat as THREE.ShaderMaterial).uniforms ?? {};
            for (const [key, uniform] of Object.entries(uniforms)) take(`${at}.material${m}.uniforms.${key}`, uniform.value);
        }
    });
    for (const [key, value] of Object.entries(extra)) take(key, value);
    return out;
}

/** A lake's colours, read off its scene graph before `dispose` clears it. */
function lakeColours(): Record<string, number[]> {
    const lake = buildLake();
    try {
        return colours(lake['scene']);
    } finally {
        lake.dispose();
    }
}

/** The camp's light, sky and air at each time of day and at a dusk blend. */
function campColours(): Record<string, Record<string, number[]>> {
    const scene = new THREE.Scene();
    const uniforms = foliageUniforms();
    const look = new CampLook(scene, uniforms);
    const out: Record<string, Record<string, number[]>> = {};
    const times = { day: 'day', golden: 'golden', night: 'night', dusk: { day: 0, golden: 0.5, night: 0.5 } } as const;
    for (const [name, time] of Object.entries(times)) {
        look.setTime(time);
        out[name] = colours(scene, { gradeTint: look.rig.grade.tintOffset, gradeLift: look.rig.grade.lift, uRim: uniforms.uRim.value });
    }
    look.dispose();
    return out;
}

describe('three colour management and the lake (doc 44 §5.3)', () => {
    // Each test starts where the app does, with the switch at three's default,
    // so one that leaks cannot hide another, and none leaks into a later file.
    // jsdom has no 2D canvas; the tackle's emote already draws nothing without one.
    beforeEach(() => {
        THREE.ColorManagement.enabled = true;
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    });
    afterEach(() => {
        THREE.ColorManagement.enabled = true;
        vi.restoreAllMocks();
    });

    it('leaves the switch on: a lake built and disposed does not touch it', () => {
        expect(THREE.ColorManagement.enabled).toBe(true);
        const lake = buildLake();
        expect(THREE.ColorManagement.enabled).toBe(true);
        lake.dispose();
        expect(THREE.ColorManagement.enabled).toBe(true);
    });

    it('gives a camp after a lake visit the colours of a camp without one', () => {
        const before = campColours();
        const lake = buildLake();
        lake.dispose();
        const after = campColours();
        expect(after).toEqual(before);
        // …and both are the colour-managed camp: its hex rows read as sRGB, linearized.
        // The sRGB decode by hand, so a switch left off cannot move the expectation too.
        const decode = (byte: number): number => {
            const c = byte / 255;
            return c < 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        // The fog is the day's haze (`camp-3d-atmosphere.config.ts`), and the dome's horizon its own row.
        const haze = campAtmosphere('forest').day.haze;
        const fog = after['day']!['fog']!;
        [16, 8, 0].forEach((shift, i) => expect(fog[i]).toBeCloseTo(decode((haze >> shift) & 255), 6));
        const horizon = CAMP_3D.look.times.day.horizon;
        const sky = Object.entries(after['day']!).find(([key]) => key.endsWith('.uniforms.uHorizon'))![1];
        [16, 8, 0].forEach((shift, i) => expect(sky[i]).toBeCloseTo(decode((horizon >> shift) & 255), 6));
    });

    it('draws the lake in the same colours whether the switch is on or off', () => {
        const managed = lakeColours();
        THREE.ColorManagement.enabled = false;
        let unmanaged: Record<string, number[]>;
        try {
            unmanaged = lakeColours();
        } finally {
            THREE.ColorManagement.enabled = true;
        }
        expect(managed).toEqual(unmanaged);
        // The comparison has teeth: it covers the sky, water, lights, fog and
        // tackle, and those are authored mid-range display values, which a
        // conversion would have moved.
        const keys = Object.keys(managed);
        expect(keys.length).toBeGreaterThan(20);
        for (const key of ['fog', 'uZenith', 'uDeep', 'groundColor']) {
            expect(keys.some(k => k.endsWith(key)), key).toBe(true);
        }
        const midRange = Object.values(managed).flat().filter(v => v > 0.05 && v < 0.95);
        expect(midRange.length).toBeGreaterThan(20);
    });

    it('is the one place the switch is named: no source file under src/app writes it', () => {
        const appRoot = join((globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '', 'src/app');
        const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
            const path = join(dir, entry.name);
            if (entry.isDirectory()) return files(path);
            return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [path] : [];
        });
        const writers = files(appRoot).filter(file => /ColorManagement\s*\.\s*enabled\s*=(?!=)/.test(readFileSync(file, 'utf8')));
        expect(writers).toEqual([]);
    });
});
