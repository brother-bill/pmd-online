import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../../shared/config/balance.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { HOME_3D_STAGE } from '../../config/home-3d-stage.config';
import { graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { isCrispSurface } from '../../../../shared/lib/three/crisp-surface';
import type { RoomLayout } from '../../../../shared/lib/home-layout/placement';
import type { Home3dArt } from './home-3d-art';
import { buildHome3dDiorama, home3dDressingColour, home3dTrimShade } from './home-3d-diorama';
import { home3dPieces, home3dShell } from './home-3d-layout';
import { Home3dRoom, type Home3dTextureSource } from './home-3d-room';
import { Home3dScene } from './home-3d-scene';
import {
    home3dFloorLight,
    home3dCornerShade,
    home3dFloorOcclusion,
    home3dOcclusionAt,
    home3dWallOcclusion,
} from './home-3d-surfaces';

/**
 * The room's floor and walls with depth (home room 3D surfaces): crisp,
 * mipmapped, anisotropic sampling of the style's own pictures; soft corner
 * occlusion where the floor meets a wall; a soft light across the floor; trim
 * along the walls; and the window's light on its frame and the lip.
 */

const ROOM: RoomLayout = { id: 'main', w: 12, h: 8, placed: [] };
const SHELL = home3dShell(ROOM);
const FLOOR: Home3dArt = { kind: 'image', image: 'objects/Floor_Home_House.png', region: { x: 0, y: 0, w: 24, h: 24 } };
const WALL: Home3dArt = { kind: 'image', image: 'objects/Wall_Home_House.png', region: { x: 0, y: 0, w: 24, h: 48 } };
const { surfaces } = HOME_3D;
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** The style's pictures at their real sizes, Nearest as `PmdAssetTextures` hands them out, one per art. */
function textures(): Home3dTextureSource {
    const cache = new Map<Home3dArt, Promise<THREE.Texture>>();
    return {
        load: art => {
            let pending = cache.get(art);
            if (!pending) {
                const { w, h } = art.kind === 'image' && art.region ? art.region : { w: 16, h: 16 };
                const texture = new THREE.DataTexture(new Uint8Array(w * h * 4).fill(200), w, h);
                texture.magFilter = THREE.NearestFilter;
                texture.minFilter = THREE.NearestFilter;
                texture.generateMipmaps = false;
                texture.flipY = true;
                pending = Promise.resolve(texture);
                cache.set(art, pending);
            }
            return pending;
        },
    };
}

function buildRoom(): Home3dRoom {
    return new Home3dRoom(SHELL, home3dPieces(ROOM), {
        floor: { art: FLOOR, repeatY: 1 }, wall: { art: WALL, repeatY: 1 }, trim: 0x6b5a48, furniture: () => null,
    }, textures());
}

/** The floor, the back wall's face and the left wall's face: the three papered surfaces. */
function faces(room: Home3dRoom): { floor: THREE.MeshLambertMaterial; back: THREE.MeshLambertMaterial; left: THREE.MeshLambertMaterial } {
    const mesh = (name: string) => room.group.getObjectByName(name) as THREE.Mesh;
    return {
        floor: mesh('home-3d-floor').material as THREE.MeshLambertMaterial,
        back: (mesh('home-3d-back-wall').material as THREE.MeshLambertMaterial[])[4],
        left: (mesh('home-3d-left-wall').material as THREE.MeshLambertMaterial[])[0],
    };
}

/** Run a patched material's `onBeforeCompile` over three's own Lambert program. */
function compiled(material: THREE.Material): THREE.WebGLProgramParametersWithUniforms {
    const shader = {
        vertexShader: THREE.ShaderLib.lambert.vertexShader,
        fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
        uniforms: {},
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    return shader;
}

describe('home3dCornerShade and the floor\'s occlusion', () => {
    it('is darkest at a wall, eases out over its reach and is clear past it', () => {
        const edge = surfaces.occlusion.standing;
        expect(home3dCornerShade(0, edge)).toBeCloseTo(1 - edge.strength, 12);
        expect(home3dCornerShade(edge.reach / 2, edge)).toBeGreaterThan(1 - edge.strength);
        expect(home3dCornerShade(edge.reach / 2, edge)).toBeLessThan(1);
        expect(home3dCornerShade(edge.reach, edge)).toBe(1);
        expect(home3dCornerShade(-1, edge)).toBeCloseTo(1 - edge.strength, 12);
        // Monotone: never a ring of light inside the shade.
        let last = 0;
        for (let d = 0; d <= edge.reach; d += edge.reach / 32) {
            const shade = home3dCornerShade(d, edge);
            expect(shade).toBeGreaterThanOrEqual(last);
            last = shade;
        }
    });

    it('shades the floor into both standing walls, deepest in their corner, and barely at the low side and the lip', () => {
        const map = home3dFloorOcclusion(SHELL);
        const per = surfaces.occlusion.texelsPerCell;
        expect(map.width).toBe(SHELL.floor.cells.w * per);
        expect(map.height).toBe(SHELL.floor.cells.h * per);
        expect(map.data).toHaveLength(map.width * map.height);
        // v = 1 is the back, u = 0 the left: the plane's own uv, laid flat.
        const corner = home3dOcclusionAt(map, 0, 0.999);
        const back = home3dOcclusionAt(map, 0.5, 0.999);
        const left = home3dOcclusionAt(map, 0, 0.5);
        const right = home3dOcclusionAt(map, 0.999, 0.5);
        const front = home3dOcclusionAt(map, 0.5, 0);
        const middle = home3dOcclusionAt(map, 0.5, 0.5);
        expect(corner).toBeLessThan(back);
        expect(corner).toBeLessThan(left);
        expect(back).toBeLessThan(middle - 0.25);
        expect(left).toBeLessThan(middle - 0.25);
        // The low side wall and the lip shade less than a standing wall does.
        expect(right).toBeGreaterThan(left);
        expect(front).toBeGreaterThan(back);
        expect(right).toBeLessThan(middle);
        expect(front).toBeLessThan(middle);
        // In the open the only change is the floor's soft light.
        expect(middle).toBeGreaterThanOrEqual(1 - surfaces.light.variation - 1 / 255);
    });

    it('varies the light softly across the floor, crossing cell edges and never stepping on them, the same on every build', () => {
        const light = home3dFloorLight(SHELL.floor.cells);
        const again = home3dFloorLight(SHELL.floor.cells);
        const { variation, periodCells } = surfaces.light;
        // The lattice is never the editor's grid.
        expect(Number.isInteger(periodCells)).toBe(false);
        const samples: number[] = [];
        for (let y = 0; y <= SHELL.floor.cells.h; y += 0.25) {
            for (let x = 0; x <= SHELL.floor.cells.w; x += 0.25) {
                const share = light(x, y);
                expect(share).toBe(again(x, y));
                expect(share).toBeGreaterThanOrEqual(1 - variation);
                expect(share).toBeLessThanOrEqual(1);
                samples.push(share);
            }
        }
        // It does vary: over most of its range, not a flat floor.
        expect(Math.max(...samples) - Math.min(...samples)).toBeGreaterThan(variation / 3);
        // Continuous: a hair either side of every cell edge reads the same, so no edge steps.
        const hair = 1e-4;
        for (let edge = 1; edge < SHELL.floor.cells.w; edge++) {
            for (let y = 0.5; y < SHELL.floor.cells.h; y++) {
                expect(Math.abs(light(edge - hair, y) - light(edge + hair, y))).toBeLessThan(1e-3);
            }
        }
        for (let edge = 1; edge < SHELL.floor.cells.h; edge++) {
            for (let x = 0.5; x < SHELL.floor.cells.w; x++) {
                expect(Math.abs(light(x, edge - hair) - light(x, edge + hair))).toBeLessThan(1e-3);
            }
        }

        // In the map: inside one cell of the open floor the light changes, and
        // across a cell edge it changes no more than between two texels in a cell.
        const map = home3dFloorOcclusion(SHELL);
        const per = surfaces.occlusion.texelsPerCell;
        const texel = (i: number, fromBack: number) => map.data[(map.height - 1 - fromBack) * map.width + i];
        const rowInOpen = 3 * per + per / 2;
        let inside = 0;
        let across = 0;
        for (let i = 2 * per; i < 10 * per - 1; i++) {
            const step = Math.abs(texel(i + 1, rowInOpen) - texel(i, rowInOpen));
            if ((i + 1) % per === 0) across = Math.max(across, step);
            else inside = Math.max(inside, step);
        }
        expect(across).toBeLessThanOrEqual(Math.max(1, inside));
        const cell = new Set<number>();
        for (let j = 0; j < per; j++) for (let i = 0; i < per; i++) cell.add(texel(5 * per + i, 3 * per + j));
        expect(cell.size).toBeGreaterThan(1);
    });

    it('shades each standing wall up from the floor, down from the beam and out of their inside corner', () => {
        for (const face of ['back', 'left'] as const) {
            const map = home3dWallOcclusion(SHELL, face);
            expect(map.height).toBe(Math.ceil(SHELL.faceHeight / HOME_3D.cellWorld) * surfaces.occlusion.texelsPerCell);
            // u at the inside corner: the back face's left end, the left face's back end.
            const awayFromCorner = face === 'back' ? 0.6 : 0.3;
            const atCorner = face === 'back' ? 0 : 0.999;
            const middle = home3dOcclusionAt(map, awayFromCorner, 0.5);
            expect(middle).toBe(1);
            expect(home3dOcclusionAt(map, awayFromCorner, 0)).toBeLessThan(middle - 0.3);
            expect(home3dOcclusionAt(map, awayFromCorner, 0.999)).toBeLessThan(middle);
            expect(home3dOcclusionAt(map, atCorner, 0.5)).toBeLessThan(middle - 0.3);
            expect(home3dOcclusionAt(map, atCorner, 0)).toBeLessThan(home3dOcclusionAt(map, awayFromCorner, 0));
        }
    });
});

describe('Home3dRoom — its floor and walls', () => {
    it('shades the floor and both papered faces with their own occlusion map, and draws no painted strip', () => {
        const room = buildRoom();
        try {
            for (const material of Object.values(faces(room))) {
                expect(material).toBeInstanceOf(THREE.MeshLambertMaterial);
                expect(material.aoMap).toBeInstanceOf(THREE.DataTexture);
                expect(material.aoMap!.format).toBe(THREE.RedFormat);
                expect(material.aoMap!.minFilter).toBe(THREE.LinearMipmapLinearFilter);
                expect(material.aoMap!.generateMipmaps).toBe(true);
                expect(material.aoMapIntensity).toBe(1);
                expect(isCrispSurface(material)).toBe(true);
            }
            const { floor, back, left } = faces(room);
            expect(new Set([floor.aoMap, back.aoMap, left.aoMap]).size).toBe(3);
            expect(room.group.getObjectByName('home-3d-shade')).toBeUndefined();
        } finally {
            room.dispose();
        }
    });

    it('samples the pictures mipmapped, linear and anisotropic, keeping the repeat per cell, and re-uploads on a new tier', async () => {
        const room = buildRoom();
        try {
            room.setSurfaceAnisotropy(surfaces.anisotropy.light);
            await settle();
            const { floor, back, left } = faces(room);
            for (const material of [floor, back, left]) {
                const map = material.map!;
                expect(map.magFilter).toBe(THREE.LinearFilter);
                expect(map.minFilter).toBe(THREE.LinearMipmapLinearFilter);
                expect(map.generateMipmaps).toBe(true);
                expect(map.anisotropy).toBe(surfaces.anisotropy.light);
                expect(map.wrapS).toBe(THREE.RepeatWrapping);
            }
            // The editor's grid: one picture a cell across the floor, one a column up the wall.
            expect(floor.map!.repeat.toArray()).toEqual([SHELL.floor.cells.w, SHELL.floor.cells.h]);
            expect(back.map!.repeat.toArray()).toEqual([SHELL.floor.cells.w, 1]);
            expect(room.surfaceSampling()).toEqual({ anisotropy: surfaces.anisotropy.light, surfaces: 3, decals: 0, decalAnisotropy: surfaces.anisotropy.light });

            const version = floor.map!.version;
            room.setSurfaceAnisotropy(surfaces.anisotropy.full);
            expect(floor.map!.anisotropy).toBe(surfaces.anisotropy.full);
            expect(left.map!.anisotropy).toBe(surfaces.anisotropy.full);
            expect(floor.map!.version).toBeGreaterThan(version);
            // The same value again uploads nothing.
            const again = floor.map!.version;
            room.setSurfaceAnisotropy(surfaces.anisotropy.full);
            expect(floor.map!.version).toBe(again);
        } finally {
            room.dispose();
        }
    });

    it('weaves a dungeon swatch onto each face as ONE picture, mapped once with square texels, and falls back to the tile repeated', async () => {
        const base = 'tilesets/TinyWoods/dungeon-atlas';
        const surface = (section: 'floor' | 'wall', repeatY: number) => ({
            art: { kind: 'atlas' as const, base, frame: `tileset_0_${section}_7` },
            repeatY,
            weave: { base, section, variant: '0' },
        });
        const run = async (failWeave: boolean) => {
            const loads: Home3dArt[] = [];
            const source: Home3dTextureSource = {
                load: art => {
                    loads.push(art);
                    if (art.kind === 'weave' && failWeave) return Promise.reject(new Error('no middle'));
                    const [w, h] = art.kind === 'weave' ? [art.cols * 24, art.rows * 24] : [24, 24];
                    const texture = new THREE.DataTexture(new Uint8Array(w * h * 4).fill(200), w, h);
                    texture.flipY = true;
                    return Promise.resolve(texture);
                },
            };
            const room = new Home3dRoom(SHELL, home3dPieces(ROOM), {
                floor: surface('floor', 1), wall: surface('wall', 2), trim: 0x6b5a48, furniture: () => null,
            }, source);
            room.setSurfaceAnisotropy(surfaces.anisotropy.light);
            await settle();
            await settle();
            return { room, loads, ...faces(room) };
        };

        const woven = await run(false);
        try {
            const { cells } = SHELL.floor;
            expect(woven.loads.filter(art => art.kind === 'weave')).toEqual([
                { kind: 'weave', base, section: 'floor', variant: '0', face: 'floor', cols: cells.w, rows: cells.h },
                { kind: 'weave', base, section: 'wall', variant: '0', face: 'back', cols: cells.w, rows: 2 },
                { kind: 'weave', base, section: 'wall', variant: '0', face: 'left', cols: cells.h, rows: 2 },
            ]);
            // Nothing repeated, nothing asked for one tile at a time.
            expect(woven.loads.some(art => art.kind === 'atlas')).toBe(false);
            for (const material of [woven.floor, woven.back, woven.left]) {
                const map = material.map!;
                expect(map.wrapS).toBe(THREE.ClampToEdgeWrapping);
                expect(map.wrapT).toBe(THREE.ClampToEdgeWrapping);
                expect(map.minFilter).toBe(THREE.LinearMipmapLinearFilter);
                expect(map.anisotropy).toBe(surfaces.anisotropy.light);
                expect(isCrispSurface(material)).toBe(true);
            }
            expect(woven.floor.map!.repeat.toArray()).toEqual([1, 1]);
            expect(woven.back.map!.repeat.toArray()).toEqual([1, 1]);
            // The left face runs on inside the back wall: its picture spans the room's depth, a cell a tile.
            const depth = SHELL.floor.d + HOME_3D.wallThickness;
            expect(woven.left.map!.repeat.x).toBeCloseTo(depth / SHELL.floor.d, 12);
            expect(woven.left.map!.repeat.y).toBe(1);
            // Square texels: world per texel the same across and up each face.
            const floorImage = woven.floor.map!.image as { width: number; height: number };
            expect(SHELL.floor.w / floorImage.width).toBeCloseTo(SHELL.floor.d / floorImage.height, 12);
            const backImage = woven.back.map!.image as { width: number; height: number };
            expect(SHELL.floor.w / backImage.width).toBeCloseTo(SHELL.faceHeight / backImage.height, 12);
            const leftImage = woven.left.map!.image as { width: number; height: number };
            expect(SHELL.floor.d / leftImage.width).toBeCloseTo(SHELL.faceHeight / leftImage.height, 12);
            expect(woven.room.surfaceSampling().surfaces).toBe(3);
        } finally {
            woven.room.dispose();
        }

        const fallback = await run(true);
        try {
            expect(fallback.loads.filter(art => art.kind === 'atlas')).toHaveLength(3);
            expect(fallback.floor.map!.wrapS).toBe(THREE.RepeatWrapping);
            expect(fallback.floor.map!.repeat.toArray()).toEqual([SHELL.floor.cells.w, SHELL.floor.cells.h]);
            expect(fallback.back.map!.repeat.toArray()).toEqual([SHELL.floor.cells.w, 2]);
            expect(fallback.left.map!.repeat.toArray()).toEqual([SHELL.floor.cells.h, 2]);
        } finally {
            fallback.room.dispose();
        }
    });

    it('frees its occlusion maps with the room', () => {
        const room = buildRoom();
        const maps = Object.values(faces(room)).map(material => material.aoMap!);
        const disposed = vi.fn();
        for (const map of maps) map.addEventListener('dispose', disposed);
        room.dispose();
        expect(disposed).toHaveBeenCalledTimes(3);
    });

    it('patches the surface program to sample crisp close up and filtered far off, on the true derivatives', () => {
        const room = buildRoom();
        try {
            const { floor } = faces(room);
            const shader = compiled(floor);
            expect(shader.fragmentShader).not.toContain('#include <map_fragment>');
            expect(shader.fragmentShader).toContain('textureGrad(map, surfaceAt / surfaceSize, dFdx(vMapUv), dFdy(vMapUv))');
            expect(shader.fragmentShader).toContain('#include <aomap_fragment>');
            expect(floor.customProgramCacheKey()).toContain('pmd-crisp-surface');
        } finally {
            room.dispose();
        }
    });
});

describe('buildHome3dDiorama — trim and the window\'s light', () => {
    const wallX = SHELL.floor.x - SHELL.floor.w / 2;
    const diorama = () => buildHome3dDiorama(SHELL, wallX, SHELL.faceHeight);
    const wood = (built: ReturnType<typeof diorama>) =>
        built.group.getObjectByName('home-3d-diorama-wood') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;

    it('shades trim as moulded wood: lighter turned up, darker turned down', () => {
        expect(home3dTrimShade(1)).toBe(HOME_3D.diorama.trimShade.top);
        expect(home3dTrimShade(-1)).toBe(HOME_3D.diorama.trimShade.under);
        expect(home3dTrimShade(0)).toBe(1);
        expect(HOME_3D.diorama.trimShade.top).toBeGreaterThan(1);
        expect(HOME_3D.diorama.trimShade.under).toBeLessThan(1);
    });

    it('runs a capped baseboard along the foot of both standing walls and a bead under the beam, in the wood\'s one draw', () => {
        const built = diorama();
        try {
            const geometry = wood(built).geometry;
            const position = geometry.getAttribute('position');
            const { baseboard, bead } = HOME_3D.diorama;
            const back = SHELL.wallZ;
            const at = new THREE.Vector3();
            let backBoard = 0;
            let leftBoard = 0;
            let backBead = 0;
            for (let i = 0; i < position.count; i++) {
                at.fromBufferAttribute(position, i);
                if (Math.abs(at.z - (back + baseboard.depth)) < 1e-6 && at.y <= baseboard.height + 1e-6) backBoard++;
                if (Math.abs(at.x - (wallX + baseboard.depth)) < 1e-6 && at.y <= baseboard.height + 1e-6) leftBoard++;
                if (Math.abs(at.z - (back + bead.depth)) < 1e-6 && at.y >= SHELL.faceHeight - bead.height - 1e-6 && at.y <= SHELL.faceHeight + 1e-6) backBead++;
            }
            expect(backBoard).toBeGreaterThan(0);
            expect(leftBoard).toBeGreaterThan(0);
            expect(backBead).toBeGreaterThan(0);
            // Still one mesh, one material: the wood is one draw.
            expect(Array.isArray(wood(built).material)).toBe(false);
            expect(built.group.getObjectByName('home-3d-shade')).toBeUndefined();
        } finally {
            built.dispose();
        }
    });

    it('lights the window frame\'s reveal and the lip\'s room side by the window, sun by day and moon by night', () => {
        const built = diorama();
        try {
            const mesh = wood(built);
            const share = mesh.geometry.getAttribute('windowLight');
            const position = mesh.geometry.getAttribute('position');
            const normal = mesh.geometry.getAttribute('normal');
            expect(share.count).toBe(position.count);
            const win = HOME_3D.diorama.window;
            const front = SHELL.floor.z + SHELL.floor.d / 2;
            const winZ = SHELL.wallZ + (front - SHELL.wallZ) * win.along;
            const at = new THREE.Vector3();
            let reveal = 0;
            let lip = 0;
            for (let i = 0; i < position.count; i++) {
                const value = share.getX(i);
                if (value === 0) continue;
                at.fromBufferAttribute(position, i);
                if (value === 1) {
                    // Only the frame takes the window's whole light, and only inside its bounds.
                    expect(Math.abs(at.z - winZ)).toBeLessThanOrEqual(win.w / 2 + win.frame * 2 + 1e-6);
                    // …and no further out of the wall than its reveal.
                    expect(at.x).toBeLessThanOrEqual(wallX + win.reveal + 1e-6);
                    reveal++;
                } else if (Math.abs(value - win.frameLight.lip) < 1e-6) {
                    expect(at.y).toBeLessThanOrEqual(HOME_3D.diorama.lipHeight + 1e-6);
                    expect(normal.getZ(i) < -0.5 || normal.getY(i) > 0.5).toBe(true);
                    lip++;
                } else {
                    expect(value).toBeCloseTo(win.frameLight.face, 6);
                }
            }
            expect(reveal).toBeGreaterThan(0);
            expect(lip).toBeGreaterThan(0);

            const uniform = mesh.material.userData['windowLight'] as { value: THREE.Color };
            built.setDaylight(1);
            expect(uniform.value.equals(new THREE.Color(win.shaftColour).multiplyScalar(win.frameLight.strength))).toBe(true);
            built.setDaylight(0);
            expect(uniform.value.equals(new THREE.Color(win.moonColour).multiplyScalar(win.frameLight.moonStrength))).toBe(true);
            expect(uniform.value.b).toBeGreaterThan(uniform.value.r);

            const shader = compiled(mesh.material);
            expect(shader.uniforms['pmdWindowLight']).toBe(uniform);
            expect(shader.vertexShader).toContain('vWindowLight = windowLight;');
            expect(shader.fragmentShader).toContain('totalEmissiveRadiance += pmdWindowLight * vWindowLight;');
            // Still three's Lambert: the room's ambient, key and lamps light it as before.
            expect(shader.fragmentShader).toContain('#include <lights_fragment_begin>');
        } finally {
            built.dispose();
        }
    });
});

describe('the room fidelity pass (#4819): the style\'s own material, the window\'s depth, the surfaces\' albedo', () => {
    const { styles } = BALANCE.homeInterior;
    const hsl = (hex: number) => new THREE.Color(hex).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
    const wallX = SHELL.floor.x - SHELL.floor.w / 2;
    /** Every distinct vertex colour of the dressing's wood, as hex. */
    const woodColours = (trim?: number) => {
        const built = buildHome3dDiorama(SHELL, wallX, SHELL.faceHeight, { x: 4 }, trim);
        try {
            const mesh = built.group.getObjectByName('home-3d-diorama-wood') as THREE.Mesh;
            const colour = mesh.geometry.getAttribute('color');
            const out = new Set<number>();
            const c = new THREE.Color();
            for (let i = 0; i < colour.count; i++) out.add(c.fromBufferAttribute(colour as THREE.BufferAttribute, i).getHex());
            return out;
        } finally {
            built.dispose();
        }
    };

    it('tones the dressing to the style\'s trim: the house\'s wood untouched, the dome\'s gone to stone at the same lightness', () => {
        const beam = HOME_3D.diorama.beamColour;
        expect(home3dDressingColour(beam, styles.house.trim)).toBe(beam);
        const stone = hsl(home3dDressingColour(beam, styles.dome.trim));
        expect(stone.s).toBeLessThan(0.06);
        expect(stone.l).toBeCloseTo(hsl(beam).l, 2);
        // The hut leans to its own bark: still wood, a little less saturated than the house's, as its trim is.
        const bark = hsl(home3dDressingColour(beam, styles.hut.trim));
        expect(bark.s).toBeLessThan(hsl(beam).s);
        expect(bark.s).toBeGreaterThan(0.3);
        expect(bark.l).toBeCloseTo(hsl(beam).l, 2);
    });

    it('builds the house\'s dressing exactly as before, and the dome\'s with no warm wood left but the door, its knob and the mat', () => {
        expect(woodColours()).toEqual(woodColours(styles.house.trim));
        const own = HOME_3D.diorama;
        const keeps = new Set<number>([own.backDoor.leafColour, own.backDoor.panelColour, own.backDoor.knob.colour, own.door.mat.colour, own.door.mat.borderColour]);
        const warm = [...woodColours(styles.dome.trim)].filter(hex => hsl(hex).s > 0.1);
        expect(warm.length).toBeGreaterThan(0);
        expect(warm.every(hex => keeps.has(hex))).toBe(true);
    });

    it('stands the window\'s frame out of the wall by its reveal, inside the wall\'s own thickness, with the cross bars by the glass', () => {
        const win = HOME_3D.diorama.window;
        expect(win.reveal).toBeGreaterThan(win.frame);
        expect(win.reveal).toBeLessThanOrEqual(HOME_3D.wallThickness);
        const built = buildHome3dDiorama(SHELL, wallX, SHELL.faceHeight);
        try {
            const mesh = built.group.getObjectByName('home-3d-diorama-wood') as THREE.Mesh;
            const position = mesh.geometry.getAttribute('position');
            const front = SHELL.floor.z + SHELL.floor.d / 2;
            const winZ = SHELL.wallZ + (front - SHELL.wallZ) * win.along;
            const at = new THREE.Vector3();
            let outmost = -Infinity;
            let crossOut = -Infinity;
            for (let i = 0; i < position.count; i++) {
                at.fromBufferAttribute(position, i);
                if (Math.abs(at.z - winZ) > win.w / 2 + win.frame * 2 || at.y < win.sill - win.frame * 2 || at.y > win.sill + win.h + win.frame) continue;
                outmost = Math.max(outmost, at.x);
                // The upright cross bar: the only corners in the opening's middle.
                if (Math.abs(at.z - winZ) < win.frame * 0.31) crossOut = Math.max(crossOut, at.x);
            }
            expect(outmost).toBeCloseTo(wallX + win.reveal, 6);
            expect(crossOut).toBeCloseTo(wallX + 0.05, 6);
        } finally {
            built.dispose();
        }
    });

    it('draws a surface\'s picture at its albedo, and at 1 when none is given', async () => {
        const plain = buildRoom();
        const toned = new Home3dRoom(SHELL, home3dPieces(ROOM), {
            floor: { art: FLOOR, repeatY: 1, albedo: 0.66 }, wall: { art: WALL, repeatY: 1, albedo: 0.7 }, trim: 0x6b5a48, furniture: () => null,
        }, textures());
        try {
            await settle();
            for (const material of Object.values(faces(plain))) expect(material.color.toArray()).toEqual([1, 1, 1]);
            const { floor, back, left } = faces(toned);
            expect(floor.color.toArray()).toEqual([0.66, 0.66, 0.66]);
            expect(back.color.toArray()).toEqual([0.7, 0.7, 0.7]);
            expect(left.color.toArray()).toEqual([0.7, 0.7, 0.7]);
        } finally {
            plain.dispose();
            toned.dispose();
        }
    });

    it('darkens only a style lighter than the house\'s, never past half, and leaves the house\'s surfaces as they are', () => {
        const { styleAlbedo } = HOME_3D.surfaces;
        expect(styleAlbedo.house).toEqual({ floor: 1, wall: 1 });
        for (const row of Object.values(styleAlbedo)) {
            for (const value of [row.floor, row.wall]) {
                expect(value).toBeGreaterThanOrEqual(0.5);
                expect(value).toBeLessThanOrEqual(1);
            }
        }
    });
});

/** Mip levels down to 1x1 when the texture asks for them. */
const MIP_FILTERS = new Set<number>([THREE.LinearMipmapLinearFilter, THREE.NearestMipmapLinearFilter, THREE.LinearMipmapNearestFilter, THREE.NearestMipmapNearestFilter]);

/** A texture's bytes on the GPU: one a texel for red, four for RGBA, its mip chain included. */
function gpuBytes(texture: THREE.Texture): number {
    const image = texture.image as { width: number; height: number };
    let w = image.width;
    let h = image.height;
    let texels = w * h;
    if (texture.generateMipmaps && MIP_FILTERS.has(texture.minFilter)) {
        while (w > 1 || h > 1) {
            w = Math.max(1, w >> 1);
            h = Math.max(1, h >> 1);
            texels += w * h;
        }
    }
    return texels * (texture.format === THREE.RedFormat ? 1 : 4);
}

describe('Home3dRoom — the shell\'s cost (12x8, the house style\'s 24x24 floor and 24x48 wall)', () => {
    it('draws the shell in 16 calls and holds its textures to 24 KB, the same on both tiers', async () => {
        for (const anisotropy of [surfaces.anisotropy.light, surfaces.anisotropy.full]) {
            const room = buildRoom();
            room.setSurfaceAnisotropy(anisotropy);
            await settle();
            let calls = 0;
            // One GPU texture a source and sampler state, as three's own cache keys them.
            const uploads = new Map<string, number>();
            room.group.traverseVisible(object => {
                if (!(object instanceof THREE.Mesh)) return;
                const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
                calls += Array.isArray(object.material)
                    ? object.geometry.groups.filter((group: { materialIndex?: number }) => materials[group.materialIndex ?? 0].visible).length
                    : Number(object.material.visible);
                for (const material of materials) {
                    for (const slot of ['map', 'aoMap', 'alphaMap'] as const) {
                        const texture = (material as THREE.MeshLambertMaterial)[slot];
                        if (!texture) continue;
                        const key = [texture.source.uuid, texture.minFilter, texture.magFilter, texture.generateMipmaps, texture.anisotropy].join('|');
                        uploads.set(key, gpuBytes(texture));
                    }
                }
            });
            // Before (2026-11-19): 15 calls (the painted shade strip was one) and
            // 11,136 B (Nearest, no mips, and the strip's own alpha ramp).
            // 16 since the doorway (2026-11-20): its lantern's glass and its
            // spill; its wood is the dressing's, its spill the sun patch's map.
            expect(calls).toBe(16);
            const bytes = [...uploads.values()].reduce((sum, next) => sum + next, 0);
            // After: 23,742 B (mipmaps, and the three R8 occlusion maps).
            expect(bytes).toBeLessThanOrEqual(24 * 1024);
            room.dispose();
        }
    });
});

describe('Home3dScene — the surfaces\' anisotropy per tier', () => {
    class AnisotropicScene extends Home3dScene {
        protected override createRenderer(): THREE.WebGLRenderer {
            return {
                render: () => undefined,
                dispose: () => undefined,
                forceContextLoss: () => undefined,
                renderLists: { dispose: () => undefined },
                setPixelRatio: () => undefined,
                setSize: () => undefined,
                getDrawingBufferSize: (target: THREE.Vector2) => target.set(640, 360),
                info: { render: { calls: 0 } },
                capabilities: { getMaxAnisotropy: () => 16 },
            } as unknown as THREE.WebGLRenderer;
        }
    }

    it('samples the floor and walls at the tier\'s anisotropy, capped by the GPU, as the preset moves', () => {
        const scene = new AnisotropicScene(document.createElement('canvas'), ROOM, {
            camera: { step: () => ({ az: 0, polar: HOME_3D_STAGE.pitch, dist: HOME_3D_STAGE.startDistance }) },
            resolveAssetUrl: path => path,
            onContextLost: vi.fn(),
            onFrameError: vi.fn(),
            art: { floor: { art: null, repeatY: 1 }, wall: { art: null, repeatY: 1 }, trim: 0, furniture: () => null },
        });
        const room = () => (scene as unknown as { room: Home3dRoom }).room;
        try {
            expect(room().surfaceSampling().anisotropy).toBe(surfaces.anisotropy.full);
            // Low draws the phone models: the room's Light tier.
            scene.setGraphics(graphicsPreset('low'));
            expect(room().surfaceSampling().anisotropy).toBe(surfaces.anisotropy.light);
            scene.setGraphics(graphicsPreset('high'));
            expect(room().surfaceSampling().anisotropy).toBe(surfaces.anisotropy.full);
        } finally {
            scene.dispose();
        }
    });
});
