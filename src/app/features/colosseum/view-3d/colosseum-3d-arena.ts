import * as THREE from 'three';
import { mulberry32 } from '@singularity/pmd-contracts';

import { COLOSSEUM_3D } from '../config/colosseum-3d.config';
import { paintArena } from '../scenes/colosseum-arena-paint';
import {
    APRON,
    PIT_WALL,
    RIM,
    STAND_FROM,
    TILE,
    inTunnel,
    ringOf,
    type ArenaLayout,
    type PropPlacement,
} from '../scenes/colosseum-layout';

/**
 * The bowl in 3D (prototype), from the SAME layout the 2D arena paints
 * (`colosseum-layout.ts`): ring by ring out from the pit, every tile a
 * column of stone as tall as its ring stands.
 *
 *  - pit and apron: the floor, painted with the 2D arena's own painting
 *    (`paintArena`: the packed earth, its chalk, the paving), so the
 *    markings line up with the 2D view tile for tile;
 *  - the pit wall: a coursed barrier, raised into pillars either side of
 *    each gate with a lintel across the tunnel;
 *  - six tiers of stands, each a step up, their seat tops repainted for 3D
 *    (no painted riser: the riser is real now) in the 2D palette;
 *  - the rim's parapet, and outside it the dark.
 *
 * World units are tiles; x is the 2D x, z the 2D y, y is up.
 */

const H = COLOSSEUM_3D.heights;

/** The 2D palette (`colosseum-arena-paint.ts`), repeated here so the 3D tops match it. */
const PAL = {
    seat: [150, 114, 84],
    seatLip: [190, 152, 112],
    riser: [96, 68, 50],
    stairA: [178, 142, 104],
    stairB: [124, 92, 68],
    wallCap: [128, 96, 72],
    wallLip: [168, 132, 98],
    wallBlock: [104, 76, 58],
    wallJoint: [62, 42, 32],
    cap: [140, 102, 74],
    capLip: [176, 136, 98],
    face: [84, 56, 42],
} as const satisfies Record<string, readonly [number, number, number]>;

/** Top of the stone at tile (tx, ty), tiles; 0 for the floor; -1 outside the bowl. */
export function heightAt(layout: Pick<ArenaLayout, 'pit' | 'gateRows' | 'gridW' | 'gridH'>, tx: number, ty: number): number {
    if (tx < 0 || ty < 0 || tx >= layout.gridW || ty >= layout.gridH) return -1;
    const d = ringOf(layout, tx, ty);
    if (d <= APRON || inTunnel(layout, tx, ty)) return 0;
    if (d === PIT_WALL) return isGatePillar(layout, tx, ty) ? H.lintel : H.pitWallTop;
    if (d < RIM) return tierTop(d - STAND_FROM);
    if (d === RIM) return tierTop(RIM - STAND_FROM - 1) + H.rimRise;
    return -1;
}

export function tierTop(row: number): number {
    return H.tierBase + row * H.tierStep;
}

/** The pit wall's tiles either side of a gate tunnel (the banners hang on them in 2D). */
function isGatePillar(layout: Pick<ArenaLayout, 'pit' | 'gateRows'>, tx: number, ty: number): boolean {
    const { pit, gateRows } = layout;
    const onSide = tx === pit.x - PIT_WALL || tx === pit.x + pit.w - 1 + PIT_WALL;
    return onSide && (ty === gateRows[0]! - 1 || ty === gateRows[gateRows.length - 1]! + 1);
}

/** Which way a ring tile faces the pit. */
function facing(layout: Pick<ArenaLayout, 'pit'>, tx: number, ty: number): 'north' | 'south' | 'west' | 'east' {
    const { pit } = layout;
    const d = ringOf(layout, tx, ty);
    if (ty === pit.y - d) return 'north';
    if (ty === pit.y + pit.h - 1 + d) return 'south';
    return tx < pit.x ? 'west' : 'east';
}

/**
 * The tops' painting: the 2D painting for the floor (pit, apron, tunnels),
 * and for every raised tile a top-only repaint in the same palette, with
 * its lip on the edge over the step down towards the pit.
 */
export function paintTops(layout: ArenaLayout): { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> } {
    const art = paintArena(layout);
    const { width, data } = art;
    const rnd = mulberry32(layout.pit.w * 977 + layout.pit.h * 31 + 7);
    const aisles = new Set(layout.aisles.map(a => `${a.tx},${a.ty}`));
    const put = (px: number, py: number, rgb: readonly number[], k: number) => {
        const i = (py * width + px) * 4;
        const j = (rnd() - 0.5) * 8;
        data[i] = (rgb[0]! + j) * k;
        data[i + 1] = (rgb[1]! + j) * k;
        data[i + 2] = (rgb[2]! + j * 0.8) * k;
        data[i + 3] = 255;
    };
    for (let ty = 0; ty < layout.gridH; ty++) {
        for (let tx = 0; tx < layout.gridW; tx++) {
            const h = heightAt(layout, tx, ty);
            if (h <= 0) continue;
            const d = ringOf(layout, tx, ty);
            const side = facing(layout, tx, ty);
            // How far a pixel is from the tile's front (pit-side) edge.
            const front = (lx: number, ly: number) =>
                side === 'north' ? TILE - 1 - ly : side === 'south' ? ly : side === 'west' ? TILE - 1 - lx : lx;
            const along = (lx: number, ly: number) => (side === 'north' || side === 'south' ? tx * TILE + lx : ty * TILE + ly);
            const shade = d < RIM && d >= STAND_FROM ? 1 - (d - STAND_FROM) * 0.04 : 1;
            for (let ly = 0; ly < TILE; ly++) {
                for (let lx = 0; lx < TILE; lx++) {
                    const px = tx * TILE + lx;
                    const py = ty * TILE + ly;
                    const f = front(lx, ly);
                    const a = along(lx, ly);
                    let rgb: readonly number[];
                    if (d === PIT_WALL) {
                        rgb = f === 0 || f === TILE - 1 ? PAL.wallLip : a % 16 === 0 ? PAL.wallJoint : PAL.wallCap;
                    } else if (d === RIM) {
                        rgb = f === 0 ? PAL.capLip : a % 12 === 0 ? PAL.face : PAL.cap;
                    } else if (aisles.has(`${tx},${ty}`)) {
                        const lxa = side === 'north' || side === 'south' ? lx : ly;
                        rgb = lxa < 2 || lxa > TILE - 3 ? PAL.riser : f < 2 ? PAL.seatLip : Math.floor(f / 6) % 2 === 0 ? PAL.stairA : PAL.stairB;
                    } else {
                        rgb = f === 0 ? PAL.seatLip : a % TILE === 0 ? [PAL.seat[0] - 18, PAL.seat[1] - 16, PAL.seat[2] - 12] : PAL.seat;
                    }
                    put(px, py, rgb, shade);
                }
            }
        }
    }
    return art;
}

/** The side faces' stone: blocks in courses, light enough to take a colour per ring. */
function courseTexture(): THREE.Texture {
    const w = 48;
    const h = 24;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
        const rnd = mulberry32(4242);
        const image = ctx.createImageData(w, h);
        for (let y = 0; y < h; y++) {
            const course = Math.floor(y / 6);
            for (let x = 0; x < w; x++) {
                const joint = y % 6 === 5 || (x + course * 6) % 12 === 0;
                const top = y % 6 === 0;
                const v = joint ? 120 : top ? 238 : 214 + (rnd() - 0.5) * 18;
                const i = (y * w + x) * 4;
                image.data[i] = v;
                image.data[i + 1] = v;
                image.data[i + 2] = v;
                image.data[i + 3] = 255;
            }
        }
        ctx.putImageData(image, 0, 0);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.NearestFilter;
    texture.colorSpace = THREE.SRGBColorSpace;
    // A course texture is 2 tiles wide and one tall.
    texture.repeat.set(0.5, 1);
    return texture;
}

function ringFaceColour(d: number): readonly [number, number, number] {
    if (d === PIT_WALL) return PAL.wallBlock;
    if (d === RIM) return PAL.face;
    return PAL.riser;
}

export interface ArenaMesh {
    readonly group: THREE.Group;
    /** Counts, for the specs and the probe. */
    readonly counts: { tops: number; sides: number };
    dispose(): void;
}

/**
 * Build the bowl's geometry: one mesh for every top (and the floor), one for
 * every side face, plus the gate lintels. Two textures, three draws.
 */
export function buildArena(layout: ArenaLayout): ArenaMesh {
    const group = new THREE.Group();
    group.name = 'colosseum-3d-arena';
    const W = layout.gridW;
    const D = layout.gridH;

    // ── tops ──
    const topPos: number[] = [];
    const topUv: number[] = [];
    const topIdx: number[] = [];
    let tops = 0;
    const quadTop = (x0: number, z0: number, x1: number, z1: number, y: number) => {
        const base = topPos.length / 3;
        topPos.push(x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1);
        for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] as const) topUv.push(x / W, 1 - z / D);
        topIdx.push(base, base + 3, base + 2, base, base + 2, base + 1);
        tops++;
    };
    // The floor: one quad per row run of floor tiles inside the bowl.
    for (let ty = 0; ty < D; ty++) {
        let run = -1;
        for (let tx = 0; tx <= W; tx++) {
            const floor = tx < W && heightAt(layout, tx, ty) === 0;
            if (floor && run < 0) run = tx;
            if (!floor && run >= 0) {
                quadTop(run, ty, tx, ty + 1, 0);
                run = -1;
            }
        }
    }
    for (let ty = 0; ty < D; ty++) {
        for (let tx = 0; tx < W; tx++) {
            const h = heightAt(layout, tx, ty);
            if (h > 0) quadTop(tx, ty, tx + 1, ty + 1, h);
        }
    }
    const topGeo = new THREE.BufferGeometry();
    topGeo.setAttribute('position', new THREE.Float32BufferAttribute(topPos, 3));
    topGeo.setAttribute('uv', new THREE.Float32BufferAttribute(topUv, 2));
    topGeo.setIndex(topIdx);
    topGeo.computeVertexNormals();
    const art = paintTops(layout);
    const canvas = document.createElement('canvas');
    canvas.width = art.width;
    canvas.height = art.height;
    canvas.getContext('2d')?.putImageData(new ImageData(art.data, art.width, art.height), 0, 0);
    const topTex = new THREE.CanvasTexture(canvas);
    topTex.colorSpace = THREE.SRGBColorSpace;
    topTex.magFilter = THREE.NearestFilter;
    topTex.minFilter = THREE.LinearMipmapLinearFilter;
    topTex.anisotropy = 4;
    const topMesh = new THREE.Mesh(topGeo, new THREE.MeshLambertMaterial({ map: topTex }));
    topMesh.name = 'arena-tops';
    group.add(topMesh);

    // ── sides ──
    const sidePos: number[] = [];
    const sideUv: number[] = [];
    const sideCol: number[] = [];
    const sideIdx: number[] = [];
    let sides = 0;
    const colour = new THREE.Color();
    const side = (ax: number, az: number, bx: number, bz: number, y0: number, y1: number, rgb: readonly number[], k: number) => {
        // a → b runs with the outward normal on the right-hand side looking down.
        const base = sidePos.length / 3;
        sidePos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
        const along0 = ax + az;
        const along1 = bx + bz;
        sideUv.push(along0, y0, along1, y0, along1, y1, along0, y1);
        colour.setRGB((rgb[0]! / 255) * k, (rgb[1]! / 255) * k, (rgb[2]! / 255) * k, THREE.SRGBColorSpace);
        for (let i = 0; i < 4; i++) {
            // A touch of ground darkness at the foot of every face.
            const foot = i < 2 && y0 <= 0.001 ? 0.72 : 1;
            sideCol.push(colour.r * foot, colour.g * foot, colour.b * foot);
        }
        sideIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        sides++;
    };
    for (let ty = 0; ty < D; ty++) {
        for (let tx = 0; tx < W; tx++) {
            const h = heightAt(layout, tx, ty);
            if (h <= 0) continue;
            const d = ringOf(layout, tx, ty);
            const rgb = ringFaceColour(d);
            const k = 1.25;
            const low = (nx: number, ny: number) => Math.max(0, heightAt(layout, nx, ny));
            // south face (+z), north face (-z), west (-x), east (+x)
            const s = low(tx, ty + 1);
            if (s < h) side(tx, ty + 1, tx + 1, ty + 1, s, h, rgb, k);
            const n = low(tx, ty - 1);
            if (n < h) side(tx + 1, ty, tx, ty, n, h, rgb, k * 0.9);
            const w = low(tx - 1, ty);
            if (w < h) side(tx, ty, tx, ty + 1, w, h, rgb, k * 0.95);
            const e = low(tx + 1, ty);
            if (e < h) side(tx + 1, ty + 1, tx + 1, ty, e, h, rgb, k * 0.95);
        }
    }
    const sideGeo = new THREE.BufferGeometry();
    sideGeo.setAttribute('position', new THREE.Float32BufferAttribute(sidePos, 3));
    sideGeo.setAttribute('uv', new THREE.Float32BufferAttribute(sideUv, 2));
    sideGeo.setAttribute('color', new THREE.Float32BufferAttribute(sideCol, 3));
    sideGeo.setIndex(sideIdx);
    sideGeo.computeVertexNormals();
    const sideTex = courseTexture();
    const sideMesh = new THREE.Mesh(sideGeo, new THREE.MeshLambertMaterial({ map: sideTex, vertexColors: true }));
    sideMesh.name = 'arena-sides';
    group.add(sideMesh);

    // ── the gate lintels: a beam across each tunnel mouth, pillar to pillar ──
    const { pit, gateRows } = layout;
    const lintelDepth = gateRows.length + 2;
    const lintelGeo = new THREE.BoxGeometry(1, 0.42, lintelDepth);
    const lintelColour = new THREE.Color().setRGB((PAL.wallCap[0] / 255) * 1.2, (PAL.wallCap[1] / 255) * 1.2, (PAL.wallCap[2] / 255) * 1.2, THREE.SRGBColorSpace);
    const lintelMat = new THREE.MeshLambertMaterial({ color: lintelColour });
    for (const tx of [pit.x - PIT_WALL, pit.x + pit.w - 1 + PIT_WALL]) {
        const beam = new THREE.Mesh(lintelGeo, lintelMat);
        beam.position.set(tx + 0.5, H.lintel - 0.21, gateRows[0]! - 1 + lintelDepth / 2);
        group.add(beam);
    }

    return {
        group,
        counts: { tops, sides },
        dispose: () => {
            group.removeFromParent();
            topGeo.dispose();
            sideGeo.dispose();
            lintelGeo.dispose();
            (topMesh.material as THREE.Material).dispose();
            (sideMesh.material as THREE.Material).dispose();
            lintelMat.dispose();
            topTex.dispose();
            sideTex.dispose();
        },
    };
}

/**
 * Where a 2D world point stands in 3D: x and z from the point, y the top of
 * the stone under it. A prop's feet on a raised ring (the koi flags on the
 * rim) stand on that ring.
 */
export function groundPoint(layout: ArenaLayout, wx: number, wy: number, out: THREE.Vector3): THREE.Vector3 {
    const tx = Math.floor(wx / TILE);
    const ty = Math.floor(wy / TILE);
    const h = Math.max(0, heightAt(layout, tx, ty));
    return out.set(wx / TILE, h, wy / TILE);
}

/**
 * Where a prop stands in 3D: on the stone under its feet. A gate banner's
 * feet are on the pit wall's gate pillar, so it flies from the pillar's top,
 * a tile clear of the statue on the apron beside it (as in 2D, where they
 * stand side by side; hung on the pillar's face, the statue hid it).
 */
export function propPoint(layout: ArenaLayout, prop: Pick<PropPlacement, 'role' | 'x' | 'y'>, out: THREE.Vector3): THREE.Vector3 {
    return groundPoint(layout, prop.x, prop.y, out);
}

/** The flames: where a light and its glow go, per lit prop (world, tiles). */
export function flamePoints(layout: ArenaLayout): { at: THREE.Vector3; role: PropPlacement['role'] }[] {
    const lift: Partial<Record<PropPlacement['role'], number>> = { torch: 1.45, brazier: 0.62, lantern: 0.85 };
    return layout.props
        .filter(p => lift[p.role] !== undefined)
        .map(p => {
            const at = propPoint(layout, p, new THREE.Vector3());
            at.y += lift[p.role]!;
            return { at, role: p.role };
        });
}

/** The bowl's stone heights, one a tile (`heightAt`), for the sun test's march. */
export interface HeightGrid {
    readonly w: number;
    readonly h: number;
    readonly data: Float32Array;
    /** The highest stone, tiles: above it nothing shades. */
    readonly top: number;
}

export function heightGrid(layout: Pick<ArenaLayout, 'pit' | 'gateRows' | 'gridW' | 'gridH'>): HeightGrid {
    const data = new Float32Array(layout.gridW * layout.gridH);
    let top = 0;
    for (let ty = 0; ty < layout.gridH; ty++) {
        for (let tx = 0; tx < layout.gridW; tx++) {
            const h = heightAt(layout, tx, ty);
            data[ty * layout.gridW + tx] = h;
            top = Math.max(top, h);
        }
    }
    return { w: layout.gridW, h: layout.gridH, data, top };
}

/**
 * Does the sun reach (x, y, z)? A march towards it (`toSun`, unit) over the
 * bowl's stone in quarter-tile steps: the same columns the shadow map draws
 * the bowl from, so a card and the stone under it agree on the shade.
 */
export function sunReaches(grid: HeightGrid, x: number, y: number, z: number, toSun: THREE.Vector3): boolean {
    const across = Math.hypot(toSun.x, toSun.z);
    if (across < 1e-6) return true;
    const k = 0.25 / across;
    let px = x;
    let py = y + 0.02;
    let pz = z;
    for (let i = 0; i < 400; i++) {
        px += toSun.x * k;
        py += toSun.y * k;
        pz += toSun.z * k;
        if (py > grid.top) return true;
        const tx = Math.floor(px);
        const tz = Math.floor(pz);
        if (tx < 0 || tz < 0 || tx >= grid.w || tz >= grid.h) return true;
        if (grid.data[tz * grid.w + tx]! > py) return false;
    }
    return true;
}

/** Heights (tiles) up a standing card the sun test is taken at: its feet, its middle, its head. */
const CARD_SAMPLES = [0.05, 0.5, 1];

/** The share of a standing card at `at` the sun reaches (0..1), its feet, middle and head alike: a card crossing a shadow's edge shades by degrees. */
export function sunVisibility(grid: HeightGrid, at: THREE.Vector3, toSun: THREE.Vector3, height = 1): number {
    let lit = 0;
    for (const rise of CARD_SAMPLES) if (sunReaches(grid, at.x, at.y + rise * height, at.z, toSun)) lit++;
    return lit / CARD_SAMPLES.length;
}
