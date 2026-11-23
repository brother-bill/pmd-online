import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { CAMP_3D } from '../../config/camp-3d.config';
import type { CampBiomeBlades, CampBiomeWildFlower, CampBiomeWildFlowers } from '../../config/camp-biome.config';
import { FLOWER_COLOUR_TINT, type FlowerColour, type FlowerSpecies } from '../../../../shared/config/flower-genetics';
import { flowerModelId } from '../../../../shared/config/model-registry';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { FLOWER_PETALS_MATERIAL } from './camp-3d-flower';
import { clearOfKeepOut, compose, instanced, keptAtShare, show, type FoliageKeepOut } from './camp-3d-foliage';
import { grassGround } from './camp-3d-grass';
import { lawnLush, lawnNoiseAt, lawnPatch, lawnTopAt } from './camp-3d-lawn-height';
import { stylize, type FoliageUniforms } from './camp-3d-materials';
import { campWildFlowersShown, type CampWildFlowerDraws } from './camp-3d-wild-flower-host';
import type { CampWorld, WorldRect } from './camp-world';

/**
 * The camp's wild flowers (owner 2026-11-23: "we have so many kinds of
 * flowers with 3d models, surely we can have better foliage to go along with
 * our grass"): the flower beds' own bloom models (`flower_<species>_bloom`,
 * Tripo 2026-11-18), scattered in small drifts of one species by the camp's
 * seed and drawn instanced. `CAMP_3D.wildFlowers` holds the numbers and its
 * comment the rules; a biome row (`CampBiome.cover.wildFlowers`) the kinds.
 *
 * - **Scatter** (`scatterWildFlowers`): pure, seeded from the camp
 *   (`camp-3d-wild-flowers:<terrain>`), never the gameplay RNG or the
 *   forest's own stream, so the trees, bushes, ferns and rocks stand where
 *   they did. Colonies of mixed drifts in the lawn's meadows, off every
 *   keep-out, sign and walk-up point, each bloom over the lawn where it
 *   stands; water drifts in the shallows of the camp's water.
 * - **Draws** (`wildFlowerParts`): each model is taken apart ONCE, when it
 *   lands, into one geometry per material of the file (the white `petals`,
 *   which a plant's tint colours, and the stem with its heads' centres),
 *   every mesh baked into the plant's own frame, foot at the origin and one
 *   unit tall (one unit across afloat), so an instance's scale is its size
 *   in world units. One `InstancedMesh` a part: two draws a kind.
 * - **Materials**: Lambert over the file's own texture, the foliage's wind
 *   (the lawn's field), rim and camera fade (`stylize`), so the time of day
 *   lights them as it lights the grass round them.
 *
 * The model is fetched at its PHONE tier on every preset
 * (`PmdModelLibrary.load`'s tier) through the scene's library, which keeps
 * the files and frees them; this class owns only the geometries and
 * materials it built.
 */

/** One plant as scattered. */
export interface WildFlowerPlant {
    readonly species: FlowerSpecies;
    /** Its drift's place in the scatter: a setting keeps or drops a drift whole (`keptAtShare`). */
    readonly drift: number;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly turn: number;
    /** World units: a meadow bloom's top over its foot, or a floating one's width. */
    readonly size: number;
    readonly floating: boolean;
    readonly colour: FlowerColour;
    /** The petals' tint, linear: the colour's, jittered. */
    readonly petals: THREE.Color;
    /** The stem's lightness, about 1. */
    readonly stem: number;
}

const TAU = Math.PI * 2;

/** A meadow bloom's foot sits this far into the ground, so a slope never shows it floating. */
const FOOT_SINK = 0.02;

/** A floating bloom's pad lies this far over the water, so the two never fight for a pixel. */
const FLOAT_LIFT = 0.006;

function pickKind(kinds: readonly CampBiomeWildFlower[], roll: number): CampBiomeWildFlower {
    const total = kinds.reduce((sum, kind) => sum + kind.weight, 0);
    let at = roll * total;
    for (const kind of kinds) {
        at -= kind.weight;
        if (at < 0) return kind;
    }
    return kinds[kinds.length - 1];
}

/** What a camp's scatter reads besides its world and its kinds. */
export interface WildFlowerScatter {
    /** The camp's seed: its terrain id, as the grass's. */
    readonly seed: string;
    /** Ground nothing grows on (`campCoverKeepOut`: the yard's grid, the ways off, the stall). */
    readonly keepOut?: readonly WorldRect[];
    /** Circles no flower stands in (`campFlowerKeepOut`: the walk-up and arrival points and the signs). */
    readonly clear?: readonly FoliageKeepOut[];
    /** Multiplies the colonies and the water drifts (a spec builds a sliver); absent, 1. */
    readonly detail?: number;
    /** The camp's blade lawn (`CampBiome.grass.blades`), which every bloom clears; absent, a camp with no blades. */
    readonly lawn?: CampBiomeBlades;
}

/**
 * Every wild flower a camp grows, at full density, in drifts: the meadow's
 * colonies first, then the water's drifts. Deterministic: the same camp,
 * keep-outs and detail grow the same flowers every build.
 */
export function scatterWildFlowers(world: CampWorld, flowers: CampBiomeWildFlowers, scatter: WildFlowerScatter): WildFlowerPlant[] {
    const config = { ...CAMP_3D.wildFlowers, ...flowers.scatter };
    const { keepOut = [], clear = [], detail = 1, lawn } = scatter;
    const rng = mulberry32(hashString(`camp-3d-wild-flowers:${scatter.seed}`));
    const out: WildFlowerPlant[] = [];
    let drift = 0;
    const clearOfCircles = (x: number, z: number) => clear.every(c => Math.hypot(x - c.x, z - c.z) >= c.r);

    /** Up to `n` plants of `kind` round (cx, cz), each where `ok` holds and `gap` from the rest; the drift's count. */
    const grow = (
        kind: CampBiomeWildFlower, cx: number, cz: number, n: number,
        ok: (x: number, z: number) => boolean, footAt: (x: number, z: number) => number, floating: boolean,
    ): number => {
        const colour = kind.colours[Math.floor(rng() * kind.colours.length)];
        const spots: [number, number][] = [];
        for (let i = 0; i < n * 4 && spots.length < n; i++) {
            const r = i === 0 ? 0 : Math.sqrt(rng()) * config.radius;
            const a = rng() * TAU;
            const x = cx + Math.cos(a) * r;
            const z = cz + Math.sin(a) * r;
            if (!ok(x, z) || spots.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < config.gap)) continue;
            spots.push([x, z]);
        }
        const range = floating ? config.floatWidth : config.height;
        for (const [x, z] of spots) {
            const turn = rng() * TAU;
            const rolled = range.min + rng() * range.spread;
            // A meadow bloom clears the lawn where it stands, however tall that grows there.
            const size = floating || !lawn ? rolled : Math.max(rolled, lawnTopAt(world.centre, x, z, lawn) + config.clearance);
            const petals = new THREE.Color(FLOWER_COLOUR_TINT[colour])
                .offsetHSL((rng() - 0.5) * config.jitter.hue, 0, 0)
                .multiplyScalar(1 + (rng() - 0.5) * config.jitter.light);
            const stem = 1 + (rng() - 0.5) * config.jitter.stem;
            out.push({ species: kind.species, drift, x, y: footAt(x, z), z, turn, size, floating, colour, petals, stem });
        }
        if (spots.length) drift++;
        return spots.length;
    };

    // The open lawn: its ground, off every keep-out and walk-up point, never in the tall wisps.
    const lawnOk = (x: number, z: number): boolean =>
        world.campDistance(x, z) <= config.offEdge && grassGround(world, x, z) && clearOfKeepOut(keepOut, x, z) && clearOfCircles(x, z)
        && (!lawn || lawnPatch(lawnNoiseAt(world.centre, x, z)[1]).wisps <= config.wisps);
    const footAt = (px: number, pz: number) => world.heightAt(px, pz) - FOOT_SINK;

    if (flowers.meadow.length) {
        // A camp whose beds are painted (the Garden's) keeps its meadow to them.
        const wpp = world.field.worldPerPx;
        const areas = flowers.areas?.map(r => ({ x0: r.x * wpp, z0: r.y * wpp, x1: (r.x + r.w) * wpp, z1: (r.y + r.h) * wpp }));
        const meadow = areas
            ? (x: number, z: number) => lawnOk(x, z) && areas.some(r => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1)
            : lawnOk;
        const areaTotal = areas?.reduce((sum, r) => sum + (r.x1 - r.x0) * (r.z1 - r.z0), 0) ?? 0;
        const { camp } = world;
        const want = Math.round(config.colonies * detail);
        for (let i = 0, made = 0; i < want * 30 && made < want; i++) {
            let x: number;
            let z: number;
            if (areas) {
                // A bed by its area.
                let pick = rng() * areaTotal;
                const r = areas.find(area => (pick -= (area.x1 - area.x0) * (area.z1 - area.z0)) <= 0) ?? areas[areas.length - 1];
                x = r.x0 + rng() * (r.x1 - r.x0);
                z = r.z0 + rng() * (r.z1 - r.z0);
            } else {
                // Most colonies in the camp, the rest in the lawn round it.
                const off = rng() < config.inCamp ? 0 : config.offEdge;
                x = camp.x0 - off + rng() * (camp.x1 - camp.x0 + 2 * off);
                z = camp.z0 - off + rng() * (camp.z1 - camp.z0 + 2 * off);
            }
            if (!meadow(x, z)) continue;
            // Colonies keep to the lawn's meadows: `meadowFloor` of them in the open, every one in a meadow's heart.
            if (lawn && rng() > config.meadowFloor + (1 - config.meadowFloor) * lawnLush(lawnNoiseAt(world.centre, x, z)[0])) continue;
            const drifts = config.colonyDrifts.min + Math.floor(rng() * (config.colonyDrifts.spread + 1));
            let grew = 0;
            for (let d = 0; d < drifts; d++) {
                const r = d === 0 ? 0 : config.colonyRadius * (0.45 + 0.55 * rng());
                const a = rng() * TAU;
                const cx = x + Math.cos(a) * r;
                const cz = z + Math.sin(a) * r;
                if (!meadow(cx, cz)) continue;
                const kind = pickKind(flowers.meadow, rng());
                const n = config.plants.min + Math.floor(rng() * (config.plants.spread + 1));
                if (grow(kind, cx, cz, n, meadow, footAt, false) > 0) grew++;
            }
            if (grew) made++;
        }
    }

    if (flowers.water.length && world.waters.length) {
        const want = Math.max(1, Math.round((config.waterDrifts * detail) / world.waters.length));
        for (const body of world.waters) {
            const { rect } = body;
            const shallows = (x: number, z: number): boolean => {
                if (x < rect.x || x > rect.x + rect.w || z < rect.z || z > rect.z + rect.h) return false;
                const depth = body.waterY - world.heightAt(x, z);
                return depth >= config.depth.min && depth <= config.depth.max && clearOfKeepOut(keepOut, x, z) && clearOfCircles(x, z);
            };
            for (let i = 0, made = 0; i < want * 40 && made < want; i++) {
                const x = rect.x + rng() * rect.w;
                const z = rect.z + rng() * rect.h;
                if (!shallows(x, z)) continue;
                const kind = pickKind(flowers.water, rng());
                const n = config.waterPlants.min + Math.floor(rng() * (config.waterPlants.spread + 1));
                if (grow(kind, x, z, n, shallows, () => body.waterY + FLOAT_LIFT, true) > 0) made++;
            }
        }
    }

    const shore = flowers.shore ?? [];
    if (shore.length && world.waters.length) {
        const want = Math.max(1, Math.round((config.shoreDrifts * detail) / world.waters.length));
        const reach = config.shoreWithin;
        for (const body of world.waters) {
            const { rect } = body;
            const wet = (x: number, z: number): boolean =>
                x >= rect.x && x <= rect.x + rect.w && z >= rect.z && z <= rect.z + rect.h && world.heightAt(x, z) < body.waterY;
            // Dry lawn with this water a step or two off: eight ways, at half the reach and the whole.
            const atWater = (x: number, z: number): boolean => {
                for (let k = 0; k < 8; k++) {
                    const a = (k / 8) * TAU;
                    for (const d of [reach / 2, reach]) if (wet(x + Math.cos(a) * d, z + Math.sin(a) * d)) return true;
                }
                return false;
            };
            const bank = (x: number, z: number): boolean => lawnOk(x, z) && atWater(x, z);
            for (let i = 0, made = 0; i < want * 60 && made < want; i++) {
                const x = rect.x - reach + rng() * (rect.w + 2 * reach);
                const z = rect.z - reach + rng() * (rect.h + 2 * reach);
                if (!bank(x, z)) continue;
                const kind = pickKind(shore, rng());
                const n = config.plants.min + Math.floor(rng() * (config.plants.spread + 1));
                if (grow(kind, x, z, n, bank, footAt, false) > 0) made++;
            }
        }
    }
    return out;
}

/** One part of a flower model: every mesh of one material, baked into the plant's frame. */
export interface WildFlowerPart {
    readonly geometry: THREE.BufferGeometry;
    /** The file's material it wore: its texture and colour are read off it, never edited. */
    readonly source: THREE.Material;
    /** The white petals a plant's tint colours (`FLOWER_PETALS_MATERIAL`). */
    readonly petals: boolean;
}

/** An attribute as plain floats: a file's may be interleaved or normalized. */
function floatCopy(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.BufferAttribute {
    const { count, itemSize } = attribute;
    const out = new Float32Array(count * itemSize);
    for (let i = 0; i < count; i++) {
        for (let k = 0; k < itemSize; k++) out[i * itemSize + k] = attribute.getComponent(i, k);
    }
    return new THREE.BufferAttribute(out, itemSize);
}

/**
 * A flower model as instanced draws: one geometry per material, every mesh
 * of the file baked in by its place in the tree (the heads at their
 * pivots), the plant's foot at the origin and scaled to one unit tall, or
 * one unit across for a floating one. Each carries `position`, `normal`,
 * `uv` and the wind's `sway` (the height squared, none afloat). Null for a
 * model with no mesh.
 */
export function wildFlowerParts(model: THREE.Object3D, floating: boolean): { parts: WildFlowerPart[]; triangles: number } | null {
    model.updateWorldMatrix(true, true);
    const toPlant = model.matrixWorld.clone().invert();
    // By what a material draws, not by instance: a loader may hand two meshes their own copies of one.
    const byMaterial = new Map<string, { source: THREE.Material; list: THREE.BufferGeometry[] }>();
    model.traverse(child => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const position = mesh.geometry.getAttribute('position');
        if (!material || !position) return;
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', floatCopy(position));
        const normal = mesh.geometry.getAttribute('normal');
        const uv = mesh.geometry.getAttribute('uv');
        geometry.setAttribute('normal', normal ? floatCopy(normal) : new THREE.BufferAttribute(new Float32Array(position.count * 3), 3));
        geometry.setAttribute('uv', uv ? floatCopy(uv) : new THREE.BufferAttribute(new Float32Array(position.count * 2), 2));
        const index = mesh.geometry.index;
        geometry.setIndex(index ? Array.from(index.array) : Array.from({ length: position.count }, (_, i) => i));
        geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toPlant, mesh.matrixWorld));
        if (!normal) geometry.computeVertexNormals();
        const map = (material as Partial<THREE.MeshStandardMaterial>).map;
        const key = `${material.name || material.uuid}|${map?.uuid ?? ''}`;
        const entry = byMaterial.get(key) ?? { source: material, list: [] };
        entry.list.push(geometry);
        byMaterial.set(key, entry);
    });
    const parts: WildFlowerPart[] = [];
    for (const { source, list } of byMaterial.values()) {
        const geometry = list.length === 1 ? list[0] : mergeGeometries(list, false);
        if (list.length > 1) for (const piece of list) piece.dispose();
        if (geometry) parts.push({ geometry, source, petals: source.name === FLOWER_PETALS_MATERIAL });
    }
    if (!parts.length) return null;
    const box = new THREE.Box3();
    for (const part of parts) {
        part.geometry.computeBoundingBox();
        box.union(part.geometry.boundingBox!);
    }
    const size = floating ? Math.max(box.max.x - box.min.x, box.max.z - box.min.z) : box.max.y - box.min.y;
    const k = size > 1e-6 ? 1 / size : 1;
    let triangles = 0;
    for (const part of parts) {
        const { geometry } = part;
        geometry.translate(0, -box.min.y, 0);
        geometry.scale(k, k, k);
        const position = geometry.getAttribute('position');
        const sway = new Float32Array(position.count);
        if (!floating) for (let i = 0; i < position.count; i++) sway[i] = Math.min(1, Math.max(0, position.getY(i))) ** 2;
        geometry.setAttribute('sway', new THREE.BufferAttribute(sway, 1));
        geometry.computeBoundingSphere();
        triangles += geometry.index!.count / 3;
    }
    return { parts, triangles };
}

/** A part's material: Lambert over the file's own texture and colour, in the camp's wind, rim and fade. */
function wildFlowerMaterial(source: THREE.Material, uniforms: FoliageUniforms): THREE.MeshLambertMaterial {
    const from = source as Partial<THREE.MeshStandardMaterial>;
    const material = new THREE.MeshLambertMaterial({
        map: from.map ?? null,
        color: from.color ? from.color.clone() : new THREE.Color(1, 1, 1),
        side: source.side,
    });
    material.name = `camp-wild-flower:${source.name}`;
    return stylize(material, uniforms, {
        amp: CAMP_3D.wildFlowers.wind, rim: CAMP_3D.wind.rim.plants, key: 'wild-flower', wind: 'field',
    });
}

/** A kind's draws once its model landed. */
interface WildFlowerKind {
    /** The library's clone it was built from, kept so the file stays (`modelObjects`). */
    readonly model: THREE.Object3D;
    readonly draws: readonly { readonly mesh: THREE.InstancedMesh; readonly petals: boolean }[];
    /** One plant's triangles: every part's. */
    readonly triangles: number;
    count: number;
}

/** A flower model by id, or null when it is not there (a placeholder row, a miss, a failed file). */
export type WildFlowerModelSource = (id: string) => Promise<THREE.Object3D | null>;

/**
 * The scattered plants drawn as their models: each kind's draws built when
 * its model lands, and filled at every setting and keep-out with the plants
 * it keeps (`write`). A kind whose model never lands draws nothing; no
 * stand-in is drawn in its place.
 */
export class CampWildFlowers implements CampWildFlowerDraws {
    readonly group = new THREE.Group();
    readonly ready: Promise<void>;
    private readonly kinds = new Map<FlowerSpecies, WildFlowerKind>();
    /** The plants by drift, in scatter order, each with its instance matrix. */
    private readonly drifts: { readonly plant: WildFlowerPlant; readonly matrix: THREE.Matrix4 }[][] = [];
    private settings: Pick<GraphicsSettings, 'foliageDensity'> | null = null;
    private keepOut: readonly FoliageKeepOut[] = [];
    private drawn = 0;
    private drawnTriangles = 0;
    private disposed = false;
    private readonly stemColour = new THREE.Color();

    constructor(plants: readonly WildFlowerPlant[], private readonly uniforms: FoliageUniforms, load: WildFlowerModelSource) {
        this.group.name = 'camp-3d-wild-flower-draws';
        for (const plant of plants) {
            (this.drifts[plant.drift] ??= []).push({ plant, matrix: compose(plant.x, plant.y, plant.z, plant.turn, plant.size) });
        }
        const species = [...new Set(plants.map(plant => plant.species))];
        this.ready = Promise.all(species.map(async kind => {
            const mine = plants.filter(plant => plant.species === kind);
            const model = await load(flowerModelId(kind, 'bloom')).catch(() => null);
            if (!model || this.disposed) return;
            const built = wildFlowerParts(model, mine[0].floating);
            if (!built) return;
            const draws = built.parts.map((part, i) => {
                const mesh = instanced(part.geometry, wildFlowerMaterial(part.source, this.uniforms), mine.length, false, true);
                mesh.name = `camp-3d-wild-flower:${kind}:${part.petals ? 'petals' : `part-${i}`}`;
                this.group.add(mesh);
                return { mesh, petals: part.petals };
            });
            this.kinds.set(kind, { model, draws, triangles: built.triangles, count: 0 });
            this.write();
        })).then(() => undefined);
    }

    get meshes(): readonly THREE.Mesh[] {
        return [...this.kinds.values()].flatMap(kind => kind.draws.map(draw => draw.mesh));
    }

    get count(): number {
        return this.drawn;
    }

    get triangles(): number {
        return this.drawnTriangles;
    }

    modelObjects(): readonly THREE.Object3D[] {
        return [...this.kinds.values()].map(kind => kind.model);
    }

    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void {
        this.settings = settings;
        this.write();
    }

    setKeepOut(circles: readonly FoliageKeepOut[]): void {
        const same = circles.length === this.keepOut.length
            && circles.every((c, i) => c.x === this.keepOut[i].x && c.z === this.keepOut[i].z && c.r === this.keepOut[i].r);
        if (same) return;
        this.keepOut = [...circles];
        this.write();
    }

    dispose(): void {
        this.disposed = true;
        this.group.removeFromParent();
        for (const kind of this.kinds.values()) {
            for (const { mesh } of kind.draws) {
                mesh.geometry.dispose();
                (mesh.material as THREE.Material).dispose();
                mesh.dispose();
            }
        }
        this.kinds.clear();
    }

    /**
     * Fill every kind's draws: the drifts the setting keeps (`keptAtShare`
     * of its density, none below `fromDensity`), each whole, its plants clear
     * of the keep-out circles, and no drift past the setting's triangles
     * (`triangleBudget` × its density, counted off the models that landed).
     */
    private write(): void {
        for (const kind of this.kinds.values()) kind.count = 0;
        const settings = this.settings;
        const density = settings && campWildFlowersShown(settings) ? settings.foliageDensity : 0;
        const cap = CAMP_3D.wildFlowers.triangleBudget * density;
        let plants = 0;
        let triangles = 0;
        this.drifts.forEach((drift, d) => {
            if (density <= 0 || !keptAtShare(d, density)) return;
            const standing = drift.filter(({ plant }) => this.kinds.has(plant.species) && this.clearOf(plant));
            const cost = standing.reduce((sum, { plant }) => sum + this.kinds.get(plant.species)!.triangles, 0);
            if (!standing.length || triangles + cost > cap) return;
            triangles += cost;
            plants += standing.length;
            for (const { plant, matrix } of standing) {
                const kind = this.kinds.get(plant.species)!;
                for (const { mesh, petals } of kind.draws) {
                    mesh.setMatrixAt(kind.count, matrix);
                    mesh.setColorAt(kind.count, petals ? plant.petals : this.stemColour.setScalar(plant.stem));
                }
                kind.count++;
            }
        });
        for (const kind of this.kinds.values()) for (const { mesh } of kind.draws) show(mesh, kind.count);
        this.drawn = plants;
        this.drawnTriangles = triangles;
    }

    private clearOf(plant: WildFlowerPlant): boolean {
        return this.keepOut.every(c => Math.hypot(plant.x - c.x, plant.z - c.z) >= c.r);
    }
}
