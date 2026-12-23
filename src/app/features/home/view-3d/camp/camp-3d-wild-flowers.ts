import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { CAMP_3D } from '../../config/camp-3d.config';
import type { CampBiomeBlades, CampBiomeHedge, CampBiomeWildFlower, CampBiomeWildFlowers } from '../../config/camp-biome.config';
import type { PlotFacts } from '../../services/plot-scene-source';
import { FLOWER_COLOUR_TINT, type FlowerColour, type FlowerSpecies } from '../../../../shared/config/flower-genetics';
import { flowerModelId } from '../../../../shared/config/model-registry';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { FLOWER_PETALS_MATERIAL } from './camp-3d-flower';
import { HEDGE_DEPTH, SHRUB_REACH } from './camp-3d-foliage-geometry';
import { clearOfKeepOut, compose, instanced, show } from './camp-3d-foliage';
import type { FoliageKeepOut } from './camp-3d-foliage-ground';
import { grassGround } from './camp-3d-grass';
import { hedgeSpecimens } from './camp-3d-hedge';
import { lawnNoiseAt, lawnPatch, lawnTopAt } from './camp-3d-lawn-height';
import { stylize, type FoliageUniforms } from './camp-3d-materials';
import { campWildFlowersShown, type CampWildFlowerDraws } from './camp-3d-wild-flower-host';
import type { CampWorld, WorldRect } from './camp-world';

/**
 * The camp's wild flowers (owner 2026-11-23: "we have so many kinds of
 * flowers with 3d models, surely we can have better foliage to go along with
 * our grass"): the flower beds' own bloom models (`flower_<species>_bloom`,
 * Tripo 2026-11-18), a few single plants a camp scattered by the camp's
 * seed and drawn instanced (owner 2026-11-23: the drifts of PR 1778 and
 * PR 1782 "look very ugly and out of place, those types of flowers need to
 * be planted or should be sparse"; the planted beds are `camp-3d-garden.ts`'s). `CAMP_3D.wildFlowers` holds the numbers and its
 * comment the rules; a biome row (`CampBiome.cover.wildFlowers`) the kinds.
 *
 * - **Scatter** (`scatterWildFlowers`): pure, seeded from the camp
 *   (`camp-3d-wild-flowers:<terrain>`), never the gameplay RNG or the
 *   forest's own stream, so the trees, bushes, ferns and rocks stand where
 *   they did. Each plant alone on the open lawn, `spacing` from any other,
 *   off every keep-out, sign, hedge and walk-up point, its bloom over the
 *   lawn where it stands; a water kind's one or two in the shallows of the
 *   camp's water.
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

/**
 * Where no wild flower stands (operator review, 2026-11-23: bellflowers
 * stood on the plot-sale signs and on the road sign by the walker's
 * arrival): a circle of `CAMP_3D.wildFlowers.stationClear` round every walk-up
 * and arrival point of the map (`PlotFacts.stations`), the road sign and
 * Sudowoodo's stand, and round each way off's
 * trigger that far past its corners; and `hedgeClear` past the reach of
 * a hedge row's whole depth (`cover.hedges`, the Garden's: `HEDGE_DEPTH`
 * off its line, which every plant of `hedgePlants` stands inside) and each
 * specimen shrub's reach in the meadows behind them, so a
 * bed's singles stand beside a hedge or a shrub, never in it. World units; `worldPerPx`
 * the field's.
 */
export function campFlowerKeepOut(
    facts: Pick<PlotFacts, 'stations' | 'sign' | 'wares' | 'exits'>,
    worldPerPx: number,
    hedges: readonly CampBiomeHedge[] = [],
): FoliageKeepOut[] {
    const r = CAMP_3D.wildFlowers.stationClear;
    const points = [...(facts.stations ?? []), ...(facts.sign ? [facts.sign] : []), ...(facts.wares ? [facts.wares] : [])];
    const out: FoliageKeepOut[] = points.map(point => ({ x: point.x * worldPerPx, z: point.y * worldPerPx, r }));
    for (const { trigger } of facts.exits ?? []) {
        const half = Math.hypot(trigger.w, trigger.h) / 2;
        out.push({ x: (trigger.x + trigger.w / 2) * worldPerPx, z: (trigger.y + trigger.h / 2) * worldPerPx, r: half * worldPerPx + r });
    }
    // Each row's whole depth (`HEDGE_DEPTH`), as circles along its line half that depth apart.
    for (const { points, scale } of hedges) {
        const depth = HEDGE_DEPTH * scale;
        for (let i = 1; i < points.length; i++) {
            const [ax, az] = points[i - 1];
            const [bx, bz] = points[i];
            const n = Math.max(1, Math.ceil((Math.hypot(bx - ax, bz - az) * worldPerPx) / (depth / 2)));
            for (let k = 0; k <= n; k++) {
                out.push({ x: (ax + ((bx - ax) * k) / n) * worldPerPx, z: (az + ((bz - az) * k) / n) * worldPerPx, r: depth * 1.1 + CAMP_3D.wildFlowers.hedgeClear });
            }
        }
    }
    for (const { x, z, s, kind } of hedgeSpecimens(hedges, worldPerPx)) {
        out.push({ x, z, r: SHRUB_REACH[kind] * s + CAMP_3D.wildFlowers.hedgeClear });
    }
    return out;
}

/** One plant as scattered. */
export interface WildFlowerPlant {
    readonly species: FlowerSpecies;
    /** Its place in the scatter, which is the order the triangle cap reads them in. */
    readonly order: number;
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

/**
 * The kinds of `n` singles, in order: every kind once first (in the row's
 * order, so a camp with as many singles as kinds shows them all), then by
 * weight (a smooth weighted round robin: each pick goes to the kind
 * furthest behind its share). Deterministic and draws nothing.
 */
export function singleKinds(kinds: readonly CampBiomeWildFlower[], n: number): CampBiomeWildFlower[] {
    const out = kinds.slice(0, n);
    const total = kinds.reduce((sum, kind) => sum + kind.weight, 0);
    const credit = kinds.map(() => 0);
    while (out.length < n && kinds.length) {
        let best = 0;
        for (let k = 0; k < kinds.length; k++) {
            credit[k] += kinds[k].weight;
            if (credit[k] > credit[best]) best = k;
        }
        credit[best] -= total;
        out.push(kinds[best]);
    }
    return out;
}

/** What a camp's scatter reads besides its world and its kinds. */
export interface WildFlowerScatter {
    /** The camp's seed: its terrain id, as the grass's. */
    readonly seed: string;
    /** Ground nothing grows on (`campCoverKeepOut`: the yard's grid, the ways off, the stall). */
    readonly keepOut?: readonly WorldRect[];
    /** Circles no flower stands in (`campFlowerKeepOut`: the walk-up and arrival points and the signs). */
    readonly clear?: readonly FoliageKeepOut[];
    /** Multiplies the singles of each group (a spec builds a sliver); absent, 1. */
    readonly detail?: number;
    /** The camp's blade lawn (`CampBiome.grass.blades`), which every bloom clears; absent, a camp with no blades. */
    readonly lawn?: CampBiomeBlades;
}

/**
 * Every wild flower a camp grows: a few SINGLE plants
 * (owner 2026-11-23: the drifts "look very ugly and out of place, those
 * types of flowers need to be planted or should be sparse"). The meadow's
 * singles first, then the shore's, then the water's, each plant standing
 * alone, at least `spacing` from every other. Deterministic: the same camp,
 * keep-outs and detail grow the same flowers every build.
 */
export function scatterWildFlowers(world: CampWorld, flowers: CampBiomeWildFlowers, scatter: WildFlowerScatter): WildFlowerPlant[] {
    const config = { ...CAMP_3D.wildFlowers, ...flowers.scatter };
    const { keepOut = [], clear = [], detail = 1, lawn } = scatter;
    const rng = mulberry32(hashString(`camp-3d-wild-flowers:${scatter.seed}`));
    const out: WildFlowerPlant[] = [];
    const clearOfCircles = (x: number, z: number) => clear.every(c => Math.hypot(x - c.x, z - c.z) >= c.r);
    const alone = (x: number, z: number) => out.every(plant => Math.hypot(plant.x - x, plant.z - z) >= config.spacing);

    /** One plant of `kind` at (x, z). */
    const plant = (kind: CampBiomeWildFlower, x: number, z: number, y: number, floating: boolean): void => {
        const colour = kind.colours[Math.floor(rng() * kind.colours.length)];
        const turn = rng() * TAU;
        const range = floating ? config.floatWidth : config.height;
        const rolled = range.min + rng() * range.spread;
        // A meadow bloom clears the lawn where it stands, however tall that grows there.
        const size = floating || !lawn ? rolled : Math.max(rolled, lawnTopAt(world.centre, x, z, lawn) + config.clearance);
        const petals = new THREE.Color(FLOWER_COLOUR_TINT[colour])
            .offsetHSL((rng() - 0.5) * config.jitter.hue, 0, 0)
            .multiplyScalar(1 + (rng() - 0.5) * config.jitter.light);
        const stem = 1 + (rng() - 0.5) * config.jitter.stem;
        out.push({ species: kind.species, order: out.length, x, y, z, turn, size, floating, colour, petals, stem });
    };

    /** Up to `n` singles of `kinds`, each at a spot `spot` rolls where `ok` holds, alone; `tries` rolls a single. */
    const singles = (
        kinds: readonly CampBiomeWildFlower[], n: number, tries: number,
        spot: () => [number, number], ok: (x: number, z: number) => boolean, footAt: (x: number, z: number) => number, floating: boolean,
    ): void => {
        const order = singleKinds(kinds, n);
        for (let i = 0, made = 0; i < n * tries && made < order.length; i++) {
            const [x, z] = spot();
            if (!ok(x, z) || !alone(x, z)) continue;
            plant(order[made++], x, z, footAt(x, z), floating);
        }
    };
    const count = (n: number) => (n > 0 ? Math.max(1, Math.round(n * detail)) : 0);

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
        const spot = (): [number, number] => {
            if (areas) {
                // A bed by its area.
                let pick = rng() * areaTotal;
                const r = areas.find(area => (pick -= (area.x1 - area.x0) * (area.z1 - area.z0)) <= 0) ?? areas[areas.length - 1];
                return [r.x0 + rng() * (r.x1 - r.x0), r.z0 + rng() * (r.z1 - r.z0)];
            }
            // Most in the camp, the rest in the lawn round it.
            const off = rng() < config.inCamp ? 0 : config.offEdge;
            return [camp.x0 - off + rng() * (camp.x1 - camp.x0 + 2 * off), camp.z0 - off + rng() * (camp.z1 - camp.z0 + 2 * off)];
        };
        singles(flowers.meadow, count(config.singles), 200, spot, meadow, footAt, false);
    }

    const shore = flowers.shore ?? [];
    if (shore.length && world.waters.length) {
        const reach = config.shoreWithin;
        const wet = (x: number, z: number): boolean => world.waters.some(({ rect, waterY }) =>
            x >= rect.x && x <= rect.x + rect.w && z >= rect.z && z <= rect.z + rect.h && world.heightAt(x, z) < waterY);
        // Dry lawn with water a step or two off: eight ways, at half the reach and the whole.
        const atWater = (x: number, z: number): boolean => {
            for (let k = 0; k < 8; k++) {
                const a = (k / 8) * TAU;
                for (const d of [reach / 2, reach]) if (wet(x + Math.cos(a) * d, z + Math.sin(a) * d)) return true;
            }
            return false;
        };
        const spot = (): [number, number] => {
            const { rect } = world.waters[Math.floor(rng() * world.waters.length)];
            return [rect.x - reach + rng() * (rect.w + 2 * reach), rect.z - reach + rng() * (rect.h + 2 * reach)];
        };
        singles(shore, count(config.shoreSingles), 400, spot, (x, z) => lawnOk(x, z) && atWater(x, z), footAt, false);
    }

    if (flowers.water.length && world.waters.length) {
        // The shallows of any of the camp's water: never the dry bank, never the deep.
        const bodyAt = (x: number, z: number) => world.waters.find(({ rect }) => x >= rect.x && x <= rect.x + rect.w && z >= rect.z && z <= rect.z + rect.h);
        const shallows = (x: number, z: number): boolean => {
            const body = bodyAt(x, z);
            if (!body) return false;
            const depth = body.waterY - world.heightAt(x, z);
            return depth >= config.depth.min && depth <= config.depth.max && clearOfKeepOut(keepOut, x, z) && clearOfCircles(x, z);
        };
        const spot = (): [number, number] => {
            const { rect } = world.waters[Math.floor(rng() * world.waters.length)];
            return [rect.x + rng() * rect.w, rect.z + rng() * rect.h];
        };
        singles(flowers.water, count(config.waterSingles), 400, spot, shallows, (x, z) => bodyAt(x, z)!.waterY + FLOAT_LIFT, true);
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
    /** The plants in scatter order, each with its instance matrix. */
    private readonly plants: readonly { readonly plant: WildFlowerPlant; readonly matrix: THREE.Matrix4 }[];
    private settings: Pick<GraphicsSettings, 'foliageDensity'> | null = null;
    private keepOut: readonly FoliageKeepOut[] = [];
    private drawn = 0;
    private drawnTriangles = 0;
    private disposed = false;
    private readonly stemColour = new THREE.Color();

    constructor(plants: readonly WildFlowerPlant[], private readonly uniforms: FoliageUniforms, load: WildFlowerModelSource) {
        this.group.name = 'camp-3d-wild-flower-draws';
        this.plants = [...plants]
            .sort((a, b) => a.order - b.order)
            .map(plant => ({ plant, matrix: compose(plant.x, plant.y, plant.z, plant.turn, plant.size) }));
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
     * Fill every kind's draws: every single, from `fromDensity` of foliage
     * density up (none below), each clear of the keep-out circles, and no
     * plant past `triangleBudget` (counted off the models that landed). A
     * few singles are never thinned by density: a camp's one plant of a
     * kind would go first, and the plants are too few to save anything.
     */
    private write(): void {
        for (const kind of this.kinds.values()) kind.count = 0;
        const settings = this.settings;
        const cap = settings && campWildFlowersShown(settings) ? CAMP_3D.wildFlowers.triangleBudget : 0;
        let plants = 0;
        let triangles = 0;
        for (const { plant, matrix } of this.plants) {
            const kind = this.kinds.get(plant.species);
            if (!kind || !this.clearOf(plant) || triangles + kind.triangles > cap) continue;
            triangles += kind.triangles;
            plants++;
            for (const { mesh, petals } of kind.draws) {
                mesh.setMatrixAt(kind.count, matrix);
                mesh.setColorAt(kind.count, petals ? plant.petals : this.stemColour.setScalar(plant.stem));
            }
            kind.count++;
        }
        for (const kind of this.kinds.values()) for (const { mesh } of kind.draws) show(mesh, kind.count);
        this.drawn = plants;
        this.drawnTriangles = triangles;
    }

    private clearOf(plant: WildFlowerPlant): boolean {
        return this.keepOut.every(c => Math.hypot(plant.x - c.x, plant.z - c.z) >= c.r);
    }
}
