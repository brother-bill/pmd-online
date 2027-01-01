import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import ACCEPTANCE from '../../../../../../docs/art/house-redraw-2015/accepted/acceptance.json';
import NIGHT_ATLAS from '../../../../../../docs/art/house-redraw-2015/accepted/House_Normal_V2.Night.json';
import DAY_ATLAS from '../../../../../../docs/art/house-redraw-2015/accepted/House_Normal_V2.None.json';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getHouse } from '../../../../shared/config/home/house-registry';
import type { SheetEntry } from '../../../../shared/lib/rendering/sheet-manifest';
import { resolveHouseVisual, type ResolvedHouseVisual } from '../../lib/house-visual';
import { lightingAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import {
    home3dHouseArt,
    home3dHouseRegion,
    home3dSheetUv,
    type Home3dHouseArt,
    type Home3dImageArt,
} from './home-3d-art';
import { Home3dHouseFacade } from './home-3d-house';
import { HOME_3D_WORLD_PER_PX } from './home-3d-layout';
import type { Home3dTextureSource } from './home-3d-piece-mesh';

/**
 * The yard's authored house in 3D (`Home3dHouseFacade`), against the
 * committed owner-accepted entries and atlases — never the CDN, whose
 * publication is an operator step.
 */

const HOUSE = getHouse('house')!;
const ENTRIES = ACCEPTANCE.manifestEntries as SheetEntry[];
const lookup = (entries: readonly SheetEntry[]) => (key: string) => entries.find(entry => entry.key === key);
const VISUAL: ResolvedHouseVisual = resolveHouseVisual(HOUSE, lookup(ENTRIES))!;
const DAY_ONLY: ResolvedHouseVisual = { ...VISUAL, night: null };
const ART: Home3dHouseArt = home3dHouseArt(VISUAL, lookup(ENTRIES))!;
const SHEET = { w: 448, h: 336 };
const NOON = 12 * 60, DUSK = 17 * 60 + 30, LATE = 23 * 60;

interface Atlas { frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }> }

/** Where its door stands, and its size, world units. */
const AT = { x: 1.25, z: -0.5, w: HOUSE.art.w * HOME_3D_WORLD_PER_PX, h: HOUSE.art.h * HOME_3D_WORLD_PER_PX };

/** A sheet-sized texture, as `PmdAssetTextures.image` uploads one: flipY on. */
function sheetTexture(w = SHEET.w, h = SHEET.h): THREE.Texture {
    const texture = new THREE.DataTexture(new Uint8Array(w * h * 4).fill(255), w, h);
    texture.flipY = true;
    return texture;
}

/** Every load held until the spec lands or fails it, by image path. */
function deferred(): Home3dTextureSource & {
    loads: Home3dImageArt[];
    resolve(image: string, texture?: THREE.Texture): void;
    reject(image: string): void;
} {
    const loads: Home3dImageArt[] = [];
    const pending = new Map<string, { resolve(t: THREE.Texture): void; reject(e: Error): void }>();
    return {
        loads,
        load: art => {
            loads.push(art);
            return new Promise((resolve, reject) => pending.set(art.image, { resolve, reject }));
        },
        resolve: (image, texture = sheetTexture()) => pending.get(image)!.resolve(texture),
        reject: image => pending.get(image)!.reject(new Error('404')),
    };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function build(source: Home3dTextureSource, art: Home3dHouseArt = ART, alive: () => boolean = () => true): Home3dHouseFacade {
    return new Home3dHouseFacade(AT, art, source, alive);
}

function uniforms(facade: Home3dHouseFacade): Record<string, THREE.IUniform> {
    return facade.mesh.material.uniforms;
}

/** A facade with both sheets in. */
async function lit(source = deferred()): Promise<Home3dHouseFacade> {
    const facade = build(source);
    source.resolve(ART.day.art.image);
    source.resolve(ART.night!.art.image);
    await settle();
    return facade;
}

/** The town's light at a civil minute, as a view hands it on. */
function light(facade: Home3dHouseFacade, minute: number): ReturnType<typeof lightingAtMinute> {
    const frame = lightingAtMinute(minute);
    facade.setLight(frame.tint, frame.duskMix);
    return frame;
}

describe('home3dHouseArt — the accepted sheets, cut by the manifest', () => {
    it('hands over both sheets whole, at the manifest size, and the closed row', () => {
        expect(ART).toMatchObject({
            kind: 'house',
            day: { art: { kind: 'image', image: 'objects/House_Normal_V2.None.png', region: null }, width: 448, height: 336 },
            night: { art: { kind: 'image', image: 'objects/House_Normal_V2.Night.png', region: null }, width: 448, height: 336 },
            row: 0,
        });
        expect(VISUAL.doorRows[ART.row]).toBe('closed');
    });

    it('cuts every cell exactly where the committed atlases put it, day and night alike', () => {
        for (const [key, atlas] of [[VISUAL.day, DAY_ATLAS], [VISUAL.night!, NIGHT_ATLAS]] as const) {
            const frames = (atlas as Atlas).frames;
            expect(Object.keys(frames)).toHaveLength(12);
            for (let row = 0; row < 3; row++) {
                for (let col = 0; col < 4; col++) {
                    const name = `${key}_${String(row).padStart(3, '0')}_${String(col).padStart(3, '0')}.png`;
                    expect(home3dHouseRegion(ART, row, col)).toEqual(frames[name].frame);
                }
            }
        }
        // Off the grid clamps into it, never past the sheet.
        expect(home3dHouseRegion(ART, 9, -2)).toEqual({ x: 0, y: 224, w: 112, h: 112 });
    });

    it('maps a plane onto one cell through flipY, either way the texture was uploaded', () => {
        const region = home3dHouseRegion(ART, 0, 1);
        // Image row 0 is v = 1 under flipY: the top row's cell is the top third.
        const close = (got: readonly number[], want: readonly number[]) => got.forEach((value, i) => expect(value).toBeCloseTo(want[i], 12));
        close(home3dSheetUv(region, 448, 336, true), [0.25, 2 / 3, 0.25, 1 / 3]);
        close(home3dSheetUv(region, 448, 336, false), [0.25, 1 / 3, 0.25, -1 / 3]);
    });

    it('drops a night sheet the manifest no longer describes, and refuses a day one', () => {
        const recut = (key: string, patch: Partial<SheetEntry>) =>
            lookup(ENTRIES.map(entry => (entry.key === key ? { ...entry, ...patch } : entry)));
        expect(home3dHouseArt(VISUAL, recut(VISUAL.night!, { frame_width: 96 }))).toMatchObject({ night: null });
        expect(home3dHouseArt(VISUAL, recut(VISUAL.night!, { width: 512 }))).toMatchObject({ night: null });
        expect(home3dHouseArt(VISUAL, lookup(ENTRIES.filter(entry => entry.key !== VISUAL.night)))).toMatchObject({ night: null });
        expect(home3dHouseArt(DAY_ONLY, lookup(ENTRIES))).toMatchObject({ night: null });
        expect(home3dHouseArt(VISUAL, recut(VISUAL.day, { rows: 1 }))).toBeNull();
        expect(home3dHouseArt(VISUAL, recut(VISUAL.day, { frames_per_row: 1 }))).toBeNull();
        expect(home3dHouseArt(VISUAL, lookup([]))).toBeNull();
    });
});

describe('Home3dHouseFacade — the authored house is one unlit paired facade', () => {
    it('stands with its bottom edge on the door, upright, at its own size', async () => {
        const { mesh } = await lit();
        expect(mesh.position.toArray()).toEqual([AT.x, 0, AT.z]);
        expect(mesh.rotation.x).toBe(0);
        mesh.geometry.computeBoundingBox();
        const box = mesh.geometry.boundingBox!;
        expect(box.min.toArray()).toEqual([-AT.w / 2, 0, 0]);
        expect(box.max.toArray()).toEqual([AT.w / 2, AT.h, 0]);
        // Unlit, opaque and depth-writing: it hides what stands behind it, and is cut on its own alpha.
        const { material } = mesh;
        expect(material).toBeInstanceOf(THREE.ShaderMaterial);
        expect(material.lights).toBe(false);
        expect(material.transparent).toBe(false);
        expect(material.depthWrite).toBe(true);
        expect(material.fragmentShader).toContain('discard');
        expect(material.fragmentShader).toContain('#include <colorspace_fragment>');
    });

    it('shows the closed door at noon by day alone, the town tint on it, and the night sheet whole at 23:00', async () => {
        const facade = await lit();
        const noon = light(facade, NOON);
        expect(noon.duskMix).toBe(0);
        expect(facade.look()).toMatchObject({ row: 0, nightMix: 0, dayTint: noon.tint, night: true });

        const dusk = light(facade, DUSK);
        expect(dusk.duskMix).toBeGreaterThan(0);
        expect(dusk.duskMix).toBeLessThan(1);
        const mid = facade.look();
        expect(mid.nightMix).toBeCloseTo(dusk.duskMix, 12);
        // The day fades out as the night fades in: the 2D crossfade, in one draw.
        const expected = new THREE.Color(dusk.tint).multiplyScalar(1 - dusk.duskMix).getHex();
        expect(mid.dayTint).toBe(expected);

        const late = light(facade, LATE);
        expect(late.duskMix).toBe(1);
        // The baked night palette as authored: no day left, and no tint on the night.
        expect(facade.look()).toMatchObject({ nightMix: 1, dayTint: 0x000000 });
        expect(facade.mesh.material.fragmentShader).toMatch(/night \* uNightMix/);
    });

    it('steps the flicker column on the shared selector, and holds the first phase under reduced motion', async () => {
        const facade = await lit();
        const u = uniforms(facade);
        const period = 1000 / BALANCE.houseVisual.flickerFps;
        const columns: number[] = [];
        const windows: number[] = [];
        for (let i = 0; i < 8; i++) {
            facade.step(i * period + 1, false);
            columns.push(facade.look().column);
            windows.push((u['uDayUv'].value as THREE.Vector4).x);
            expect((u['uNightUv'].value as THREE.Vector4).toArray()).toEqual((u['uDayUv'].value as THREE.Vector4).toArray());
        }
        expect(columns).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
        expect(windows).toEqual([0, 0.25, 0.5, 0.75, 0, 0.25, 0.5, 0.75]);
        expect(facade.look().row).toBe(0);

        for (let i = 0; i < 8; i++) {
            facade.step(i * period + 1, true);
            expect(facade.look()).toMatchObject({ row: 0, column: 0 });
        }
    });

    it('loads exactly the two sheets once, and a flicker tick moves a UV window, never a texture', async () => {
        const source = deferred();
        const facade = await lit(source);
        expect(source.loads).toEqual([ART.day.art, ART.night!.art]);
        const u = uniforms(facade);
        const day = u['uDay'].value as THREE.Texture, night = u['uNight'].value as THREE.Texture;
        const dayUv = u['uDayUv'].value as THREE.Vector4;
        for (let t = 0; t < 10_000; t += 16) {
            facade.step(t, false);
            light(facade, (t / 10) % (24 * 60));
        }
        expect(source.loads).toHaveLength(2);
        expect(u['uDay'].value).toBe(day);
        expect(u['uNight'].value).toBe(night);
        expect(u['uDayUv'].value).toBe(dayUv);
    });

    it('keeps the drawable day house when the night sheet fails, never loads, or is the wrong size', async () => {
        for (const night of ['fail', 'never', 'size'] as const) {
            const source = deferred();
            const facade = build(source);
            source.resolve(ART.day.art.image);
            if (night === 'fail') source.reject(ART.night!.art.image);
            if (night === 'size') source.resolve(ART.night!.art.image, sheetTexture(112, 112));
            await settle();
            const late = light(facade, LATE);
            expect(facade.mesh.visible).toBe(true);
            // Graded by the town's light, like the rest of the yard's unlit pieces.
            expect(facade.look()).toMatchObject({ night: false, nightMix: 0, dayTint: late.tint });
        }
        // A plot that confirmed no night sheet asks for none.
        const source = deferred();
        build(source, home3dHouseArt(DAY_ONLY, lookup(ENTRIES))!);
        expect(source.loads).toEqual([ART.day.art]);
    });

    it('draws nothing when the day sheet fails or is not the manifest size', async () => {
        for (const day of ['fail', 'size'] as const) {
            const source = deferred();
            const facade = build(source);
            if (day === 'fail') source.reject(ART.day.art.image);
            else source.resolve(ART.day.art.image, sheetTexture(112, 112));
            source.resolve(ART.night!.art.image);
            await settle();
            expect(facade.mesh.visible).toBe(false);
        }
    });

    it('a night sheet landing late fades in on the dusk already set', async () => {
        const source = deferred();
        const facade = build(source);
        source.resolve(ART.day.art.image);
        await settle();
        const late = light(facade, LATE);
        expect(facade.look()).toMatchObject({ nightMix: 0, dayTint: late.tint });
        facade.step(1000 / BALANCE.houseVisual.flickerFps + 1, false);
        source.resolve(ART.night!.art.image);
        await settle();
        expect(facade.look()).toMatchObject({ nightMix: 1, dayTint: 0, column: 1 });
        expect((uniforms(facade)['uNightUv'].value as THREE.Vector4).x).toBe(0.25);
    });

    it('drops sheets landing after its view is gone', async () => {
        const source = deferred();
        let alive = true;
        const facade = build(source, ART, () => alive);
        alive = false;
        source.resolve(ART.day.art.image);
        source.resolve(ART.night!.art.image);
        await settle();
        expect(facade.mesh.visible).toBe(false);
        expect(uniforms(facade)['uDay'].value).toBeNull();
        expect(uniforms(facade)['uNight'].value).toBeNull();
    });
});
