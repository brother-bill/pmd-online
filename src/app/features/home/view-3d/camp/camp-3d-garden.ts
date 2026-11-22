import * as THREE from 'three';

import type { PlotFacts, PlotGardenFrame, PlotPoint } from '../../services/camp-3d-walk.service';
import { CAMP_3D } from '../../config/camp-3d.config';
import { WATERING, wateredSparklePhaseMs } from '../../lib/watering';
import { cropOf } from '../../../../shared/config/crops.config';
import { flowerSpeciesOf } from '../../../../shared/config/flower-genetics';
import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { flowerLook } from '../../../../shared/lib/garden/garden';
import { footprintSize, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import {
    ParticleFlipbook,
    type ParticleFlipbookSheet,
    type ParticleFlipbookSpot,
} from '../../../../shared/lib/three/particle-flipbook';
import type { Home3dDefLookup } from '../home/home-3d-layout';
import { CAMP_GROUND_NOISE_GLSL } from './camp-3d-ground';
import type { CampHeightfield } from './camp-heightfield';

/**
 * The camp's garden, live (F3 Garden panel, owner request 2026-11-04: "how
 * can I test planting, watering … in 3D?"). Two jobs, both off the plot's
 * own frame (`PlotFrame.garden`), never a second simulation:
 *
 *  1. **Restage.** `PlotFacts.yard` is read once per staging, so a bed
 *     planted, watered, grown or bred under an open view used to wait for
 *     the view to reopen. `sync` compares the frame's yard (by identity:
 *     the editor store replaces the room on every write) and the garden's
 *     day with what was last drawn, and hands back the facts to restage the
 *     props from when either moved. The props rebuild only the pieces that
 *     changed (`Camp3dProps.restage`, doc 77 §2.2, A3), each flower at its
 *     stage exactly as they always have (`flowerLook`, the stage's model slot).
 *  2. **The watered look** (owner #4607: "cant tell if a plant is watered
 *     or not"). A bed that drank on the garden's day, at any stage
 *     (`FlowerLook.damp`), wears darker, wet soil (`CAMP_3D.bedSoil`'s wet
 *     colours) and a gentle sparkle loops over it (`WATERING.sparkleParticle`,
 *     the 2D bed's own sheet, through ONE `ParticleFlipbook` for every bed).
 *     Under Reduce Motion there is no sparkle, and the wet soil alone says it.
 *     A watered bloom (the one that breeds tonight) is sparkle plus bloom.
 *  3. **The radiant ring** (garden v2, doc 31 §2.4). A radiant flower
 *     (`FlowerLook.radiant`) gets a gold ring around its feet, whatever the
 *     day. It is a still shape as well as a colour, never the sparkle.
 *  4. **The soil.** Every flower and crop bed stands on tilled soil, its
 *     footprint (`CAMP_3D.bedSoil`): furrowed, grained, soft at the edge,
 *     lit and shadowed as the ground is, one instanced draw under the rings
 *     (and under the contact shadows). A bed with no state yet is still a
 *     bed, so it has soil too.
 */

/** One watered bed's sparkle, camp world units: its centre over the bed's footprint centre, and its loop's phase. */
export interface Camp3dSparkleSpot extends ParticleFlipbookSpot {
    readonly instanceId: string;
}

/** One radiant ring, camp world units: the bed's footprint centre on the ground. */
export interface Camp3dRadiantMark {
    readonly instanceId: string;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** Outer diameter, world units. */
    readonly size: number;
}

/** One bed's tilled soil, camp world units: its footprint centred on the ground. */
export interface Camp3dBedSoil {
    readonly instanceId: string;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** The footprint across (x) and deep (z), world units. */
    readonly w: number;
    readonly d: number;
    /** A crop bed (darker, field soil), not a flower bed. */
    readonly crop: boolean;
    /** Watered on the garden's day: the wet colour of its kind. */
    readonly wet: boolean;
}

/**
 * Where the sparkle's sheet comes from: the 2D particle manifest's row for a
 * short key (`ParticleLoaderService.sheet`) and its picture through the
 * view's textures (`particleSheetPath`). Absent, or null for the key, no
 * sparkle plays and nothing is raised; the wet soil still shows.
 */
export interface Camp3dSparkleSource {
    readonly sheet: (shortKey: string) => ParticleFlipbookSheet | null;
    readonly texture: (sheet: ParticleFlipbookSheet) => Promise<THREE.Texture>;
}

/**
 * Where a yard pixel lands on the ground the marks lie on: the camp's
 * heightfield, or the home room's flat floor (`home3dGardenGround`), which
 * draws the same marks under an indoor bed and in the editor's yard box.
 */
export type Camp3dGardenGround = Pick<CampHeightfield, 'toWorld' | 'worldPerPx'>;

/** The radiant ring's gold, and how much wider than one cell it is. */
const RADIANT_COLOUR = 0xffd76b;
const RADIANT_SCALE = 1.3;

/** Over the contact shadows (`CAMP_3D.view.shadowLift`), so a ring is never under its own blob. */
const RING_LIFT = CAMP_3D.view.shadowLift * 2;
/** Under the contact shadows, over the ground (with a polygon offset besides): a blob lies on the soil. */
const SOIL_LIFT = CAMP_3D.view.shadowLift * 0.5;

/**
 * Every flower and crop bed in `yard`, as its soil on the camp (THREE-free):
 * the footprint as the 2D yard holds it (`footprintSize`), centred on it,
 * wet where the bed drank on `day` (none without a day: damp is "watered on
 * the garden's day").
 */
export function camp3dBedSoil(
    yard: RoomLayout | null,
    origin: PlotPoint,
    field: Camp3dGardenGround,
    day: string | null | undefined,
    defs: Home3dDefLookup = getFurnitureDef,
): Camp3dBedSoil[] {
    if (!yard) return [];
    const out: Camp3dBedSoil[] = [];
    for (const item of yard.placed) {
        const crop = cropOf(item.furnitureId) !== undefined;
        if (!crop && !flowerSpeciesOf(item.furnitureId)) continue;
        const def = defs(item.furnitureId);
        if (!def) continue;
        const footprint = footprintSize(def, item);
        const at = field.toWorld(origin.x + (item.x + footprint.w / 2) * CELL_PX, origin.y + (item.y + footprint.h / 2) * CELL_PX);
        const perCell = CELL_PX * field.worldPerPx;
        const wet = !!day && flowerLook(item, day)?.damp === true;
        out.push({ instanceId: item.instanceId, x: at.x, y: at.y + SOIL_LIFT, z: at.z, w: footprint.w * perCell, d: footprint.h * perCell, crop, wet });
    }
    return out;
}

/**
 * The soil's Lambert patch: furrows across the patch's depth, `CAMP_3D.bedSoil.furrows`
 * to a cell, a grain, and an alpha that softens to nothing over the edge band,
 * wandering by the same grain. Sizes come off the instance's own matrix.
 */
function soilMaterial(cellWorld: number): THREE.MeshLambertMaterial {
    const { furrows, edge, opacity } = CAMP_3D.bedSoil;
    const material = new THREE.MeshLambertMaterial({
        color: 0xffffff,
        transparent: true,
        opacity,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
    });
    const uniforms = {
        uSoilFurrows: { value: furrows / cellWorld },
        uSoilEdge: { value: edge },
    };
    material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
varying vec2 vSoilLocal;
varying vec2 vSoilSize;
varying vec2 vSoilWorld;`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
vSoilSize = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[2].xyz));
vSoilWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xz;
#else
vSoilSize = vec2(1.0);
vSoilWorld = (modelMatrix * vec4(transformed, 1.0)).xz;
#endif
vSoilLocal = uv * vSoilSize;`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
varying vec2 vSoilLocal;
varying vec2 vSoilSize;
varying vec2 vSoilWorld;
uniform float uSoilFurrows;
uniform float uSoilEdge;
${CAMP_GROUND_NOISE_GLSL}`)
            .replace('#include <color_fragment>', `#include <color_fragment>
float soilN = campGroundNoise(vSoilWorld * 6.0);
float soilBand = uSoilEdge * 0.5 * min(vSoilSize.x, vSoilSize.y);
vec2 soilIn = min(vSoilLocal, vSoilSize - vSoilLocal);
float soilEdge = smoothstep(0.0, soilBand, min(soilIn.x, soilIn.y) + (soilN - 0.5) * soilBand * 0.8);
float soilFurrow = 0.5 + 0.5 * cos(vSoilLocal.y * uSoilFurrows * 6.2831853);
diffuseColor.rgb *= 0.8 + 0.2 * soilFurrow + (soilN - 0.5) * 0.18;
diffuseColor.a *= soilEdge;`);
    };
    material.customProgramCacheKey = () => 'camp-bed-soil';
    return material;
}

/** One loop of a sparkle sheet, ms, at `WATERING.sparkleFps`. */
export function wateredSparkleLoopMs(sheet: Pick<ParticleFlipbookSheet, 'frames_per_row'> | null): number {
    return sheet ? (Math.max(1, Math.floor(sheet.frames_per_row)) * 1000) / WATERING.sparkleFps : 1000;
}

/**
 * Every bed in `soil` that drank today, as its sparkle (THREE-free): the
 * quad's centre `WATERING.sparkleRisePx` over the bed's footprint centre, at
 * the ground's own scale, started out of step by its id
 * (`wateredSparklePhaseMs`) so a row of beds never twinkles as one.
 */
export function camp3dSparkleSpots(
    soil: readonly Camp3dBedSoil[],
    worldPerPx: number,
    loopMs: number,
): Camp3dSparkleSpot[] {
    const rise = WATERING.sparkleRisePx * worldPerPx;
    return soil
        .filter(bed => bed.wet)
        .map(bed => ({
            instanceId: bed.instanceId,
            x: bed.x,
            y: bed.y - SOIL_LIFT + rise,
            z: bed.z,
            startedMs: -wateredSparklePhaseMs(bed.instanceId, loopMs),
        }));
}

/**
 * Every radiant flower in `yard`, as a ring on the camp (THREE-free). No day
 * is needed: radiant is in the genes, not in today's water.
 */
export function camp3dRadiantMarks(
    yard: RoomLayout | null,
    origin: PlotPoint,
    field: Camp3dGardenGround,
    defs: Home3dDefLookup = getFurnitureDef,
): Camp3dRadiantMark[] {
    if (!yard) return [];
    const out: Camp3dRadiantMark[] = [];
    for (const item of yard.placed) {
        const look = flowerLook(item);
        const def = look?.radiant ? defs(item.furnitureId) : undefined;
        if (!look || !def) continue;
        const footprint = footprintSize(def, item);
        const at = field.toWorld(origin.x + (item.x + footprint.w / 2) * CELL_PX, origin.y + (item.y + footprint.h / 2) * CELL_PX);
        const px = Math.min(footprint.w * CELL_PX, CELL_PX) * RADIANT_SCALE;
        out.push({ instanceId: item.instanceId, x: at.x, y: at.y + RING_LIFT, z: at.z, size: px * field.worldPerPx });
    }
    return out;
}

/** What `sync` hands back: the facts to rebuild the props from, and the day their flowers wear. */
export interface Camp3dGardenRestage {
    readonly facts: PlotFacts;
    readonly gardenDay: string | undefined;
}

/**
 * The garden's marks on the ground: each bed's tilled soil (wet where it
 * drank today) and each radiant ring, one instanced draw a kind, and every
 * watered bed's sparkle, one flipbook draw. The geometries and materials are
 * made once and kept across redraws; a redraw replaces only the instance
 * buffers and the sparkle's spots. The camp's garden owns one
 * (`Camp3dGarden`), and so does the home room (`Home3dRoom.syncGarden`).
 */
export class Camp3dGardenMarks {
    readonly group = new THREE.Group();
    private soil: THREE.InstancedMesh | null = null;
    private readonly soilGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    private readonly soilMaterial: THREE.MeshLambertMaterial;
    private rings: THREE.InstancedMesh | null = null;
    private readonly ringGeometry = new THREE.RingGeometry(0.38, 0.5, 24).rotateX(-Math.PI / 2);
    private readonly ringMaterial = new THREE.MeshBasicMaterial({
        color: RADIANT_COLOUR,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
    });
    /** World units a sheet px: one cell is `CELL_PX` of them, as in 2D. */
    private readonly worldPerPx: number;
    /** The beds that drank today, as last drawn. */
    private wetBeds = 0;
    /** The watered beds' sparkles as last drawn, before Reduce Motion takes them off. */
    private sparkles: Camp3dSparkleSpot[] = [];
    private reducedMotion = false;
    /** The sparkle's sheet, once the manifest has it, and its flipbook once the picture is in (null until then, or for good on a failed one). */
    private sparkleBook: { readonly sheet: ParticleFlipbookSheet; flipbook: ParticleFlipbook | null } | null = null;
    private disposed = false;

    /**
     * `cellWorld`: one placement cell, world units (the soil's furrows are
     * counted a cell, and the sparkle is sized off it). `sparkle`: where its
     * sheet comes from; absent, no sparkle ever plays.
     */
    constructor(cellWorld: number, private readonly sparkle?: Camp3dSparkleSource) {
        this.soilMaterial = soilMaterial(cellWorld);
        this.worldPerPx = cellWorld / CELL_PX;
    }

    /** The beds that drank today (each wears the wet soil), for a spec and the probe. */
    markCount(): number {
        return this.wetBeds;
    }

    /** The sparkles handed to the flipbook now: one a watered bed, none under Reduce Motion. For a spec and the probe. */
    sparkleCount(): number {
        return this.reducedMotion ? 0 : this.sparkles.length;
    }

    /** How many sparkles drew on the last `step` (0 until the sheet's picture is in). */
    sparklesDrawn(): number {
        return this.sparkleBook?.flipbook?.playing ?? 0;
    }

    /** The beds standing on soil now, for a spec and the probe. */
    soilCount(): number {
        return this.soil?.count ?? 0;
    }

    /** The radiant rings standing now, for a spec and the probe. */
    ringCount(): number {
        return this.rings?.count ?? 0;
    }

    /**
     * Draw exactly the garden of `yard` on `ground` as of `day`: every bed's
     * soil, wet where it drank (`camp3dBedSoil`, none wet without a day),
     * every watered bed's sparkle (`camp3dSparkleSpots`) and every radiant
     * ring (`camp3dRadiantMarks`).
     */
    draw(
        yard: RoomLayout | null,
        origin: PlotPoint,
        ground: Camp3dGardenGround,
        day: string | null | undefined,
        defs: Home3dDefLookup = getFurnitureDef,
    ): void {
        if (this.disposed) return;
        this.clear();
        const soil = camp3dBedSoil(yard, origin, ground, day, defs);
        this.drawSoil(soil);
        this.drawRings(camp3dRadiantMarks(yard, origin, ground, defs));
        this.wetBeds = soil.filter(bed => bed.wet).length;
        if (this.wetBeds > 0) this.ensureSparkle();
        this.sparkles = camp3dSparkleSpots(soil, this.worldPerPx, wateredSparkleLoopMs(this.sparkleBook?.sheet ?? null));
        this.handOutSparkles();
    }

    /** Reduce Motion, live: on, no sparkle plays (the wet soil stays); off, they play again. */
    setReducedMotion(on: boolean): void {
        if (on === this.reducedMotion) return;
        this.reducedMotion = on;
        this.handOutSparkles();
    }

    /** Lay the sparkles' frames at `nowMs` (the view's frame clock), tinted by the view's light. Nothing drawn with none. */
    step(nowMs: number, tint?: THREE.ColorRepresentation): void {
        const flipbook = this.sparkleBook?.flipbook;
        if (this.disposed || !flipbook) return;
        if (tint !== undefined) flipbook.setTint(tint);
        flipbook.step(nowMs);
    }

    dispose(): void {
        if (this.disposed) return;
        this.clear();
        this.disposed = true;
        this.sparkleBook?.flipbook?.dispose();
        this.sparkleBook = null;
        this.sparkles = [];
        this.ringGeometry.dispose();
        this.ringMaterial.dispose();
        this.soilGeometry.dispose();
        this.soilMaterial.dispose();
    }

    /**
     * The sparkle's book, asked of the manifest the first time a bed is wet
     * and the manifest has the sheet, and its picture fetched then; asked
     * again at the next draw while the manifest has none.
     */
    private ensureSparkle(): void {
        if (this.sparkleBook || !this.sparkle) return;
        const sheet = this.sparkle.sheet(WATERING.sparkleParticle);
        if (!sheet) return;
        const book: { readonly sheet: ParticleFlipbookSheet; flipbook: ParticleFlipbook | null } = { sheet, flipbook: null };
        this.sparkleBook = book;
        void this.sparkle.texture(sheet).then(
            texture => {
                if (this.disposed || this.sparkleBook !== book) return;
                book.flipbook = new ParticleFlipbook(sheet, texture, {
                    name: 'camp-3d-sparkle',
                    worldPerPx: this.worldPerPx * WATERING.sparkleScale,
                    loop: true,
                    opacity: WATERING.sparkleAlpha,
                    fps: WATERING.sparkleFps,
                });
                // Over the soil and the rings, as 2D draws it over the bed.
                book.flipbook.mesh.renderOrder = 3;
                this.group.add(book.flipbook.mesh);
                this.handOutSparkles();
            },
            () => undefined,
        );
    }

    /** Hand the flipbook today's sparkles, or none under Reduce Motion. */
    private handOutSparkles(): void {
        this.sparkleBook?.flipbook?.setSpots(this.reducedMotion ? [] : this.sparkles);
    }

    private drawSoil(beds: readonly Camp3dBedSoil[]): void {
        if (beds.length === 0) return;
        const mesh = new THREE.InstancedMesh(this.soilGeometry, this.soilMaterial, beds.length);
        mesh.name = 'camp-3d-soil';
        // Before the contact shadows (0) and the rings (2): it lies under both.
        mesh.renderOrder = -1;
        mesh.receiveShadow = true;
        const matrix = new THREE.Matrix4();
        const position = new THREE.Vector3();
        const rotation = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        const colour = new THREE.Color();
        beds.forEach((bed, index) => {
            position.set(bed.x, bed.y, bed.z);
            scale.set(bed.w, 1, bed.d);
            mesh.setMatrixAt(index, matrix.compose(position, rotation, scale));
            mesh.setColorAt(index, colour.set(camp3dSoilColour(bed)));
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
        this.soil = mesh;
        this.group.add(mesh);
    }

    private drawRings(rings: readonly Camp3dRadiantMark[]): void {
        if (rings.length === 0) return;
        const mesh = new THREE.InstancedMesh(this.ringGeometry, this.ringMaterial, rings.length);
        mesh.name = 'camp-3d-radiant';
        mesh.renderOrder = 2;
        const matrix = new THREE.Matrix4();
        const position = new THREE.Vector3();
        const rotation = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        rings.forEach((ring, index) => {
            position.set(ring.x, ring.y, ring.z);
            scale.set(ring.size, 1, ring.size * 0.6);
            mesh.setMatrixAt(index, matrix.compose(position, rotation, scale));
        });
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        this.rings = mesh;
        this.group.add(mesh);
    }

    /** Take the soil and the rings down. The geometries and materials are shared across redraws; only the instance buffers go. */
    private clear(): void {
        for (const mesh of [this.soil, this.rings]) {
            if (!mesh) continue;
            this.group.remove(mesh);
            mesh.dispose();
        }
        this.soil = null;
        this.rings = null;
    }
}

/** A bed's soil colour: its kind's, wet or dry (`CAMP_3D.bedSoil`). */
export function camp3dSoilColour(bed: Pick<Camp3dBedSoil, 'crop' | 'wet'>): number {
    const { flower, crop, wetFlower, wetCrop } = CAMP_3D.bedSoil;
    if (bed.crop) return bed.wet ? wetCrop : crop;
    return bed.wet ? wetFlower : flower;
}

/**
 * The garden's watch and its marks. The scene adds `group` once, calls
 * `sync` with each frame's `garden`, rebuilds its props from what it
 * returns, `step`s the sparkles each draw, and disposes this with the rest.
 */
export class Camp3dGarden {
    private readonly marks: Camp3dGardenMarks;
    readonly group: THREE.Group;
    private facts: PlotFacts;
    private day: string | null;
    /**
     * The yard as the plot reports it with no yard room: the staging's own
     * empty one (a new camp's campfire stands on an empty yard grid), so a
     * frame's `null` reads as that and not as a change.
     */
    private readonly emptyYard: RoomLayout | null;

    constructor(
        facts: PlotFacts,
        private readonly field: CampHeightfield,
        gardenDay: string | undefined,
        private readonly defs: Home3dDefLookup = getFurnitureDef,
        sparkle?: Camp3dSparkleSource,
    ) {
        this.marks = new Camp3dGardenMarks(CELL_PX * field.worldPerPx, sparkle);
        this.group = this.marks.group;
        this.group.name = 'camp-3d-garden';
        this.facts = facts;
        this.day = gardenDay ?? null;
        this.emptyYard = facts.yard && facts.yard.placed.length === 0 ? facts.yard : null;
        this.drawMarks();
    }

    /** The beds that drank today (each wears the wet soil), for a spec and the probe. */
    markCount(): number {
        return this.marks.markCount();
    }

    /** The watered beds' sparkles handed out now (none under Reduce Motion), for a spec and the probe. */
    sparkleCount(): number {
        return this.marks.sparkleCount();
    }

    /** How many sparkles drew on the last `step`. */
    sparklesDrawn(): number {
        return this.marks.sparklesDrawn();
    }

    /** Reduce Motion, live: no sparkle while it is on; the wet soil stays. */
    setReducedMotion(on: boolean): void {
        this.marks.setReducedMotion(on);
    }

    /** Lay the sparkles' frames at `nowMs`, tinted by the camp's light. */
    step(nowMs: number, tint?: THREE.ColorRepresentation): void {
        this.marks.step(nowMs, tint);
    }

    /** The beds standing on soil now, for a spec and the probe. */
    soilCount(): number {
        return this.marks.soilCount();
    }

    /** The radiant rings standing now, for a spec and the probe. */
    ringCount(): number {
        return this.marks.ringCount();
    }

    /**
     * The frame's garden. Null when nothing moved; otherwise the new facts
     * (the staging's, with this yard) and day, after the marks are redrawn.
     * A frame with no garden, or no day yet, keeps what was drawn.
     */
    sync(garden: PlotGardenFrame | undefined): Camp3dGardenRestage | null {
        if (!garden) return null;
        const yard = garden.yard ?? this.emptyYard;
        const day = garden.day ?? this.day;
        if (yard === this.facts.yard && day === this.day) return null;
        this.facts = { ...this.facts, yard };
        this.day = day;
        this.drawMarks();
        return { facts: this.facts, gardenDay: day ?? undefined };
    }

    dispose(): void {
        this.marks.dispose();
    }

    private drawMarks(): void {
        this.marks.draw(this.facts.yard, this.facts.yardOrigin, this.field, this.day, this.defs);
    }
}
