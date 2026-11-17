import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import ACCEPTANCE from '../../../../../../docs/art/house-redraw-2015/accepted/acceptance.json';
import NIGHT_ATLAS from '../../../../../../docs/art/house-redraw-2015/accepted/House_Normal_V2.Night.json';
import DAY_ATLAS from '../../../../../../docs/art/house-redraw-2015/accepted/House_Normal_V2.None.json';
import { BALANCE } from '../../../../shared/config/balance.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { getHouse } from '../../../../shared/config/home/house-registry';
import type { SheetEntry } from '../../../../shared/lib/rendering/sheet-manifest';
import { resolveHouseVisual, type ResolvedHouseVisual } from '../../lib/house-visual';
import { EXTERIOR_ID, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { lightingAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import { PmdAssetTextures } from '../../../../shared/lib/three/pmd-asset-textures';
import {
    home3dFurnitureArt,
    home3dHouseArt,
    home3dHouseRegion,
    home3dSheetUv,
    type Home3dArt,
    type Home3dHouseArt,
    type Home3dImageArt,
} from './home-3d-art';
import { home3dPieces, home3dShell, home3dYardShell } from './home-3d-layout';
import { Home3dRoom, type Home3dTextureSource, type Home3dYardArt } from './home-3d-room';
import { Home3dScene } from './home-3d-scene';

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

const YARD: RoomLayout = { id: EXTERIOR_ID, w: 5, h: 5, placed: [] };
const AT = { w: HOUSE.art.w, h: HOUSE.art.h, door: { x: 40, y: 40 } };

/** A sheet-sized texture, as `PmdAssetTextures.image` uploads one: flipY on. */
function sheetTexture(w = SHEET.w, h = SHEET.h): THREE.Texture {
    const texture = new THREE.DataTexture(new Uint8Array(w * h * 4).fill(255), w, h);
    texture.flipY = true;
    return texture;
}

/** Every load held until the spec lands or fails it, by image path. */
function deferred(): Home3dTextureSource & {
    loads: Home3dArt[];
    resolve(image: string, texture?: THREE.Texture): void;
    reject(image: string): void;
} {
    const loads: Home3dArt[] = [];
    const pending = new Map<string, { resolve(t: THREE.Texture): void; reject(e: Error): void }>();
    return {
        loads,
        load: art => {
            loads.push(art);
            return new Promise((resolve, reject) => pending.set(art.kind === 'image' ? art.image : art.base, { resolve, reject }));
        },
        resolve: (image, texture = sheetTexture()) => pending.get(image)!.resolve(texture),
        reject: image => pending.get(image)!.reject(new Error('404')),
    };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function yard(house: Home3dYardArt['house'] = ART): Home3dYardArt {
    return { shell: home3dYardShell(YARD, null, house ? AT : null), ground: null, house };
}

function buildYard(source: Home3dTextureSource, house: Home3dYardArt['house'] = ART): Home3dRoom {
    return new Home3dRoom(home3dShell(YARD), home3dPieces(YARD), {
        floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null, yard: yard(house),
    }, source);
}

function facades(room: Home3dRoom): THREE.Mesh[] {
    return room.group.children.filter(child => child.name === 'home-3d-yard-house') as THREE.Mesh[];
}

function uniforms(room: Home3dRoom): Record<string, THREE.IUniform> {
    return (facades(room)[0].material as THREE.ShaderMaterial).uniforms;
}

/** A room with both sheets in. */
async function lit(source = deferred()): Promise<Home3dRoom> {
    const room = buildYard(source);
    source.resolve(ART.day.art.image);
    source.resolve(ART.night!.art.image);
    await settle();
    return room;
}

/** The town's light at a civil minute, as the scene hands it on. */
function light(room: Home3dRoom, minute: number): ReturnType<typeof lightingAtMinute> {
    const frame = lightingAtMinute(minute);
    room.setLightTint(frame.tint);
    room.setDuskMix(frame.duskMix);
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

describe('Home3dRoom — the authored house is one unlit paired facade', () => {
    it('stands where the first-frame facade stood: same door, same size, bottom edge down, upright', async () => {
        const first = home3dFurnitureArt(HOUSE.sheet, true, lookup(ENTRIES))!;
        const plain = new Home3dRoom(home3dShell(YARD), [], {
            floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null,
            yard: yard(first as Home3dImageArt),
        }, { load: async () => sheetTexture(112, 112) });
        const room = await lit();
        const [before] = facades(plain);
        const [after] = facades(room);
        expect(facades(room)).toHaveLength(1);
        expect(after.position.toArray()).toEqual(before.position.toArray());
        expect(after.rotation.toArray()).toEqual(before.rotation.toArray());
        for (const mesh of [before, after]) mesh.geometry.computeBoundingBox();
        expect(after.geometry.boundingBox!.min.toArray()).toEqual(before.geometry.boundingBox!.min.toArray());
        expect(after.geometry.boundingBox!.max.toArray()).toEqual(before.geometry.boundingBox!.max.toArray());
        expect(after.geometry.boundingBox!.min.y).toBeCloseTo(0, 12);
        // Unlit, opaque and depth-writing: it hides what stands behind it, and is cut on its own alpha.
        const material = after.material as THREE.ShaderMaterial;
        expect(material).toBeInstanceOf(THREE.ShaderMaterial);
        expect(material.lights).toBe(false);
        expect(material.transparent).toBe(false);
        expect(material.depthWrite).toBe(true);
        expect(material.fragmentShader).toContain('discard');
        expect(material.fragmentShader).toContain('#include <colorspace_fragment>');
        plain.dispose();
        room.dispose();
    });

    it('shows the closed door at noon by day alone, the town tint on it, and the night sheet whole at 23:00', async () => {
        const room = await lit();
        const noon = light(room, NOON);
        expect(noon.duskMix).toBe(0);
        expect(room.houseLook()).toMatchObject({ row: 0, nightMix: 0, dayTint: noon.tint, night: true });

        const dusk = light(room, DUSK);
        expect(dusk.duskMix).toBeGreaterThan(0);
        expect(dusk.duskMix).toBeLessThan(1);
        const mid = room.houseLook()!;
        expect(mid.nightMix).toBeCloseTo(dusk.duskMix, 12);
        // The day fades out as the night fades in: the 2D crossfade, in one draw.
        const expected = new THREE.Color(dusk.tint).multiplyScalar(1 - dusk.duskMix).getHex();
        expect(mid.dayTint).toBe(expected);

        const late = light(room, LATE);
        expect(late.duskMix).toBe(1);
        // The baked night palette as authored: no day left, and no tint on the night.
        expect(room.houseLook()).toMatchObject({ nightMix: 1, dayTint: 0x000000 });
        expect((facades(room)[0].material as THREE.ShaderMaterial).fragmentShader).toMatch(/night \* uNightMix/);
        room.dispose();
    });

    it('steps the flicker column on the shared selector, and holds the first phase under reduced motion', async () => {
        const room = await lit();
        const u = uniforms(room);
        const period = 1000 / BALANCE.houseVisual.flickerFps;
        const columns: number[] = [];
        const windows: number[] = [];
        for (let i = 0; i < 8; i++) {
            room.stepHouse(i * period + 1, false);
            columns.push(room.houseLook()!.column);
            windows.push((u['uDayUv'].value as THREE.Vector4).x);
            expect((u['uNightUv'].value as THREE.Vector4).toArray()).toEqual((u['uDayUv'].value as THREE.Vector4).toArray());
        }
        expect(columns).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
        expect(windows).toEqual([0, 0.25, 0.5, 0.75, 0, 0.25, 0.5, 0.75]);
        expect(room.houseLook()!.row).toBe(0);

        for (let i = 0; i < 8; i++) {
            room.stepHouse(i * period + 1, true);
            expect(room.houseLook()).toMatchObject({ row: 0, column: 0 });
        }
        room.dispose();
    });

    it('loads exactly the two sheets once, and a flicker tick moves a UV window, never a texture', async () => {
        const source = deferred();
        const room = await lit(source);
        expect(source.loads).toEqual([ART.day.art, ART.night!.art]);
        const u = uniforms(room);
        const day = u['uDay'].value as THREE.Texture, night = u['uNight'].value as THREE.Texture;
        const dayUv = u['uDayUv'].value as THREE.Vector4;
        for (let t = 0; t < 10_000; t += 16) {
            room.stepHouse(t, false);
            light(room, (t / 10) % (24 * 60));
        }
        expect(source.loads).toHaveLength(2);
        expect(u['uDay'].value).toBe(day);
        expect(u['uNight'].value).toBe(night);
        expect(u['uDayUv'].value).toBe(dayUv);
        room.dispose();
    });

    it('keeps the drawable day house when the night sheet fails, never loads, or is the wrong size', async () => {
        for (const night of ['fail', 'never', 'size'] as const) {
            const source = deferred();
            const room = buildYard(source);
            source.resolve(ART.day.art.image);
            if (night === 'fail') source.reject(ART.night!.art.image);
            if (night === 'size') source.resolve(ART.night!.art.image, sheetTexture(112, 112));
            await settle();
            const late = light(room, LATE);
            expect(facades(room)[0].visible).toBe(true);
            // Graded by the town's light, like the rest of the yard's unlit pieces.
            expect(room.houseLook()).toMatchObject({ night: false, nightMix: 0, dayTint: late.tint });
            room.dispose();
        }
        // A plot that confirmed no night sheet asks for none.
        const source = deferred();
        const room = buildYard(source, home3dHouseArt(DAY_ONLY, lookup(ENTRIES)));
        expect(source.loads).toEqual([ART.day.art]);
        room.dispose();
    });

    it('draws nothing when the day sheet fails or is not the manifest size, as the first-frame facade did', async () => {
        for (const day of ['fail', 'size'] as const) {
            const source = deferred();
            const room = buildYard(source);
            if (day === 'fail') source.reject(ART.day.art.image);
            else source.resolve(ART.day.art.image, sheetTexture(112, 112));
            source.resolve(ART.night!.art.image);
            await settle();
            expect(facades(room)[0].visible).toBe(false);
            room.dispose();
        }
    });

    it('a night sheet landing late fades in on the dusk already set', async () => {
        const source = deferred();
        const room = buildYard(source);
        source.resolve(ART.day.art.image);
        await settle();
        const late = light(room, LATE);
        expect(room.houseLook()).toMatchObject({ nightMix: 0, dayTint: late.tint });
        room.stepHouse(1000 / BALANCE.houseVisual.flickerFps + 1, false);
        source.resolve(ART.night!.art.image);
        await settle();
        expect(room.houseLook()).toMatchObject({ nightMix: 1, dayTint: 0, column: 1 });
        expect((uniforms(room)['uNightUv'].value as THREE.Vector4).x).toBe(0.25);
        room.dispose();
    });

    it('drops sheets landing after the room is disposed, and frees its own geometry and material only', async () => {
        const source = deferred();
        const room = buildYard(source);
        const [facade] = facades(room);
        const u = uniforms(room);
        const geometry = vi.spyOn(facade.geometry, 'dispose');
        const material = vi.spyOn(facade.material as THREE.Material, 'dispose');
        room.dispose();
        expect(geometry).toHaveBeenCalledOnce();
        expect(material).toHaveBeenCalledOnce();
        const day = sheetTexture(), night = sheetTexture();
        const freed = [vi.spyOn(day, 'dispose'), vi.spyOn(night, 'dispose')];
        source.resolve(ART.day.art.image, day);
        source.resolve(ART.night!.art.image, night);
        await settle();
        expect(facade.visible).toBe(false);
        expect(u['uDay'].value).toBeNull();
        expect(u['uNight'].value).toBeNull();
        // The sheets are the texture source's to free, not the room's.
        for (const spy of freed) expect(spy).not.toHaveBeenCalled();
        expect(room.houseLook()).toBeNull();
        expect(() => room.stepHouse(500, false)).not.toThrow();
        expect(() => light(room, LATE)).not.toThrow();
    });
});

describe('Home3dScene — the yard facade on the lighting clock', () => {
    class HeadlessScene extends Home3dScene {
        protected override createRenderer(): THREE.WebGLRenderer {
            return {
                render: () => undefined,
                dispose: () => undefined,
                forceContextLoss: () => undefined,
                renderLists: { dispose: () => undefined },
                setPixelRatio: () => undefined,
                setSize: () => undefined,
                getDrawingBufferSize: (target: THREE.Vector2) => target.set(640, 360),
                info: { render: { calls: 1 } },
            } as unknown as THREE.WebGLRenderer;
        }
    }

    const plain = { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null };

    async function run(minute: () => number, reducedMotion: boolean, check: (scene: HeadlessScene, tick: (ms: number) => void, images: () => string[]) => Promise<void>) {
        let callback: FrameRequestCallback | undefined;
        const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(next => { callback = next; return 1; });
        const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
        const image = vi.spyOn(PmdAssetTextures.prototype, 'image').mockImplementation(async () => sheetTexture());
        const scene = new HeadlessScene(document.createElement('canvas'), YARD, {
            camera: { step: () => ({ az: 0, polar: 1, dist: 6 }) },
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            reducedMotion,
            art: { ...plain, yard: yard() },
            outdoorLight: () => lightingAtMinute(minute()),
        });
        try {
            await settle();
            scene.start();
            await check(scene, ms => callback!(ms), () => image.mock.calls.map(call => call[0]));
        } finally {
            scene.dispose();
            raf.mockRestore();
            cancel.mockRestore();
            image.mockRestore();
        }
    }

    it('feeds duskMix from the outdoor light into the facade: noon, dusk, then 23:00', async () => {
        let minute = NOON;
        await run(() => minute, false, async (scene, tick, images) => {
            tick(16);
            expect(scene.houseLook()).toMatchObject({ nightMix: 0 });
            minute = DUSK;
            tick(16 + HOME_3D.lighting.outdoorSampleMs);
            const dusk = lightingAtMinute(DUSK).duskMix;
            expect(scene.houseLook()!.nightMix).toBeCloseTo(dusk, 12);
            minute = LATE;
            tick(16 + 2 * HOME_3D.lighting.outdoorSampleMs);
            expect(scene.houseLook()).toMatchObject({ nightMix: 1, dayTint: 0 });
            // The rest of the yard keeps its lights, and the facade loaded its two sheets once.
            expect(scene.lighting().outdoors).toBe(true);
            expect(images()).toEqual([ART.day.art.image, ART.night!.art.image]);
        });
    });

    it('flickers by draw, and holds the first phase under reduced motion, toggled live', async () => {
        const period = 1000 / BALANCE.houseVisual.flickerFps;
        await run(() => LATE, false, async (scene, tick) => {
            const seen = new Set<number>();
            for (let i = 0; i < 4; i++) {
                tick(i * period + 1);
                seen.add(scene.houseLook()!.column);
            }
            expect([...seen].sort()).toEqual([0, 1, 2, 3]);
            scene.setReducedMotion(true);
            for (let i = 0; i < 4; i++) {
                tick((4 + i) * period + 1);
                expect(scene.houseLook()).toMatchObject({ column: 0, row: 0, nightMix: 1 });
            }
        });
    });
});
