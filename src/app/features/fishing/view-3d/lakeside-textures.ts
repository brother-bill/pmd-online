import * as THREE from 'three';
import type { CampSeason } from '../../../shared/config/pack-seasons.config';
import { FISHING_3D as F } from '../config/fishing-3d.config';
import { mulberry32 } from '@singularity/pmd-contracts';

/**
 * The lake's pixel art (F3D-6, doc 44 D2): the near objects' textures —
 * jetty planks and posts, beach sand, grass, rocks, reeds, leaves — painted
 * texel by texel from PMD's Tiny Woods ramps, so the lake reads as the same
 * game as the dungeon floors it sits beside.
 *
 * Painted at load from a fixed seed rather than shipped as PNGs: no request,
 * no CDN staging, the same pixels on every screenshot, and a few hundred
 * bytes of code in the lazy chunk instead of a few KB of images. An authored
 * sheet from the pixel-art pipeline can replace any one of them by handing
 * back the same `PixelTexture` from a loaded image — the scene never cares
 * where the texels came from.
 *
 * Every texture follows doc 44 §5.3's sprite rules too: `NearestFilter` both
 * ways, no mipmaps, `NoColorSpace` (the values ARE display values, and the
 * scene has colour management off), and `texelsPerUnit` texels to one world
 * unit — `worldBoxUv` lays the UVs out to that density.
 */

/** A 0xRRGGBB ramp, darkest first. */
type Ramp = readonly number[];

/** Tiny Woods-style ramps: four steps each, darkest first. */
export const LAKE_RAMPS = {
    grass: [0x2e5a1c, 0x3f7a24, 0x58a032, 0x7cc048],
    sand: [0x9a7446, 0xb8905a, 0xd2ae72, 0xe6cc92],
    wood: [0x4a2c14, 0x6c4220, 0x8c5a2e, 0xac7640],
    rock: [0x4a4c48, 0x6a6c64, 0x8a8a80, 0xaeac9e],
    reed: [0x2e4a18, 0x4a6e22, 0x6e9230, 0x9cb848],
    cattail: [0x3a2412, 0x5c3a1c],
    leaf: [0x1c3e1a, 0x28562a, 0x3a7234, 0x55924a],
} as const satisfies Record<string, Ramp>;

/** The bank's grass in the season the pond wears (`pack-seasons.config.ts`), darkest first; winter's lies under snow. */
export const LAKE_SEASON_GRASS: Readonly<Record<CampSeason, Ramp>> = {
    spring: [0x3d6a22, 0x55902e, 0x74b53e, 0xa4d85e],
    summer: LAKE_RAMPS.grass,
    autumn: [0x8a6a26, 0xb08c36, 0xd0aa4a, 0xe8c86a],
    winter: [0x9fb2c4, 0xc3d2de, 0xdfe9f0, 0xf6fafc],
};

/** A painted texture and what it averages to (the far-distance stand-in). */
export interface PixelTexture {
    readonly texture: THREE.DataTexture;
    /** Mean colour of the opaque texels, display space. */
    readonly mean: THREE.Color;
    readonly width: number;
    readonly height: number;
}

/** A texel canvas that wraps at its edges, so every texture tiles. */
class Canvas {
    readonly data: Uint8Array;
    constructor(
        readonly w: number,
        readonly h: number,
    ) {
        this.data = new Uint8Array(w * h * 4);
    }

    /** `y` counts UP from the bottom row, as the UVs do. */
    set(x: number, y: number, rgb: number, a = 255): void {
        const i = ((((y % this.h) + this.h) % this.h) * this.w + (((x % this.w) + this.w) % this.w)) * 4;
        this.data[i] = (rgb >> 16) & 0xff;
        this.data[i + 1] = (rgb >> 8) & 0xff;
        this.data[i + 2] = rgb & 0xff;
        this.data[i + 3] = a;
    }

    fill(rgb: number, a = 255): void {
        for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) this.set(x, y, rgb, a);
    }

    toTexture(): PixelTexture {
        const texture = new THREE.DataTexture(this.data, this.w, this.h, THREE.RGBAFormat);
        texture.magFilter = THREE.NearestFilter;
        texture.minFilter = THREE.NearestFilter;
        texture.generateMipmaps = false;
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.colorSpace = THREE.NoColorSpace;
        texture.needsUpdate = true;
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (let i = 0; i < this.data.length; i += 4) {
            if (this.data[i + 3] < 128) continue;
            r += this.data[i];
            g += this.data[i + 1];
            b += this.data[i + 2];
            n++;
        }
        const mean = n ? new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255) : new THREE.Color();
        return { texture, mean, width: this.w, height: this.h };
    }
}

/** Grass: a mid field, lighter flecks, and dark tufts with a lit tip. */
function paintGrass(rand: () => number, ramp: Ramp): PixelTexture {
    const [g0, g1, g2, g3] = ramp;
    const c = new Canvas(32, 32);
    for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 32; x++) c.set(x, y, rand() < 0.22 ? g2 : g1);
    }
    for (let i = 0; i < 14; i++) {
        const x = Math.floor(rand() * 32);
        const y = Math.floor(rand() * 32);
        c.set(x, y, g0);
        c.set(x - 1, y + 1, g0);
        c.set(x + 1, y + 1, g0);
        c.set(x, y + 1, g2);
        c.set(x, y + 2, g3);
    }
    return c.toTexture();
}

/** Beach sand: mid ground with darker grains, bright glints and a few pebbles. */
function paintSand(rand: () => number): PixelTexture {
    const [s0, s1, s2, s3] = LAKE_RAMPS.sand;
    const c = new Canvas(32, 32);
    for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 32; x++) {
            const r = rand();
            c.set(x, y, r < 0.16 ? s1 : r < 0.24 ? s3 : s2);
        }
    }
    for (let i = 0; i < 6; i++) {
        const x = Math.floor(rand() * 32);
        const y = Math.floor(rand() * 32);
        c.set(x, y, s0);
        c.set(x + 1, y, s0);
        c.set(x, y + 1, s1);
        c.set(x + 1, y + 1, s3);
    }
    return c.toTexture();
}

/**
 * Deck planks, 2 units across and 1 along: four boards to the unit, laid
 * across the jetty, each with a dark seam, grain streaks, a lit leading edge
 * and a nail at either end.
 */
function paintPlanks(rand: () => number): PixelTexture {
    const [w0, w1, w2, w3] = LAKE_RAMPS.wood;
    const c = new Canvas(32, 16);
    for (let board = 0; board < 4; board++) {
        const y0 = board * 4;
        const base = rand() < 0.3 ? w1 : w2;
        for (let x = 0; x < 32; x++) {
            c.set(x, y0, w0);
            for (let dy = 1; dy < 4; dy++) c.set(x, y0 + dy, base);
            if (rand() < 0.5) c.set(x, y0 + 3, w3);
        }
        for (let s = 0; s < 3; s++) {
            const x = Math.floor(rand() * 32);
            const y = y0 + 1 + Math.floor(rand() * 2);
            const len = 3 + Math.floor(rand() * 6);
            for (let i = 0; i < len; i++) c.set(x + i, y, base === w1 ? w0 : w1);
        }
        c.set(2, y0 + 2, w0);
        c.set(23, y0 + 2, w0);
    }
    return c.toTexture();
}

/** Posts and trunks: vertical grain with a darker split or two. */
function paintBark(rand: () => number): PixelTexture {
    const [w0, w1, w2, w3] = LAKE_RAMPS.wood;
    const c = new Canvas(16, 16);
    for (let x = 0; x < 16; x++) {
        const col = x % 4 === 0 ? w0 : x % 4 === 1 ? w2 : w1;
        for (let y = 0; y < 16; y++) c.set(x, y, rand() < 0.08 ? w3 : col);
    }
    for (let i = 0; i < 3; i++) {
        const x = Math.floor(rand() * 16);
        const y = Math.floor(rand() * 16);
        for (let d = 0; d < 4; d++) c.set(x, y + d, w0);
    }
    return c.toTexture();
}

/** Rock: blotchy grey-green with dark cracks and a lit fleck here and there. */
function paintRock(rand: () => number): PixelTexture {
    const [r0, r1, r2, r3] = LAKE_RAMPS.rock;
    const c = new Canvas(16, 16);
    for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
            const r = rand();
            c.set(x, y, r < 0.3 ? r1 : r < 0.36 ? r3 : r2);
        }
    }
    for (let i = 0; i < 3; i++) {
        let x = Math.floor(rand() * 16);
        let y = Math.floor(rand() * 16);
        for (let d = 0; d < 5; d++) {
            c.set(x, y, r0);
            x += rand() < 0.5 ? 1 : 0;
            y += rand() < 0.5 ? 1 : -1;
        }
    }
    return c.toTexture();
}

/**
 * A reed clump, 1 unit wide and 2 tall, on a transparent ground: blades
 * darkening to the root and lightening to the tip, two with a cattail head.
 * Alpha-tested like the sprite (§5.3), never blended.
 */
function paintReeds(rand: () => number): PixelTexture {
    const [d0, d1, d2, d3] = LAKE_RAMPS.reed;
    const [c0, c1] = LAKE_RAMPS.cattail;
    const c = new Canvas(16, 32);
    c.fill(0, 0);
    const blades = 7;
    for (let b = 0; b < blades; b++) {
        let x = 2 + Math.floor((b / blades) * 12 + rand() * 2);
        const height = 14 + Math.floor(rand() * 16);
        const lean = rand() < 0.5 ? -1 : 1;
        const leanEvery = 5 + Math.floor(rand() * 5);
        for (let y = 0; y < height; y++) {
            const t = y / height;
            c.set(x, y, t < 0.2 ? d0 : t < 0.55 ? d1 : t < 0.85 ? d2 : d3);
            if (y > 0 && y % leanEvery === 0) x = Math.min(15, Math.max(0, x + lean));
        }
        if (b % 3 === 1 && height > 20) {
            for (let y = height - 6; y < height - 1; y++) {
                c.set(x, y, c1);
                c.set(x + 1, y, c0);
            }
        }
    }
    return c.toTexture();
}

/** Leaves for the near bank's crowns: dark canopy, lit clusters on top of each. */
function paintLeaves(rand: () => number): PixelTexture {
    const [l0, l1, l2, l3] = LAKE_RAMPS.leaf;
    const c = new Canvas(16, 16);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) c.set(x, y, rand() < 0.3 ? l0 : l1);
    for (let i = 0; i < 7; i++) {
        const x = Math.floor(rand() * 16);
        const y = Math.floor(rand() * 16);
        c.set(x, y, l2);
        c.set(x + 1, y, l2);
        c.set(x, y + 1, l3);
        c.set(x - 1, y - 1, l0);
    }
    return c.toTexture();
}

export interface LakeTextures {
    readonly grass: PixelTexture;
    readonly sand: PixelTexture;
    readonly planks: PixelTexture;
    readonly bark: PixelTexture;
    readonly rock: PixelTexture;
    readonly reeds: PixelTexture;
    readonly leaves: PixelTexture;
}

/** Paint the whole set. Deterministic: the same seed gives the same texels. */
export function paintLakeTextures(seed: number, grass: Ramp = LAKE_RAMPS.grass): LakeTextures {
    const rand = mulberry32(seed);
    return {
        grass: paintGrass(rand, grass),
        sand: paintSand(rand),
        planks: paintPlanks(rand),
        bark: paintBark(rand),
        rock: paintRock(rand),
        reeds: paintReeds(rand),
        leaves: paintLeaves(rand),
    };
}

/**
 * Box-map `geometry`'s UVs from its own positions (plus `offset`), so a
 * texture `widthTexels` x `heightTexels` repeats every `width / texelsPerUnit`
 * world units whatever the mesh's size — every texel the same size in the
 * world. Each face projects along its dominant normal axis; vertical faces
 * keep y as v, so grain and reeds stand up.
 */
export function worldBoxUv(
    geometry: THREE.BufferGeometry,
    tex: Pick<PixelTexture, 'width' | 'height'>,
    offset: { x?: number; y?: number; z?: number } = {},
): void {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) {
        geometry.copy(g);
        g.dispose();
    }
    geometry.computeVertexNormals();
    const pos = geometry.attributes['position'] as THREE.BufferAttribute;
    const nrm = geometry.attributes['normal'] as THREE.BufferAttribute;
    const su = F.art.texelsPerUnit / tex.width;
    const sv = F.art.texelsPerUnit / tex.height;
    const ox = offset.x ?? 0;
    const oy = offset.y ?? 0;
    const oz = offset.z ?? 0;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) + ox;
        const y = pos.getY(i) + oy;
        const z = pos.getZ(i) + oz;
        const ax = Math.abs(nrm.getX(i));
        const ay = Math.abs(nrm.getY(i));
        const az = Math.abs(nrm.getZ(i));
        let u: number;
        let v: number;
        if (ay >= ax && ay >= az) {
            u = x;
            v = z;
        } else if (ax >= az) {
            u = z;
            v = y;
        } else {
            u = x;
            v = y;
        }
        uv[i * 2] = u * su;
        uv[i * 2 + 1] = v * sv;
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/**
 * The fade every pixel-textured material shares: the texture's detail
 * gives way to its mean colour between `detailFadeNear` and `detailFadeFar`
 * from the camera, so the far end of the beach is a flat colour the fog
 * then takes — nearest-filtered texels that small would crawl as the camera
 * orbits (§3.2). Alpha is the texel's own either way, so a reed's outline
 * stays pixel-exact.
 */
export function detailFadeChunk(meanUniform: string): string {
    return /* glsl */ `
#ifdef USE_MAP
    vec4 sampledDiffuseColor = texture2D( map, vMapUv );
    float detailFade = smoothstep( ${F.art.detailFadeNear.toFixed(1)}, ${F.art.detailFadeFar.toFixed(1)}, length( vViewPosition ) );
    sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, ${meanUniform}, detailFade );
    diffuseColor *= sampledDiffuseColor;
#endif
`;
}

/**
 * A Lambert material over one pixel texture, with the distance fade. Lambert
 * because it is the cheapest lit material three has and the hemisphere +
 * sun light the palette drives is all the lake needs.
 */
export function pixelLambert(
    tex: PixelTexture,
    opts: { alphaTest?: number; side?: THREE.Side; flatShading?: boolean } = {},
): THREE.MeshLambertMaterial {
    const material = new THREE.MeshLambertMaterial({
        map: tex.texture,
        alphaTest: opts.alphaTest ?? 0,
        side: opts.side ?? THREE.FrontSide,
        flatShading: opts.flatShading ?? false,
    });
    const uMapMean = { value: tex.mean };
    material.onBeforeCompile = shader => {
        shader.uniforms['uMapMean'] = uMapMean;
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform vec3 uMapMean;')
            .replace('#include <map_fragment>', detailFadeChunk('uMapMean'));
    };
    material.customProgramCacheKey = () => 'lake-pixel-fade';
    return material;
}
