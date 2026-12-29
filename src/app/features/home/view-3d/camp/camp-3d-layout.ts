import * as THREE from 'three';

import type { CampSeason } from '../../../../shared/config/week-season';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { CAMP_3D } from '../../config/camp-3d.config';
import { hiddenIn, layoutFoot, layoutKind, type CampLayout, type CampLayoutPiece, type CampLayoutStream, type LayoutKind } from '../../config/camp-layout';
import { stylize, type FoliageUniforms } from './camp-3d-materials';
import type { CampWorld } from './camp-world';

/**
 * A camp's layout (`camp-layout.ts`) drawn: every model once, instanced, in
 * the camp's own wind, rim light and lens fade; a season is a tint and snow
 * in the shader, never another file. Streams and falls are ribbons of one
 * flowing water. Opaque but for the water, the foam and the glows.
 */
export interface LayoutModels {
    load(id: string, placeholder: THREE.Object3D): Promise<THREE.Object3D>;
}

/** Leaves by season: three tones a tree picks from by where it stands, and how much of the pack's own green they take. */
const LEAVES: Readonly<Record<CampSeason, { readonly tones: readonly [number, number, number]; readonly amount: number; readonly pine: number }>> = {
    spring: { tones: [0x7fbf4a, 0x9ed25c, 0x68b054], amount: 0.72, pine: 0.35 },
    summer: { tones: [0x4f9e3c, 0x67b046, 0x3d8b40], amount: 0.62, pine: 0.3 },
    autumn: { tones: [0xe08a2c, 0xd2552a, 0xe8b63a], amount: 0.92, pine: 0.12 },
    winter: { tones: [0x8a9c8c, 0x9aa89a, 0x7c9084], amount: 0.6, pine: 0.35 },
};

const MOVES: Readonly<Record<LayoutKind, { readonly leaf: number; readonly wood: number; readonly wind: 'sway' | 'field'; readonly top: number } | null>> = {
    tree: { leaf: CAMP_3D.wind.leaves, wood: CAMP_3D.wind.bark, wind: 'sway', top: 0.9 },
    pine: { leaf: CAMP_3D.wind.conifer, wood: CAMP_3D.wind.bark, wind: 'sway', top: 0.5 },
    bush: { leaf: CAMP_3D.wind.field.bushes, wood: CAMP_3D.wind.field.bushes, wind: 'field', top: 0.25 },
    plant: { leaf: CAMP_3D.wind.field.plants, wood: CAMP_3D.wind.field.plants, wind: 'field', top: 0.3 },
    bloom: { leaf: CAMP_3D.wind.field.plants, wood: CAMP_3D.wind.field.plants, wind: 'field', top: 0.3 },
    grass: { leaf: CAMP_3D.wind.field.plants, wood: CAMP_3D.wind.field.plants, wind: 'field', top: 0.4 },
    rock: null, wood: null, glow: null,
};

/** What fills the ground between the trees, and no walker bumps into: a setting may leave some of it out. */
const COVER: ReadonlySet<LayoutKind> = new Set(['bush', 'plant', 'bloom', 'grass']);

/** `pieces` so that any first part of them is spread evenly over them all. */
function spread<T>(pieces: readonly T[]): T[] {
    const golden = (Math.sqrt(5) - 1) / 2;
    return pieces.map((piece, i) => ({ piece, at: (i * golden) % 1 })).sort((a, b) => a.at - b.at).map(({ piece }) => piece);
}

/** The tint and the snow, after the picture is read; `snowUp` is the world's up in the fragment. */
const SEASON_VERTEX = /* glsl */ `
#include <begin_vertex>
vec3 layRoot = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
mat3 layTurn = mat3(modelMatrix);
#ifdef USE_INSTANCING
    layRoot = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    layTurn = layTurn * mat3(instanceMatrix);
#endif
vLayTone = fract(sin(dot(floor(layRoot.xz * 8.0), vec2(12.9898, 78.233))) * 43758.5453);
vLayUp = normalize(layTurn * objectNormal).y;
vLayAt = layRoot + layTurn * position;
`;
const SEASON_FRAGMENT = /* glsl */ `
#include <map_fragment>
diffuseColor.rgb *= uGain;
float layLight = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
float layGreen = smoothstep(0.0, 0.05, diffuseColor.g - max(diffuseColor.r, diffuseColor.b) * 0.96);
vec3 layTone = vLayTone < 0.42 ? uToneA : (vLayTone < 0.72 ? uToneB : uToneC);
diffuseColor.rgb = mix(diffuseColor.rgb, layTone * (0.62 + layLight * uToneGain), uToneAmount * mix(layGreen, 1.0, uToneAll));
if (uMoss > 0.0) {
    float layPatch = fract(sin(dot(floor(vLayAt.xz * 3.0 + vLayAt.y), vec2(17.3, 61.7))) * 4391.3) * 0.16;
    diffuseColor.rgb = mix(diffuseColor.rgb, uToneB * (0.5 + layLight * 0.7), smoothstep(0.5, 0.86, vLayUp + layPatch - 0.08) * uMoss);
}
if (uSnow > 0.0) {
    float layGrain = fract(sin(dot(floor(vLayAt.xz * 5.0), vec2(41.3, 289.1))) * 9187.7) * 0.22;
    float layCap = smoothstep(uSnowFrom, uSnowFrom + 0.28, vLayUp + layGrain);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.91, 0.98), max(layCap, uSnowAll * (0.72 + layGrain)) * uSnow);
}
`;

interface SeasonLook { readonly tones: readonly THREE.Color[]; readonly amount: number; readonly pine: number; readonly snow: number }

function seasonLook(season: CampSeason | null): SeasonLook {
    const row = LEAVES[season ?? 'summer'];
    return { tones: row.tones.map(hex => new THREE.Color(hex)), amount: row.amount, pine: row.pine, snow: season === 'winter' ? 1 : 0 };
}

/** The pack's pictures are painted for a brighter light than the camp's: how much each kind is lifted, and its hue. */
const GAIN: Readonly<Record<LayoutKind | 'leaf', THREE.Color>> = Object.fromEntries(Object.entries({
    leaf: [1.45, 1.45, 1.3], tree: [1.9, 1.75, 1.6], pine: [1.9, 1.75, 1.6], bush: [1.4, 1.4, 1.3], plant: [1.5, 1.5, 1.35], bloom: [1.35, 1.35, 1.35],
    grass: [1.45, 1.45, 1.3], rock: [2.5, 2.35, 2.15], wood: [1.8, 1.65, 1.5], glow: [1.1, 1.1, 1.1],
}).map(([kind, [r, g, b]]) => [kind, new THREE.Color(r, g, b)])) as Record<LayoutKind | 'leaf', THREE.Color>;

const NONE = new THREE.Object3D();

export class CampLayoutLayer {
    readonly group = new THREE.Group();
    /** Every piece's instanced draws by its model, for a pick. */
    readonly meshes: THREE.InstancedMesh[] = [];
    private readonly materials: THREE.Material[] = [];
    private readonly geometries: THREE.BufferGeometry[] = [];
    private readonly clock = { value: 0 };
    private readonly look: SeasonLook;
    /** The share of the ground's cover drawn (`GraphicsSettings.coverShare`). */
    private coverShare = 1;
    private disposed = false;

    constructor(
        readonly layout: CampLayout,
        private readonly world: CampWorld,
        private readonly models: LayoutModels,
        private readonly uniforms: FoliageUniforms,
        private readonly season: CampSeason | null,
        /** Do its rocks grow moss on top? */
        private readonly moss = true,
        private readonly modelId: (model: string) => string = model => model,
    ) {
        this.group.name = 'camp-layout';
        this.look = seasonLook(season);
        for (const stream of layout.streams ?? []) this.addWater(streamGeometry(this.levels(stream.points), world.field.worldPerPx), 0);
        for (const { x, y, h, r } of layout.foam ?? []) this.addFoam(x, y, h, r);
    }

    /** Each point's water level: its own, or a hand under the bank beside it, never rising downstream. */
    private levels(points: CampLayoutStream['points']): { x: number; y: number; h: number; w: number }[] {
        const { world } = this;
        const k = world.field.worldPerPx;
        let last = Infinity;
        return points.map(({ x, y, h, w }) => {
            last = h ?? Math.min(last, world.heightAt(x * k, y * k) + world.riverCutAt(x * k, y * k) - 0.14);
            return { x, y, h: last, w };
        });
    }

    /** Stand every piece whose model answers; resolves once all have. */
    async stand(): Promise<void> {
        const by = new Map<string, CampLayoutPiece[]>();
        for (const piece of this.layout.pieces) {
            if (hiddenIn(layoutKind(piece.m), this.season)) continue;
            by.set(piece.m, [...(by.get(piece.m) ?? []), piece]);
        }
        await Promise.all([...by].map(async ([model, pieces]) => {
            const root = await this.models.load(this.modelId(model), NONE).catch(() => NONE);
            if (root !== NONE && !this.disposed) this.standModel(model, root, COVER.has(layoutKind(model)) ? spread(pieces) : pieces);
        }));
    }

    /** Draw at a setting: the software row's share of the cover. What is solid always stands. */
    applyGraphics({ coverShare }: Pick<GraphicsSettings, 'coverShare'>): void {
        this.coverShare = coverShare;
        for (const mesh of this.meshes) this.thin(mesh);
    }

    private thin(mesh: THREE.InstancedMesh): void {
        const { pieces, cover } = mesh.userData as { pieces: readonly CampLayoutPiece[]; cover: boolean };
        mesh.count = cover ? Math.ceil(pieces.length * this.coverShare) : pieces.length;
    }

    /** A piece's place in the world. */
    matrixOf(piece: CampLayoutPiece, half: number, out = new THREE.Matrix4()): THREE.Matrix4 {
        const k = this.world.field.worldPerPx;
        const x = piece.x * k;
        const z = piece.y * k;
        const ground = layoutFoot(piece, half, this.world.heightAt);
        const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(((piece.lean ?? 0) * Math.PI) / 180, ((piece.r ?? 0) * Math.PI) / 180, 0, 'XYZ'));
        return out.compose(new THREE.Vector3(x, ground + (piece.up ?? 0), z), turn, new THREE.Vector3(piece.s, piece.s * (piece.tall ?? 1), piece.s));
    }

    private standModel(model: string, root: THREE.Object3D, pieces: readonly CampLayoutPiece[]): void {
        const kind = layoutKind(model);
        root.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(root);
        const low = /field|patch|clover|petals|leaves-fallen|lily|slab|stepping/.test(model);
        const half = low ? 0 : kind === 'tree' || kind === 'pine' ? 0.6 : Math.min(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
        const matrices = pieces.map(piece => this.matrixOf(piece, half));
        root.traverse(child => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh) return;
            const from = mesh.material as THREE.MeshStandardMaterial;
            const leaf = from.alphaTest > 0 || /^leaf/i.test(from.name);
            const geometry = plainGeometry(mesh, box.max.y, MOVES[kind]?.top ?? 0);
            this.geometries.push(geometry);
            const drawn = new THREE.InstancedMesh(geometry, this.material(kind, from, leaf, model), pieces.length);
            matrices.forEach((matrix, i) => drawn.setMatrixAt(i, matrix));
            drawn.instanceMatrix.needsUpdate = true;
            drawn.computeBoundingSphere();
            drawn.castShadow = !low;
            drawn.receiveShadow = true;
            drawn.name = `camp-layout:${model}`;
            drawn.userData['pieces'] = pieces;
            drawn.userData['cover'] = COVER.has(kind);
            this.thin(drawn);
            this.meshes.push(drawn);
            this.group.add(drawn);
        });
        if (kind === 'glow' && !/rock/.test(model)) for (const piece of pieces) this.addGlow(piece, model);
    }

    private material(kind: LayoutKind, from: THREE.MeshStandardMaterial, leaf: boolean, model: string): THREE.Material {
        const material = new THREE.MeshLambertMaterial({
            map: from.map, color: from.color, side: leaf || from.side === THREE.DoubleSide ? THREE.DoubleSide : THREE.FrontSide,
            ...(leaf ? { alphaTest: CAMP_3D.forest.alphaTest, alphaToCoverage: true } : {}),
        });
        if (kind === 'glow') {
            material.emissive.set(0xffffff);
            material.emissiveMap = from.map;
            material.emissiveIntensity = 0.85;
        }
        const how = MOVES[kind];
        // A wisteria keeps its own blossom all year but winter.
        const live = !/wisteria|sakura/.test(model) && (kind === 'tree' || kind === 'bush' || kind === 'plant' || kind === 'grass' || kind === 'pine');
        const amount = live ? (kind === 'pine' ? this.look.pine : Math.max(this.look.amount * (kind === 'tree' ? 1 : 0.7), /birch/.test(model) ? 0.92 : 0)) : 0;
        const snow = kind === 'glow' ? 0 : this.look.snow;
        stylize(material, this.uniforms, {
            amp: how ? (leaf ? how.leaf : how.wood) : 0, wind: how?.wind, rim: leaf ? CAMP_3D.wind.rim.leaves : 0,
            key: `layout-${kind}${leaf ? '-leaf' : ''}`,
        });
        const styled = material.onBeforeCompile.bind(material);
        const { tones } = this.look;
        material.onBeforeCompile = (shader, renderer) => {
            styled(shader, renderer);
            Object.assign(shader.uniforms, {
                uMoss: { value: kind === 'rock' && this.moss && !snow ? 0.7 : 0 }, uGain: { value: GAIN[leaf ? 'leaf' : kind] }, uToneA: { value: tones[0] }, uToneB: { value: tones[1] }, uToneC: { value: tones[2] },
                uToneAmount: { value: amount }, uToneAll: { value: leaf && kind !== 'pine' ? 1 : 0 }, uToneGain: { value: leaf ? 2.6 : 1.9 },
                uSnow: { value: snow }, uSnowFrom: { value: leaf ? 0.12 : 0.42 }, uSnowAll: { value: kind === 'plant' || kind === 'bush' ? 0.8 : 0 },
            });
            shader.vertexShader = shader.vertexShader
                .replace('#include <common>', '#include <common>\nvarying float vLayTone, vLayUp;\nvarying vec3 vLayAt;')
                .replace('#include <begin_vertex>', SEASON_VERTEX);
            shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', '#include <common>\nvarying float vLayTone, vLayUp;\nvarying vec3 vLayAt;\nuniform vec3 uToneA, uToneB, uToneC;\nuniform vec3 uGain;\nuniform float uMoss;\nuniform float uToneAmount, uToneAll, uToneGain, uSnow, uSnowFrom, uSnowAll;')
                .replace('#include <map_fragment>', SEASON_FRAGMENT);
        };
        const key = material.customProgramCacheKey.bind(material);
        material.customProgramCacheKey = () => `${key()}-lay`;
        this.materials.push(material);
        return material;
    }

    /** A pool of colored light on the ground round a glowing piece. */
    private addGlow(piece: CampLayoutPiece, model: string): void {
        const color = /violet|crystal-cluster-a|glow-b/.test(model) ? 0x9a5cff : /pink|cluster-c/.test(model) ? 0xff5fae : /green/.test(model) ? 0x5cffa0 : 0x46b4ff;
        const k = this.world.field.worldPerPx;
        const r = 1.1 + piece.s * 0.55;
        const geometry = new THREE.CircleGeometry(r, 20);
        geometry.rotateX(-Math.PI / 2);
        const at = geometry.getAttribute('position');
        for (let i = 0; i < at.count; i++) at.setY(i, this.world.heightAt(piece.x * k + at.getX(i), piece.y * k + at.getZ(i)) + 0.05);
        const material = new THREE.ShaderMaterial({
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
            uniforms: { uColor: { value: new THREE.Color(color) }, uTime: this.clock, uSeed: { value: piece.x * 0.13 } },
            vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: 'varying vec2 vUv; uniform vec3 uColor; uniform float uTime, uSeed; void main() { float d = 1.0 - min(1.0, length(vUv - 0.5) * 2.0); gl_FragColor = vec4(uColor * d * d * (0.42 + 0.06 * sin(uTime * 1.1 + uSeed)), 1.0); }',
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(piece.x * k, 0, piece.y * k);
        mesh.renderOrder = 1;
        mesh.name = 'camp-layout-glow';
        this.keep(mesh);
    }

    private addWater(geometry: THREE.BufferGeometry, order: number): void {
        const mesh = new THREE.Mesh(geometry, waterMaterial(this.clock, this.uniforms));
        mesh.renderOrder = 3 + order;
        mesh.name = 'camp-layout-stream';
        this.keep(mesh);
    }

    private addFoam(x: number, y: number, h: number, r: number): void {
        const k = this.world.field.worldPerPx;
        const geometry = new THREE.CircleGeometry(r * k, 32);
        geometry.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(geometry, foamMaterial(this.clock));
        mesh.position.set(x * k, h + 0.03, y * k);
        mesh.renderOrder = 4;
        mesh.name = 'camp-layout-foam';
        this.keep(mesh);
    }

    private keep(mesh: THREE.Mesh): void {
        this.geometries.push(mesh.geometry);
        this.materials.push(mesh.material as THREE.Material);
        // The water and the glows read the scene's one clock as they are drawn.
        mesh.onBeforeRender = () => { this.clock.value = this.uniforms.uTime.value; };
        this.group.add(mesh);
    }

    dispose(): void {
        this.disposed = true;
        this.group.removeFromParent();
        for (const mesh of this.meshes) mesh.dispose();
        for (const part of [...this.geometries, ...this.materials]) part.dispose();
    }
}

/** `mesh` in its model's own frame, unpacked, with the sway its height gives it. */
function plainGeometry(mesh: THREE.Mesh, height: number, top: number): THREE.BufferGeometry {
    const from = mesh.geometry;
    const at = from.getAttribute('position');
    const facing = from.getAttribute('normal');
    const map = from.getAttribute('uv');
    const n = at.count;
    const position = new Float32Array(n * 3);
    const normal = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2);
    const sway = new Float32Array(n);
    const p = new THREE.Vector3();
    const turn = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
    for (let i = 0; i < n; i++) {
        p.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld).toArray(position, i * 3);
        sway[i] = top * Math.min(1, Math.max(0, p.y / Math.max(height, 1e-3))) ** 2;
        if (facing) p.fromBufferAttribute(facing, i).applyMatrix3(turn).normalize();
        else p.set(0, 1, 0);
        p.toArray(normal, i * 3);
        if (map) uv.set([map.getX(i), map.getY(i)], i * 2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setAttribute('sway', new THREE.BufferAttribute(sway, 1));
    const index = from.getIndex();
    if (index) geometry.setIndex(index.clone());
    return geometry;
}

/** Across a stream: how many quads. */
const ACROSS = 8;

/**
 * A stream's surface: a ribbon along its smoothed line, `uv` x across it
 * (-1 to 1), y the length run so far in world units, `fall` how steeply it
 * drops there (0 level, 1 straight down). A falling stretch bows outward.
 */
export function streamGeometry(points: readonly { readonly x: number; readonly y: number; readonly h: number; readonly w: number }[], k: number): THREE.BufferGeometry {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(p.x * k, p.h, p.y * k)), false, 'centripetal');
    const steps = Math.max(8, Math.round(curve.getLength() / 0.12));
    const line = curve.getSpacedPoints(steps);
    const widthAt = (at: THREE.Vector3): number => {
        let best = Infinity;
        let width = points[0].w;
        for (let i = 0; i < points.length - 1; i++) {
            const a = new THREE.Vector3(points[i].x * k, points[i].h, points[i].y * k);
            const b = new THREE.Vector3(points[i + 1].x * k, points[i + 1].h, points[i + 1].y * k);
            const t = Math.max(0, Math.min(1, at.clone().sub(a).dot(b.clone().sub(a)) / Math.max(1e-6, b.distanceToSquared(a))));
            const d = at.distanceToSquared(a.lerp(b, t));
            if (d < best) { best = d; width = points[i].w + (points[i + 1].w - points[i].w) * t; }
        }
        return width * k;
    };
    const position: number[] = [];
    const uv: number[] = [];
    const fall: number[] = [];
    const index: number[] = [];
    let run = 0;
    const side = new THREE.Vector3(1, 0, 0);
    line.forEach((at, i) => {
        const along = line[Math.min(steps, i + 1)].clone().sub(line[Math.max(0, i - 1)]);
        if (i > 0) run += at.distanceTo(line[i - 1]);
        const level = Math.hypot(along.x, along.z);
        const steep = Math.abs(along.y) / Math.max(1e-5, along.length());
        // Straight down, the ribbon keeps the way it was facing.
        if (steep < 0.5 && level > 0.02) side.lerp(new THREE.Vector3(along.z, 0, -along.x).normalize(), 0.6).normalize();
        const half = widthAt(at) / 2;
        for (let j = 0; j <= ACROSS; j++) {
            const t = (j / ACROSS) * 2 - 1;
            position.push(at.x + side.x * t * half, at.y - 0.03 * t * t * (1 - steep), at.z + side.z * t * half + steep * (1 - t * t) * 0.12);
            uv.push(t, run);
            fall.push(steep);
            if (i === 0 || j === 0) continue;
            const row = i * (ACROSS + 1) + j;
            index.push(row - ACROSS - 2, row - 1, row - ACROSS - 1, row - ACROSS - 1, row - 1, row);
        }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setAttribute('fall', new THREE.Float32BufferAttribute(fall, 1));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
}

const NOISE = /* glsl */ `
float layHash(vec2 p) { p = mod(p, 289.0); float h = mod((34.0 * p.x + 1.0) * p.x + p.y, 289.0); return mod((34.0 * h + 10.0) * h, 289.0) / 289.0; }
float layNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(layHash(i), layHash(i + vec2(1, 0)), f.x), mix(layHash(i + vec2(0, 1)), layHash(i + vec2(1, 1)), f.x), f.y); }
`;

/**
 * Running water, lit by the scene (a Lambert, so night, fog and the grade
 * are the scene's): bands of light carried down the stream, foam along its
 * banks, and white, stretched strands where it falls.
 */
function waterMaterial(clock: THREE.IUniform<number>, uniforms: FoliageUniforms): THREE.MeshLambertMaterial {
    void uniforms;
    const material = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    material.onBeforeCompile = shader => {
        shader.uniforms['uTime'] = clock;
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute float fall;\nvarying float vFall;\nvarying vec2 vRun;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFall = fall; vRun = uv;');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nuniform float uTime;\nvarying float vFall;\nvarying vec2 vRun;\n${NOISE}`)
            .replace('#include <map_fragment>', '').replace('#include <emissivemap_fragment>', /* glsl */ `
float steep = smoothstep(0.35, 0.8, vFall);
float speed = mix(0.55, 2.6, steep);
vec2 q = vec2(vRun.x * mix(2.2, 5.5, steep), vRun.y * mix(1.5, 0.75, steep) - uTime * speed);
float n1 = layNoise(q);
float n2 = layNoise(q * vec2(2.1, 1.7) + vec2(7.3, -uTime * speed * 0.6));
float n = n1 * 0.62 + n2 * 0.38;
float edge = smoothstep(0.62, 1.0, abs(vRun.x) + (n - 0.5) * 0.34);
vec3 calm = mix(vec3(0.05, 0.30, 0.42), vec3(0.16, 0.58, 0.66), smoothstep(0.25, 0.75, n));
calm = mix(calm, vec3(0.72, 0.94, 0.96), smoothstep(0.66, 0.74, n) * 0.55);
vec3 down = mix(vec3(0.34, 0.72, 0.84), vec3(0.94, 0.99, 1.0), smoothstep(0.36, 0.62, n));
vec3 water = mix(calm, down, steep);
water = mix(water, vec3(0.93, 0.98, 1.0), edge * mix(0.75, 0.5, steep));
totalEmissiveRadiance += water * mix(0.06, 0.3, steep);
diffuseColor = vec4(water, mix(0.9, 0.95, steep) * (1.0 - smoothstep(0.9, 1.0, abs(vRun.x) + (n2 - 0.5) * 0.22)));
`);
    };
    material.customProgramCacheKey = () => 'camp-layout-water';
    return material;
}

/** Where a fall lands: rings of foam running out from it, broken by noise. */
function foamMaterial(clock: THREE.IUniform<number>): THREE.MeshLambertMaterial {
    const material = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, depthWrite: false });
    material.onBeforeCompile = shader => {
        shader.uniforms['uTime'] = clock;
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vRun;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRun = uv * 2.0 - 1.0;');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nuniform float uTime;\nvarying vec2 vRun;\n${NOISE}`)
            .replace('#include <map_fragment>', /* glsl */ `
float far = length(vRun);
float grain = layNoise(vRun * 6.0 + vec2(uTime * 0.4, -uTime * 0.3));
float ring = smoothstep(0.35, 0.75, sin(far * 15.0 - uTime * 3.2 + grain * 2.6) * 0.5 + 0.5);
float body = (1.0 - smoothstep(0.12, 0.5, far + (grain - 0.5) * 0.3));
float foam = max(body, ring * (1.0 - smoothstep(0.3, 1.0, far)) * smoothstep(0.3, 0.6, grain));
diffuseColor = vec4(0.95, 0.99, 1.0, foam * 0.85);
`);
    };
    material.customProgramCacheKey = () => 'camp-layout-foam';
    return material;
}
