import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import { campBiome, type CampBiome, type CampBiomeHedge } from '../../config/camp-biome.config';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { ContactShadows } from '../../../../shared/lib/three/contact-shadows';
import {
    BUSH_PALETTES, bush, CONIFER_PALETTES, conifer, fern, flowerHead, flowerStem, leafClusterTexture, solidBush,
    OAK_PALETTES, oak, palette, rock, shrub, SHRUB_PALETTES, type Palette, type ShrubKind, type TreeGeometry,
} from './camp-3d-foliage-geometry';
import type { FoliageBound } from './camp-3d-camera-clear';
import { CARD_FADE, foliageMaterials, type FoliageMaterials, type FoliageUniforms } from './camp-3d-materials';
import type { CampWorld, WorldRect } from './camp-world';

/**
 * The camp's forest and ground cover (ticket #3338): placed ONCE, at full
 * density, from the world's rules and a fixed seed, then shown by setting:
 * `applyGraphics` picks how many of each are drawn and which trees are
 * meshes, which are baked billboards and which are past the draw distance.
 *
 * Draws: per tree variant one bark, one canopy and one billboard draw;
 * flower heads, flower stems and ferns one each; three bushes and four
 * rocks. Every one an `InstancedMesh`, hidden when it draws nothing. The
 * grass is `CampBladeGrass` (`camp-3d-blade-grass.ts`), the scene's own
 * lazy chunk, because the phone tier drops it whole. A camp whose biome grows the flower MODELS
 * (`cover.wildFlowers`, the Forest's) has no flower heads or stems here:
 * its flowers are `CampWildFlowers`, the scene's own lazy chunk.
 *
 * The forest grows where the 2D camp cannot be walked: off the camp's edge,
 * and inside it only on the tree bank under the map's edge trees
 * (`CampWorld.onBank`). Flowers and the lawn's blades are the only
 * cover inside the walkable camp: things you walk through, never a thing
 * you would walk into. Nothing here collides: the walker is the 2D plot's, in float
 * coordinates, and the 3D view draws what it is told.
 */

/** How much of the full scatter a scene builds. A spec builds a sliver; the game builds it all. */
export interface FoliageDetail {
    /** Multiplies every ground-cover count. */
    readonly cover: number;
    /** Overrides `CAMP_3D.forest.reach`. */
    readonly reach: number;
}

export const FULL_FOLIAGE: FoliageDetail = { cover: 1, reach: CAMP_3D.forest.reach };

interface PlacedTree {
    readonly matrix: THREE.Matrix4;
    /** Distance from the camp's centre: the draw and impostor distances read it. */
    readonly r: number;
    readonly tint: number;
}

interface TreeMeshes {
    readonly geometry: TreeGeometry;
    readonly bark: THREE.InstancedMesh;
    readonly leaves: THREE.InstancedMesh;
    readonly far: THREE.InstancedMesh;
    readonly target: THREE.WebGLRenderTarget;
    /** The billboard's world size, set by the bake. */
    impostorW: number;
    impostorH: number;
}

/** What `bakeImpostors` needs of a renderer. */
export type ImpostorRenderer = Pick<THREE.WebGLRenderer,
    'getRenderTarget' | 'setRenderTarget' | 'getClearColor' | 'getClearAlpha' | 'setClearColor' | 'clear' | 'render'>;

/**
 * Ground a standing scenery model has taken (`CampScenery.keepOut`, #3519):
 * no tree, bush, rock, fern or flower of the forest is drawn with its foot
 * inside the circle, so an authored piece never stands in a procedural one.
 */
export interface FoliageKeepOut {
    readonly x: number;
    readonly z: number;
    readonly r: number;
}

/** A flower or fern as scattered: its matrix and its colour, written by `writeCover`. */
interface PlacedCover {
    readonly matrix: THREE.Matrix4;
    readonly colour: THREE.Color;
}

type FoliageSettings = Pick<GraphicsSettings,
    'foliageDensity' | 'drawDistance' | 'impostorFrom' | 'coverShare' | 'thinTreesFrom' | 'farTreeShare' | 'shadowMapSize'>;

export interface FoliageCounts {
    readonly nearTrees: number;
    readonly farTrees: number;
    /** The procedural flower heads drawn: none where the biome grows the flower models (`Camp3dCounts.wildFlowers`). */
    readonly flowers: number;
    readonly ferns: number;
    readonly bushes: number;
    /** The other shrubs (`cover.shrubs`, `CampFoliageScatter`). */
    readonly shrubs: number;
    readonly rocks: number;
    /** The soft contacts laid under the bushes, shrubs and ferns drawn: none below `grass.fromDensity`. */
    readonly contacts: number;
}

/**
 * What the shrubs' scatter reads of the camp: its seed (the terrain id, as
 * the grass's is) and the ground nothing grows on (`campCoverKeepOut`).
 */
export interface CampFoliageScatter {
    readonly seed?: string;
    readonly keepOut?: readonly WorldRect[];
}

const Y_UP = new THREE.Vector3(0, 1, 0);

/** The golden ratio's fraction: `i × it mod 1` spreads any share evenly over a list. */
const GOLDEN = 0.6180339887498949;

/**
 * Is the `i`th of a list kept at `share`? Every one at 1 or more; below it,
 * a low-discrepancy pick (`frac((i + 1) × φ) < share`), so the kept ones
 * spread evenly over a list sorted by distance, and a smaller share keeps a
 * subset of a larger one's.
 */
export function keptAtShare(i: number, share: number): boolean {
    if (share >= 1) return true;
    return (((i + 1) * GOLDEN) % 1) < share;
}

/**
 * The hedge rows' bushes (`cover.hedges`): along each painting-px polyline,
 * one every `spacing` world units from its first point to its last, at the
 * row's `scale`; `[x, z, scale]` in world units.
 */
export function hedgeBushes(hedges: readonly CampBiomeHedge[], worldPerPx: number): [number, number, number][] {
    const out: [number, number, number][] = [];
    for (const hedge of hedges) {
        const pts = hedge.points.map(([x, y]) => [x * worldPerPx, y * worldPerPx] as const);
        let carry = 0;
        for (let i = 1; i < pts.length; i++) {
            const [ax, az] = pts[i - 1];
            const [bx, bz] = pts[i];
            const length = Math.hypot(bx - ax, bz - az);
            let at = carry;
            for (; at <= length; at += hedge.spacing) {
                const t = length > 0 ? at / length : 0;
                out.push([ax + (bx - ax) * t, az + (bz - az) * t, hedge.scale]);
            }
            carry = at - length;
        }
    }
    return out;
}

/** A rock standing in for a solid scenery piece's model: its centre and the half of its box's narrow side, world units. */
export interface FoliageStandIn {
    readonly x: number;
    readonly z: number;
    readonly r: number;
}

/** A rock's reach from its centre across its narrow way, in its scales (its long way reaches ~1.85). */
const STAND_IN_REACH = 1.3;

/** A placed rock: the pond's ring and the stand-ins always stay; the scattered ones thin with `coverShare`. */
interface PlacedRock {
    readonly matrix: THREE.Matrix4;
    readonly pond: boolean;
}

/** A model's solid for the camera, about its own up axis: radius, bottom and top, unscaled. */
interface Shape {
    readonly r: number;
    readonly y0: number;
    readonly y1: number;
}

/** The upright cylinder round every vertex of `geometry` under `below`, about its up axis. */
function shapeOf(geometry: THREE.BufferGeometry, below = Infinity): Shape {
    let r = 0;
    let y0 = Infinity;
    let y1 = -Infinity;
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
        const y = position.getY(i);
        if (y >= below) continue;
        r = Math.max(r, Math.hypot(position.getX(i), position.getZ(i)));
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
    }
    return { r, y0, y1 };
}

/** A tree as two cylinders: the trunk up to the canopy's underside, and the canopy. */
function treeShapes(geometry: TreeGeometry): Shape[] {
    const canopy = shapeOf(geometry.leaves);
    const trunk = shapeOf(geometry.bark, canopy.y0);
    return trunk.y1 > trunk.y0 ? [trunk, canopy] : [canopy];
}

/** A shape stood by an instance matrix (turned about y, scaled uniformly): its world bound. */
function boundAt(shape: Shape, matrix: THREE.Matrix4): FoliageBound {
    const e = matrix.elements;
    const s = Math.hypot(e[0], e[1], e[2]);
    const sy = Math.hypot(e[4], e[5], e[6]);
    return { x: e[12], z: e[14], r: shape.r * s, y0: e[13] + shape.y0 * sy, y1: e[13] + shape.y1 * sy };
}

/** One instance's matrix: stood at (x, y, z), turned about its up axis, scaled (`sy` its height). */
export function compose(x: number, y: number, z: number, rotY: number, s: number, sy = s): THREE.Matrix4 {
    return new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromAxisAngle(Y_UP, rotY),
        new THREE.Vector3(s, sy, s),
    );
}

/** An empty, hidden instanced draw of up to `max`, with per-instance colour, never frustum culled. */
export function instanced(geometry: THREE.BufferGeometry, material: THREE.Material, max: number, cast: boolean, receive: boolean): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, max));
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.count = 0;
    mesh.visible = false;
    // Instances span the whole valley: one bounding sphere would cull them all or none.
    mesh.frustumCulled = false;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, max) * 3).fill(1), 3);
    return mesh;
}

/** Draw the first `count` instances, hiding the mesh when that is none. */
export function show(mesh: THREE.InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.visible = count > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/**
 * A cylindrical billboard: each instance turns to the camera about its own
 * up axis. It takes the meshes' camera fade (`CARD_FADE`) only while
 * `uCardFade` is on: when the setting draws every tree as a billboard
 * (`impostorFrom` 0, the software row), so a card between the lens and the
 * leader never hides him. Off, the cards draw exactly as they always have.
 */
function impostorMaterial(texture: THREE.Texture, uniforms: FoliageUniforms, cardFade: THREE.IUniform<number>): THREE.MeshBasicMaterial {
    const material = new THREE.MeshBasicMaterial({ map: texture, alphaTest: CAMP_3D.forest.impostor.alphaTest, transparent: false });
    material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, { uFocus: uniforms.uFocus, uFadeOn: uniforms.uFadeOn, uCardFade: cardFade });
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${CARD_FADE.vertexPars}`)
            .replace('#include <project_vertex>', /* glsl */ `
            vec3 impostorAt = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            float impostorScale = length(instanceMatrix[0].xyz);
            vec3 impostorRight = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
            vec3 impostorWorld = impostorAt + impostorRight * position.x * impostorScale + vec3(0.0, position.y * impostorScale, 0.0);
            vec4 mvPosition = viewMatrix * vec4(impostorWorld, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            vFadeWorld = impostorWorld;`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${CARD_FADE.fragmentPars}uniform float uCardFade;\n`)
            .replace('#include <clipping_planes_fragment>', CARD_FADE.fragment('uCardFade'));
    };
    material.customProgramCacheKey = () => 'camp-impostor-fade';
    return material;
}

/** Is (x, z) outside every keep-out rect (`campCoverKeepOut`)? */
export function clearOfKeepOut(rects: readonly WorldRect[], x: number, z: number): boolean {
    return rects.every(r => x < r.x0 || x > r.x1 || z < r.z0 || z > r.z1);
}

/**
 * A bush's, shrub's or fern's own tint over its palette (`CAMP_3D.cover.tint`):
 * warmer or cooler (red up and blue down together) and lighter or darker,
 * two draws of `rng`.
 */
export function coverTint(rng: () => number): THREE.Color {
    const { hue, light } = CAMP_3D.cover.tint;
    const h = (rng() - 0.5) * hue;
    const l = 1 + (rng() - 0.5) * light;
    return new THREE.Color(l * (1 + h), l * (1 + h * 0.25), l * (1 - h));
}

/** A biome's palettes as three.js colours, or undefined for the Forest's own. */
function palettesOf(hexes: readonly (readonly [number, number, number])[] | undefined): readonly Palette[] | undefined {
    return hexes?.map(palette);
}

export class CampFoliage {
    readonly group = new THREE.Group();
    /** Cut-out and billboard draws the AO pass must not see: a card would read as a solid quad. */
    readonly hiddenFromAo: THREE.Object3D[] = [];
    private readonly leafTexture: THREE.DataTexture;
    /** The bushes' and shrubs' round leaves (`leafClusterTexture(…, 'round')`). */
    private readonly bushTexture: THREE.DataTexture;
    private readonly materials: FoliageMaterials;
    /** The cover's tints (`coverTint`): a stream of their own, so the scatter's stands as it did. */
    private readonly tintRng: () => number;
    /** Each placed bush's tint, beside `bushMatrices`, and each hedge bush's beside `hedgeMatrices`. */
    private readonly bushTints: THREE.Color[][] = [];
    private readonly hedgeTints: THREE.Color[][] = [];
    /** The ferns' shape, for their contacts' size. */
    private fernShape: Shape = { r: 0, y0: 0, y1: 0 };
    /** The soft dark contact under each bush, shrub and fern drawn: one draw, from `grass.fromDensity` up. */
    private readonly contacts: ContactShadows;
    private readonly trees: TreeMeshes[] = [];
    private readonly placed: PlacedTree[][] = [];
    /** The procedural heads and stems, or null where the biome grows the flower models (`cover.wildFlowers`). */
    private readonly flowerHeads: THREE.InstancedMesh | null;
    private readonly flowerStems: THREE.InstancedMesh | null;
    private readonly ferns: THREE.InstancedMesh;
    private readonly bushes: THREE.InstancedMesh[] = [];
    private readonly bushMax: number[] = [];
    /** Each bush variant's shape and every placed bush's matrix, for the camera's bounds. */
    private readonly bushShapes: Shape[] = [];
    private readonly bushMatrices: THREE.Matrix4[][] = [];
    /** The hedge rows' bushes per variant (`cover.hedges`): drawn on every setting, ahead of the scattered share. */
    private readonly hedgeMatrices: THREE.Matrix4[][] = [];
    /**
     * The same rows for the software row (`impostorFrom` 0): every bush as an
     * opaque mound (`solidBush`), one draw, so the walls still stand where
     * the leaf cards' cut-out overdraw would cost most of the frame.
     */
    private hedgeSolid: THREE.InstancedMesh | null = null;
    private readonly treeShapes: Shape[][] = [];
    private solid: FoliageBound[] = [];
    private readonly rocks: THREE.InstancedMesh[] = [];
    /** Each rock variant's rocks, in the order they were placed. */
    private readonly rockPlaced: PlacedRock[][] = [];
    private readonly coverMax = { flowers: 0, ferns: 0 };
    private readonly flowersPlaced: PlacedCover[] = [];
    private readonly fernsPlaced: PlacedCover[] = [];
    private keepOut: readonly FoliageKeepOut[] = [];
    private settings: FoliageSettings | null = null;
    private readonly scratch = new THREE.Matrix4();
    private readonly impostorScene = new THREE.Scene();
    private readonly impostorHemi = new THREE.HemisphereLight();
    private readonly impostorSun = new THREE.DirectionalLight();
    private readonly impostorCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 50);
    /** 1 while every tree is a billboard (`impostorFrom` 0): the cards take the camera's fade. */
    private readonly cardFade: THREE.IUniform<number> = { value: 0 };
    private nearTrees = 0;
    private farTrees = 0;
    /** How many of `bushes` are the palette bushes; the shrubs follow them. */
    private bushKinds = 0;

    /**
     * `biome`: the camp's trees, cover and rocks (`camp-biome.config.ts`);
     * absent, the Forest's. `standIns`: a rock on each painted solid prop
     * the 2D map has a box for (the Snow's snow lumps, `CampSceneryPiece.solid`),
     * drawn on every setting, until that piece's model stands and its keep-out
     * takes the ground (doc 67 §5.1): a box with nothing drawn on it would
     * be an invisible wall (§5.2).
     */
    constructor(
        private readonly world: CampWorld,
        private readonly uniforms: FoliageUniforms,
        detail: FoliageDetail = FULL_FOLIAGE,
        private readonly biome: CampBiome = campBiome('forest'),
        standIns: readonly FoliageStandIn[] = [],
        scatterOf: CampFoliageScatter = {},
    ) {
        this.group.name = 'camp-3d-foliage';
        this.leafTexture = leafClusterTexture(CAMP_3D.forest.leafTexels);
        this.bushTexture = leafClusterTexture(CAMP_3D.forest.leafTexels, 'round');
        this.materials = foliageMaterials(uniforms, this.leafTexture, this.bushTexture);
        this.tintRng = mulberry32(hashString(`camp-3d-cover-tint:${scatterOf.seed ?? 'forest'}`));
        this.impostorScene.add(this.impostorHemi, this.impostorSun, this.impostorSun.target);

        this.placeTrees(detail);

        const { cover } = biome;
        const rng = mulberry32(77);
        const scatter = (max: number, accept: (x: number, z: number) => boolean, tries = max * 6): [number, number][] => {
            const out: [number, number][] = [];
            for (let i = 0; i < tries && out.length < max; i++) {
                const a = rng() * Math.PI * 2;
                const rr = Math.sqrt(rng()) * cover.reach;
                const x = world.centre.x + Math.cos(a) * rr;
                const z = world.centre.z + Math.sin(a) * rr;
                if (accept(x, z)) out.push([x, z]);
            }
            return out;
        };
        // A kind the biome grows none of (the Snow's flowers and ferns) stays at none.
        const scaled = (n: number) => (n > 0 ? Math.max(1, Math.round(n * detail.cover)) : 0);
        const groundOk = (x: number, z: number) => world.dirtWeight(x, z) < 0.25 && world.pondField(x, z) > 1.12 && world.fallAt(x, z) === 0;
        const wild = (x: number, z: number) => world.campDistance(x, z) > 0 || world.onBank(x, z);

        // Flowers: patches of one or two colours.
        const flowerColours = cover.flowerColours.map(hex => new THREE.Color(hex));
        const flowersAt: [number, number, number][] = [];
        const reachOf = (x: number, z: number) => Math.hypot(x - world.centre.x, z - world.centre.z);
        // A biome may keep its flowers to painted areas (the Garden's meadows, never its path).
        const wpp = world.field.worldPerPx;
        const inFlowerArea = (x: number, z: number) => !cover.flowerAreas
            || cover.flowerAreas.some(r => x >= r.x * wpp && x <= (r.x + r.w) * wpp && z >= r.y * wpp && z <= (r.y + r.h) * wpp);
        const flowerOk = (x: number, z: number) => groundOk(x, z) && inFlowerArea(x, z);
        // A camp whose flowers keep to its areas (the Garden's meadows) seeds
        // its patches in them, by area; any other scatters them round the camp.
        const areas = cover.flowerAreas;
        const seeds = areas
            ? (() => {
                const total = areas.reduce((sum, r) => sum + r.w * r.h, 0);
                const out: [number, number][] = [];
                for (let i = 0; i < scaled(cover.flowerPatches) * 6 && out.length < scaled(cover.flowerPatches); i++) {
                    let pick = rng() * total;
                    const r = areas.find(area => (pick -= area.w * area.h) <= 0) ?? areas[areas.length - 1];
                    const x = (r.x + rng() * r.w) * wpp;
                    const z = (r.y + rng() * r.h) * wpp;
                    if (flowerOk(x, z)) out.push([x, z]);
                }
                return out;
            })()
            : scatter(scaled(cover.flowerPatches), (x, z) => flowerOk(x, z) && reachOf(x, z) < cover.flowerPatchWithin);
        for (const [cx, cz] of seeds) {
            const k = Math.floor(rng() * flowerColours.length);
            const k2 = Math.floor(rng() * flowerColours.length);
            const n = 10 + Math.floor(rng() * 30);
            for (let i = 0; i < n; i++) {
                const x = cx + (rng() - 0.5) * 2.2;
                const z = cz + (rng() - 0.5) * 2.2;
                if (flowerOk(x, z)) flowersAt.push([x, z, rng() < 0.75 ? k : k2]);
            }
        }
        // A camp that grows the flower models builds no heads, but its patches
        // still draw from the stream, so its ferns, bushes and rocks stand as before.
        const procedural = !cover.wildFlowers;
        this.flowerHeads = procedural ? this.add('flower-heads', instanced(flowerHead(), this.materials.plants, flowersAt.length, false, true), true) : null;
        this.flowerStems = procedural ? this.add('flower-stems', instanced(flowerStem(), this.materials.plants, flowersAt.length, false, true), true) : null;
        for (const [x, z, k] of flowersAt) {
            const s = 0.8 + rng() * 0.6;
            const matrix = compose(x, world.heightAt(x, z), z, rng() * Math.PI * 2, s);
            if (procedural) this.flowersPlaced.push({ matrix, colour: flowerColours[k] });
        }

        const fernsAt = scatter(scaled(cover.ferns), (x, z) => groundOk(x, z) && wild(x, z));
        const fernGeometry = fern(4);
        this.fernShape = shapeOf(fernGeometry);
        this.ferns = this.add('ferns', instanced(fernGeometry, this.materials.plants, fernsAt.length, true, true), true);
        for (const [x, z] of fernsAt) {
            const s = 0.9 + rng() * 0.8;
            const matrix = compose(x, world.heightAt(x, z), z, rng() * Math.PI * 2, s);
            this.fernsPlaced.push({ matrix, colour: new THREE.Color().setScalar(0.85 + rng() * 0.3).multiply(coverTint(this.tintRng)) });
        }

        // A bush or a boulder inside the camp keeps its footprint on the bank (`bankFootprint`
        // × its scale each way), so none overhangs ground the walker stands on.
        const onBankAround = (x: number, z: number, r: number): boolean => r <= 0 || world.campDistance(x, z) > 0
            || [[r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dz]) => world.campDistance(x + dx, z + dz) > 0 || world.onBank(x + dx, z + dz));
        // Off the camp's edge on the camera's side, a walled camp keeps its boulders and shrubs out of the lens (`viewClear`).
        const { view } = biome.forest;
        const inView = (x: number, z: number): boolean => {
            if (cover.viewClear <= 0) return false;
            const edge = world.campDistance(x, z);
            const toward = (z - world.centre.z) / Math.max(Math.hypot(x - world.centre.x, z - world.centre.z), 1e-6);
            return edge > 0 && edge < cover.viewClear && toward > view.toward;
        };
        const bushesAt = scatter(scaled(cover.bushes), (x, z) => groundOk(x, z) && wild(x, z) && !inView(x, z));
        const hedgesAt = hedgeBushes(cover.hedges ?? [], wpp);
        (palettesOf(biome.forest.palettes?.bushes) ?? BUSH_PALETTES).forEach((pal, v) => {
            const geometry = bush(11 + v, pal);
            this.bushes.push(this.add(`bush:${v}`, instanced(geometry, this.materials.bush, bushesAt.length + hedgesAt.length, true, false), true));
            this.bushMax.push(0);
            this.bushShapes.push(shapeOf(geometry));
            this.bushMatrices.push([]);
            this.hedgeMatrices.push([]);
            this.bushTints.push([]);
            this.hedgeTints.push([]);
        });
        // The hedge rows first: each bush on its wall, a variant in turn, never thinned.
        // Turned by the golden angle, not the scatter's draw, so the rows never shift the scatter.
        hedgesAt.forEach(([x, z, s], i) => {
            const v = i % this.bushes.length;
            const matrix = compose(x, world.heightAt(x, z) - 0.05, z, (i * 2.399963) % (Math.PI * 2), s);
            this.bushes[v].setMatrixAt(this.hedgeMatrices[v].length, matrix);
            this.hedgeMatrices[v].push(matrix);
            this.hedgeTints[v].push(coverTint(this.tintRng));
        });
        if (hedgesAt.length > 0) {
            const pal = (palettesOf(biome.forest.palettes?.bushes) ?? BUSH_PALETTES)[0];
            this.hedgeSolid = this.add('hedge-solid', instanced(solidBush(7, pal), this.materials.rock, hedgesAt.length, false, true), false);
            this.hedgeMatrices.flat().forEach((matrix, i) => this.hedgeSolid!.setMatrixAt(i, matrix));
        }
        for (const [x, z] of bushesAt) {
            const v = Math.floor(rng() * this.bushes.length);
            const s = 0.9 + rng() * 0.9;
            if (!onBankAround(x, z, s * cover.bankFootprint)) continue;
            const matrix = compose(x, world.heightAt(x, z) - 0.05, z, rng() * Math.PI * 2, s);
            this.bushes[v].setMatrixAt(this.hedgeMatrices[v].length + this.bushMax[v]++, matrix);
            this.bushMatrices[v].push(matrix);
            this.bushTints[v].push(coverTint(this.tintRng));
        }

        this.bushKinds = this.bushes.length;
        this.placeShrubs(scaled(cover.shrubs), scatterOf, (x, z) => groundOk(x, z) && wild(x, z) && !inView(x, z));

        const rockMax = scaled(cover.rocks) + cover.pondRocks + standIns.length;
        for (const [seed, moss] of [[1, true], [2, true], [3, true], [4, false]] as const) {
            const geometry = rock(seed, moss && cover.moss, cover.rockColour, cover.capColour);
            this.rocks.push(this.add(`rock:${seed - 1}`, instanced(geometry, this.materials.rock, rockMax, true, true), false));
            this.rockPlaced.push([]);
        }
        const putRock = (x: number, z: number, s: number, v: number, sink: number, pond: boolean) => {
            this.rockPlaced[v].push({ matrix: compose(x, world.heightAt(x, z) - sink * s, z, rng() * Math.PI * 2, s), pond });
        };
        for (const [x, z] of scatter(scaled(cover.rocks), (x, z) => world.pondField(x, z) > 1.05 && world.dirtWeight(x, z) < 0.5 && world.fallAt(x, z) === 0 && wild(x, z) && !inView(x, z))) {
            const s = cover.rockScale.min + rng() * cover.rockScale.spread;
            const v = Math.floor(rng() * 4);
            if (!onBankAround(x, z, s * cover.bankFootprint)) continue;
            putRock(x, z, s, v, 0.12, false);
        }
        const { pond } = world;
        for (let i = 0; i < cover.pondRocks; i++) {
            const a = (i / cover.pondRocks) * Math.PI * 2;
            putRock(pond.x + Math.cos(a) * pond.rx * 1.02, pond.z + Math.sin(a) * pond.rz * 1.02, 0.2 + rng() * 0.3, 3, 0.25, true);
        }
        // A capped variant (moss, or the biome's snow), sized so its widest
        // reach (~1.4 of its scale across the narrow way) stays on its box.
        standIns.forEach((standIn, i) => putRock(standIn.x, standIn.z, standIn.r / STAND_IN_REACH, i % 3, 0.12, true));
        // Room for a contact under every bush, shrub and fern at once: the mesh never grows, so the AO list holds it.
        const contactsMax = this.bushes.reduce((sum, _, v) => sum + this.bushMatrices[v].length + this.hedgeMatrices[v].length, 0) + this.fernsPlaced.length;
        this.contacts = new ContactShadows('camp-3d-cover-contacts', CAMP_3D.cover.contact.alpha, contactsMax);
        this.hiddenFromAo.push(this.contacts.mesh);
        this.showRocks(1);
        this.writeCover();
    }

    /**
     * The ground standing scenery models have taken (#3519): the forest's
     * instances there go, and come back when the list no longer holds them.
     * No circles, the forest exactly as placed.
     */
    setKeepOut(circles: readonly FoliageKeepOut[]): void {
        const same = circles.length === this.keepOut.length
            && circles.every((c, i) => c.x === this.keepOut[i].x && c.z === this.keepOut[i].z && c.r === this.keepOut[i].r);
        if (same) return;
        this.keepOut = [...circles];
        this.writeCover();
        if (this.settings) this.applyGraphics(this.settings);
        else this.showRocks(1);
    }

    /**
     * Draw at a setting: the cover's share (the density, its floors, then
     * `coverShare`), and each tree as a mesh, a billboard or nothing (past
     * the draw distance, or past `thinTreesFrom` and left out by
     * `farTreeShare`).
     */
    applyGraphics(settings: FoliageSettings): void {
        this.settings = settings;
        const density = settings.foliageDensity;
        const share = settings.coverShare;
        const { cover } = this.biome;
        const flowers = Math.floor(this.coverMax.flowers * Math.max(cover.flowerFloor, density) * share);
        if (this.flowerHeads) show(this.flowerHeads, flowers);
        if (this.flowerStems) show(this.flowerStems, flowers);
        show(this.ferns, Math.floor(this.coverMax.ferns * density * share));
        this.showRocks(share);
        this.cardFade.value = settings.impostorFrom <= 0 ? 1 : 0;
        const solid: FoliageBound[] = [];
        // A hedge marks a wall: drawn whatever the setting or the keep-out; on the software row as solid mounds.
        const solidHedges = settings.impostorFrom <= 0 && this.hedgeSolid !== null;
        if (this.hedgeSolid) show(this.hedgeSolid, solidHedges ? this.hedgeMatrices.flat().length : 0);
        // The shrubs (the variants past `bushKinds`) only from the camp's `shrubsFrom` of density up.
        const shrubsShown = density >= (cover.shrubsFrom ?? 0);
        // The soft contacts, where the lawn grows round the cover (`grass.fromDensity` up).
        const contact = CAMP_3D.cover.contact;
        const contacted = density >= CAMP_3D.grass.fromDensity;
        this.contacts.setOpacity(contact.alpha * (settings.shadowMapSize > 0 ? contact.underShadowMap : 1));
        this.contacts.begin();
        const lay = (matrix: THREE.Matrix4, reach: number) => {
            if (!contacted) return;
            const e = matrix.elements;
            const w = reach * Math.hypot(e[0], e[1], e[2]);
            this.contacts.push(e[12], this.world.heightAt(e[12], e[14]) + 0.012, e[14], w, w);
        };
        this.bushes.forEach((mesh, v) => {
            const wanted = v >= this.bushKinds && !shrubsShown ? 0 : Math.floor(this.bushMax[v] * Math.max(cover.bushFloor, density) * share);
            const reach = this.bushShapes[v].r * contact.reach;
            let count = 0;
            this.hedgeMatrices[v].forEach((matrix, i) => {
                if (!solidHedges) {
                    mesh.setColorAt(count, this.hedgeTints[v][i]);
                    mesh.setMatrixAt(count++, matrix);
                    lay(matrix, reach);
                }
                solid.push(boundAt(this.bushShapes[v], matrix));
            });
            this.bushMatrices[v].slice(0, wanted).forEach((matrix, i) => {
                if (!this.clearOf(matrix)) return;
                mesh.setColorAt(count, this.bushTints[v][i]);
                mesh.setMatrixAt(count++, matrix);
                lay(matrix, reach);
                solid.push(boundAt(this.bushShapes[v], matrix));
            });
            show(mesh, count);
        });
        const fernReach = this.fernShape.r * contact.fernReach;
        for (let i = 0; i < this.ferns.count; i++) {
            this.ferns.getMatrixAt(i, this.scratch);
            lay(this.scratch, fernReach);
        }
        this.contacts.end();

        let near = 0;
        let far = 0;
        const tint = new THREE.Color();
        this.trees.forEach((tree, v) => {
            let a = 0;
            let b = 0;
            // Every tree past `thinTreesFrom`, counted whether kept or not, so the pick never shifts.
            let thinned = 0;
            for (const placed of this.placed[v]) {
                if (placed.r > settings.drawDistance) break;
                if (placed.r >= settings.thinTreesFrom && !keptAtShare(thinned++, settings.farTreeShare)) continue;
                if (!this.clearOf(placed.matrix)) continue;
                const mesh = placed.r < settings.impostorFrom;
                for (const shape of this.treeShapes[v]) solid.push(boundAt(shape, placed.matrix));
                tint.setScalar(placed.tint);
                if (mesh) {
                    tree.bark.setMatrixAt(a, placed.matrix);
                    tree.leaves.setMatrixAt(a, placed.matrix);
                    tree.leaves.setColorAt(a, tint);
                    a++;
                } else {
                    tree.far.setMatrixAt(b, placed.matrix);
                    tree.far.setColorAt(b, tint);
                    b++;
                }
            }
            show(tree.bark, a);
            show(tree.leaves, a);
            show(tree.far, b);
            near += a;
            far += b;
        });
        this.nearTrees = near;
        this.farTrees = far;
        this.solid = solid;
    }

    /**
     * The soft contacts under the cover (`cover.contact`): see-through and
     * never writing depth, so the scene adds them beside `group`, whose every
     * draw is opaque.
     */
    get contactsGroup(): THREE.Group {
        return this.contacts.group;
    }

    /**
     * Every tree and bush drawn at the current setting, as upright
     * cylinders round its own vertices (a tree's trunk and canopy apart, so
     * the ground under a bank tree's crown is not counted inside it): what the camera's arm keeps clear of
     * (`clearArm`). A tree past the impostor distance is still a tree there.
     */
    get solidBounds(): readonly FoliageBound[] {
        return this.solid;
    }

    /**
     * Render each tree variant once into its billboard's texture, under the
     * scene's own light (call again when the time of day changes). The
     * renderer's target and clear colour are put back after.
     */
    bakeImpostors(renderer: ImpostorRenderer, hemi: THREE.HemisphereLight, sun: THREE.DirectionalLight, sunDirection: THREE.Vector3): void {
        this.impostorHemi.color.copy(hemi.color);
        this.impostorHemi.groundColor.copy(hemi.groundColor);
        this.impostorHemi.intensity = hemi.intensity;
        this.impostorSun.color.copy(sun.color);
        this.impostorSun.intensity = sun.intensity;
        this.impostorSun.position.copy(sunDirection).multiplyScalar(10);
        this.impostorSun.target.position.set(0, 0, 0);
        const previousTarget = renderer.getRenderTarget();
        const previousClear = renderer.getClearColor(new THREE.Color());
        const previousAlpha = renderer.getClearAlpha();
        const camera = this.impostorCamera;
        for (const tree of this.trees) {
            const model = new THREE.Group();
            const leaves = tree.geometry.kind === 'oak' ? this.materials.leaves : this.materials.conifer;
            model.add(new THREE.Mesh(tree.geometry.bark, this.materials.bark), new THREE.Mesh(tree.geometry.leaves, leaves));
            this.impostorScene.add(model);
            const box = new THREE.Box3().setFromObject(model);
            const halfW = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 0.56;
            const height = (box.max.y - Math.min(0, box.min.y)) * 1.04;
            camera.left = -halfW;
            camera.right = halfW;
            camera.top = height;
            camera.bottom = 0;
            camera.position.set(0, 0, 20);
            camera.lookAt(0, 0, 0);
            camera.updateProjectionMatrix();
            renderer.setRenderTarget(tree.target);
            renderer.setClearColor(0x000000, 0);
            renderer.clear();
            renderer.render(this.impostorScene, camera);
            this.impostorScene.remove(model);
            if (tree.impostorW !== halfW * 2 || tree.impostorH !== height) {
                tree.impostorW = halfW * 2;
                tree.impostorH = height;
                const plane = new THREE.PlaneGeometry(tree.impostorW, tree.impostorH);
                plane.translate(0, tree.impostorH / 2, 0);
                tree.far.geometry.dispose();
                tree.far.geometry = plane;
            }
        }
        renderer.setRenderTarget(previousTarget);
        renderer.setClearColor(previousClear, previousAlpha);
    }

    /**
     * Shade the baked billboards by `shade` (linear, per channel): the light
     * now over the light they were baked under (`CampLook.meanLight`), so a
     * far tree keeps step with the time of day's blend between two bakes at
     * the cost of a colour uniform. White right after a bake.
     */
    setImpostorShade(shade: THREE.Color): void {
        for (const tree of this.trees) (tree.far.material as THREE.MeshBasicMaterial).color.copy(shade);
    }

    /** Every material the forest draws with (the spec checks they are all opaque). */
    allMaterials(): readonly THREE.Material[] {
        return [...this.materials.all, ...this.trees.map(tree => tree.far.material as THREE.Material)];
    }

    counts(): FoliageCounts {
        return {
            nearTrees: this.nearTrees,
            farTrees: this.farTrees,
            flowers: this.flowerHeads?.count ?? 0,
            ferns: this.ferns.count,
            bushes: this.bushes.slice(0, this.bushKinds).reduce((sum, mesh) => sum + mesh.count, 0) + (this.hedgeSolid?.count ?? 0),
            shrubs: this.bushes.slice(this.bushKinds).reduce((sum, mesh) => sum + mesh.count, 0),
            rocks: this.rocks.reduce((sum, mesh) => sum + mesh.count, 0),
            contacts: this.contacts.count,
        };
    }

    dispose(): void {
        this.group.removeFromParent();
        const geometries = new Set<THREE.BufferGeometry>();
        this.group.traverse(child => {
            if (child instanceof THREE.Mesh) geometries.add(child.geometry as THREE.BufferGeometry);
        });
        for (const tree of this.trees) {
            geometries.add(tree.geometry.bark);
            geometries.add(tree.geometry.leaves);
            (tree.far.material as THREE.Material).dispose();
            tree.target.dispose();
        }
        for (const geometry of geometries) geometry.dispose();
        const flowerMeshes = [this.flowerHeads, this.flowerStems].filter((mesh): mesh is THREE.InstancedMesh => mesh !== null);
        for (const mesh of [...this.trees.flatMap(t => [t.bark, t.leaves, t.far]), ...flowerMeshes, this.ferns, ...this.bushes, ...this.rocks]) {
            mesh.dispose();
        }
        this.contacts.dispose();
        this.materials.dispose();
        this.leafTexture.dispose();
        this.bushTexture.dispose();
        this.impostorScene.clear();
    }

    /** Every pond rock, and the first `share` of each variant's scattered ones, in the order they were placed. */
    private showRocks(share: number): void {
        this.rocks.forEach((mesh, v) => {
            const placed = this.rockPlaced[v];
            const scattered = placed.filter(rock => !rock.pond).length;
            const keep = Math.floor(scattered * share);
            let seen = 0;
            let count = 0;
            for (const rock of placed) {
                if (!rock.pond && seen++ >= keep) continue;
                if (!this.clearOf(rock.matrix)) continue;
                mesh.setMatrixAt(count++, rock.matrix);
            }
            show(mesh, count);
        });
    }

    /** Is an instance's foot outside every keep-out circle? */
    private clearOf(matrix: THREE.Matrix4): boolean {
        const e = matrix.elements;
        return this.keepOut.every(c => Math.hypot(e[12] - c.x, e[14] - c.z) >= c.r);
    }

    /**
     * Write the flowers and ferns clear of the keep-out first, so a
     * setting's share (the first of them) never counts one that is hidden.
     */
    private writeCover(): void {
        const write = (placed: readonly PlacedCover[], meshes: readonly THREE.InstancedMesh[]): number => {
            let count = 0;
            for (const { matrix, colour } of placed) {
                if (!this.clearOf(matrix)) continue;
                for (const mesh of meshes) mesh.setMatrixAt(count, matrix);
                meshes[0].setColorAt(count, colour);
                count++;
            }
            return count;
        };
        this.coverMax.flowers = this.flowerHeads && this.flowerStems ? write(this.flowersPlaced, [this.flowerHeads, this.flowerStems]) : 0;
        this.coverMax.ferns = write(this.fernsPlaced, [this.ferns]);
    }

    /** Name a draw (`camp-3d-<what>`), add it, and keep it from the AO pass if it is a card. */
    private add(name: string, mesh: THREE.InstancedMesh, hideFromAo: boolean): THREE.InstancedMesh {
        mesh.name = `camp-3d-${name}`;
        this.group.add(mesh);
        if (hideFromAo) this.hiddenFromAo.push(mesh);
        return mesh;
    }

    /**
     * The other shrubs: `max` scattered from the camp's own seed (never the
     * cover's stream, so the rest of the cover stands as it did), each a
     * kind in turn of the scatter's draw, only where its whole footprint
     * (its radius, scaled, each way) is on `ground` and out of every
     * keep-out. Drawn with the bushes, as extra variants: the same share by
     * setting, the same camera bounds, the same scenery keep-out.
     */
    private placeShrubs(max: number, scatterOf: CampFoliageScatter, ground: (x: number, z: number) => boolean): void {
        if (max <= 0) return;
        const { world } = this;
        const rng = mulberry32(hashString(`camp-3d-shrubs:${scatterOf.seed ?? 'forest'}`));
        const keepOut = scatterOf.keepOut ?? [];
        const kinds = Object.keys(SHRUB_PALETTES) as ShrubKind[];
        const own = this.biome.forest.palettes?.shrubs;
        const firsts = kinds.map((kind, k) => {
            const geometry = shrub(kind, 31 + k, own ? palette(own[kind]) : SHRUB_PALETTES[kind]);
            return { geometry, shape: shapeOf(geometry) };
        });
        const accepted: [number, number, number, number, number][] = [];
        for (let i = 0; i < max * 8 && accepted.length < max; i++) {
            const a = rng() * Math.PI * 2;
            const rr = Math.sqrt(rng()) * this.biome.cover.reach;
            const x = world.centre.x + Math.cos(a) * rr;
            const z = world.centre.z + Math.sin(a) * rr;
            const v = Math.floor(rng() * kinds.length);
            const s = 0.8 + rng() * 0.5;
            const turn = rng() * Math.PI * 2;
            const r = firsts[v].shape.r * s;
            const clear = [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]
                .every(([dx, dz]) => ground(x + dx, z + dz) && clearOfKeepOut(keepOut, x + dx, z + dz));
            if (clear) accepted.push([x, z, v, s, turn]);
        }
        firsts.forEach(({ geometry, shape }, k) => {
            const mine = accepted.filter(([, , v]) => v === k);
            const mesh = this.add(`shrub:${kinds[k]}`, instanced(geometry, this.materials.bush, mine.length, true, false), true);
            const matrices = mine.map(([x, z, , s, turn]) => compose(x, world.heightAt(x, z) - 0.05, z, turn, s));
            matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
            this.bushTints.push(matrices.map(() => coverTint(this.tintRng)));
            this.hedgeTints.push([]);
            this.bushes.push(mesh);
            this.bushMax.push(matrices.length);
            this.bushShapes.push(shape);
            this.bushMatrices.push(matrices);
            this.hedgeMatrices.push([]);
        });
    }

    /** The trees: a jittered grid round the camp, kept off the walkable camp, the path, the pond and the camera's view. */
    private placeTrees(detail: FoliageDetail): void {
        const { forest } = this.biome;
        const world = this.world;
        const oakPalettes = palettesOf(forest.palettes?.oaks) ?? OAK_PALETTES;
        const coniferPalettes = palettesOf(forest.palettes?.conifers) ?? CONIFER_PALETTES;
        const variants: TreeGeometry[] = [
            ...oakPalettes.slice(0, forest.variants.oaks).map((pal, i) => oak(101 + i * 7, pal)),
            ...coniferPalettes.slice(0, forest.variants.conifers).map((pal, i) => conifer(301 + i * 11, pal, forest.roundConifers ?? false)),
        ];
        const oaks = forest.variants.oaks;
        const conifers = forest.variants.conifers;
        variants.forEach(geometry => {
            this.placed.push([]);
            this.treeShapes.push(treeShapes(geometry));
        });
        const rng = mulberry32(2026);
        const perPx = world.field.worldPerPx;
        const inClear = (x: number, z: number) => (forest.clear ?? []).some(r =>
            x >= r.x * perPx && x <= (r.x + r.w) * perPx && z >= r.y * perPx && z <= (r.y + r.h) * perPx);
        const cells = Math.ceil(detail.reach / forest.cell);
        for (let gx = -cells; gx <= cells; gx++) {
            for (let gz = -cells; gz <= cells; gz++) {
                const x = world.centre.x + gx * forest.cell + (rng() - 0.5) * forest.cell * 0.9;
                const z = world.centre.z + gz * forest.cell + (rng() - 0.5) * forest.cell * 0.9;
                const r = Math.hypot(x - world.centre.x, z - world.centre.z);
                const edge = world.campDistance(x, z);
                if (r > detail.reach) continue;
                if (edge === 0 ? !world.onBank(x, z) || inClear(x, z) : edge < forest.campMargin) continue;
                if (world.pathDistance(x, z) < forest.pathClear || world.pondField(x, z) < forest.pondClear) continue;
                // Nothing grows down a drop's face or under its clouds.
                if (world.fallAt(x, z) > 0) continue;
                // The camera looks from +z: keep most of that side open near the camp.
                const toward = (z - world.centre.z) / Math.max(r, 1e-6);
                if (toward > forest.view.toward && edge < forest.view.within && rng() < forest.view.skip) continue;
                const { density } = forest;
                const keep = edge < density.nearWithin ? density.near : edge < density.midWithin ? density.mid : density.far;
                if (rng() > keep) continue;
                const oakShare = edge < forest.oakShare.nearWithin ? forest.oakShare.near : forest.oakShare.far;
                const variant = oaks > 0 && (conifers === 0 || rng() < oakShare) ? Math.floor(rng() * oaks) : oaks + Math.floor(rng() * conifers);
                const s = forest.scale.min + rng() * forest.scale.spread;
                const y = world.heightAt(x, z) - forest.sink;
                const tint = forest.tint.min + rng() * forest.tint.spread;
                this.placed[variant].push({ matrix: compose(x, y, z, rng() * Math.PI * 2, s), r, tint });
            }
        }
        // The painting's own trees (`forest.anchors`), each on its trunk's map box.
        (forest.anchors ?? []).forEach((anchor, i) => {
            const x = anchor.x * perPx;
            const z = anchor.y * perPx;
            const variant = anchor.kind === 'oak' ? i % Math.max(oaks, 1) : oaks + (i % Math.max(conifers, 1));
            if (!this.placed[variant]) return;
            const r = Math.hypot(x - world.centre.x, z - world.centre.z);
            const matrix = compose(x, world.heightAt(x, z) - forest.sink, z, rng() * Math.PI * 2, anchor.scale);
            this.placed[variant].push({ matrix, r, tint: forest.tint.min + forest.tint.spread / 2 });
        });
        for (const list of this.placed) list.sort((a, b) => a.r - b.r);

        const { impostor } = forest;
        variants.forEach((geometry, v) => {
            const max = this.placed[v].length;
            const leaves = geometry.kind === 'oak' ? this.materials.leaves : this.materials.conifer;
            const target = new THREE.WebGLRenderTarget(impostor.w, impostor.h, { samples: impostor.samples });
            const far = this.add(`tree-far:${v}`, instanced(new THREE.PlaneGeometry(1, 1), impostorMaterial(target.texture, this.uniforms, this.cardFade), max, false, false), true);
            this.trees.push({
                geometry,
                bark: this.add(`tree-bark:${v}`, instanced(geometry.bark, this.materials.bark, max, true, true), false),
                leaves: this.add(`tree-leaves:${v}`, instanced(geometry.leaves, leaves, max, true, false), true),
                far,
                target,
                impostorW: 0,
                impostorH: 0,
            });
        });
    }
}
