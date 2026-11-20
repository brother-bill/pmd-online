import * as THREE from 'three';

import type { PlotFacts, PlotGardenFrame, PlotPoint } from '../../services/camp-3d-walk.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import { cropOf } from '../../../../shared/config/crops.config';
import { flowerSpeciesOf } from '../../../../shared/config/flower-genetics';
import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { flowerLook } from '../../../../shared/lib/garden/garden';
import { footprintSize, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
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
 *  2. **The damp mark.** The 2D bed's "it drank today" cue (`drawWaterMark`
 *     in `placed-props.ts`): a pale blue mark at the flower's feet, full
 *     size and brighter on a watered BLOOM (the glint: it breeds tonight),
 *     `BALANCE.flowerDampMarkScale` of that on anything younger. Here it
 *     lies on the ground at the bed's footprint, one instanced draw.
 *  3. **The radiant ring** (garden v2, doc 31 §2.4). A radiant flower
 *     (`FlowerLook.radiant`) gets a gold ring around its feet, wider than
 *     the damp mark so both read at once, whatever the day. It is a shape
 *     as well as a colour: a ring, where the damp mark is a disc.
 *  4. **The soil.** Every flower and crop bed stands on tilled soil, its
 *     footprint (`CAMP_3D.bedSoil`): furrowed, grained, soft at the edge,
 *     lit and shadowed as the ground is, one instanced draw under the damp
 *     marks and the rings (and under the contact shadows). A bed with no
 *     state yet is still a bed, so it has soil too.
 */

/** One damp mark, camp world units: the bed's footprint centre on the ground. */
export interface Camp3dDampMark {
    readonly instanceId: string;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** Diameter, world units. */
    readonly size: number;
    /** A watered bloom: the full-size, brighter mark. */
    readonly glint: boolean;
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

/** The 2D mark's colour (`drawWaterMark`'s fallback disc), and the glint's brighter one. */
const DAMP_COLOUR = 0x8fd8ff;
const GLINT_COLOUR = 0xd8f4ff;
const DAMP_OPACITY = 0.5;
/** Over the contact shadows (`CAMP_3D.view.shadowLift`), so a mark is never under its own blob. */
const DAMP_LIFT = CAMP_3D.view.shadowLift * 2;
/** Under the contact shadows, over the ground (with a polygon offset besides): a blob lies on the soil. */
const SOIL_LIFT = CAMP_3D.view.shadowLift * 0.5;

/**
 * Every flower and crop bed in `yard`, as its soil on the camp (THREE-free):
 * the footprint as the 2D yard holds it (`footprintSize`), centred on it.
 */
export function camp3dBedSoil(
    yard: RoomLayout | null,
    origin: PlotPoint,
    field: Camp3dGardenGround,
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
        out.push({ instanceId: item.instanceId, x: at.x, y: at.y + SOIL_LIFT, z: at.z, w: footprint.w * perCell, d: footprint.h * perCell, crop });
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

/**
 * Every flower in `yard` that drank on `day`, as a mark on the camp (THREE-
 * free). Sized as the 2D mark is: the footprint's width capped at one cell,
 * times `flowerDampMarkScale` unless it glints. No day, no marks: damp is
 * "watered on the garden's day", and without the day nothing is.
 */
export function camp3dDampMarks(
    yard: RoomLayout | null,
    origin: PlotPoint,
    field: Camp3dGardenGround,
    day: string | null | undefined,
    defs: Home3dDefLookup = getFurnitureDef,
): Camp3dDampMark[] {
    if (!yard || !day) return [];
    const out: Camp3dDampMark[] = [];
    for (const item of yard.placed) {
        const look = flowerLook(item, day);
        const def = look?.damp ? defs(item.furnitureId) : undefined;
        if (!look || !def) continue;
        const footprint = footprintSize(def, item);
        const at = field.toWorld(origin.x + (item.x + footprint.w / 2) * CELL_PX, origin.y + (item.y + footprint.h / 2) * CELL_PX);
        const px = Math.min(footprint.w * CELL_PX, CELL_PX) * (look.glint ? 1 : BALANCE.flowerDampMarkScale);
        out.push({ instanceId: item.instanceId, x: at.x, y: at.y + DAMP_LIFT, z: at.z, size: px * field.worldPerPx, glint: look.glint });
    }
    return out;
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
        out.push({ instanceId: item.instanceId, x: at.x, y: at.y + DAMP_LIFT, z: at.z, size: px * field.worldPerPx });
    }
    return out;
}

/** What `sync` hands back: the facts to rebuild the props from, and the day their flowers wear. */
export interface Camp3dGardenRestage {
    readonly facts: PlotFacts;
    readonly gardenDay: string | undefined;
}

/**
 * The garden's marks on the ground, one instanced draw a kind: each bed's
 * tilled soil, each damp mark (the glint brighter) and each radiant ring.
 * The geometries and materials are made once and kept across redraws; a
 * redraw replaces only the instance buffers. The camp's garden owns one
 * (`Camp3dGarden`), and so does the home room (`Home3dRoom.syncGarden`).
 */
export class Camp3dGardenMarks {
    readonly group = new THREE.Group();
    private marks: THREE.InstancedMesh | null = null;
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
    private readonly geometry = new THREE.CircleGeometry(0.5, 20).rotateX(-Math.PI / 2);
    private readonly material = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: DAMP_OPACITY,
        depthWrite: false,
    });

    /** `cellWorld`: one placement cell, world units (the soil's furrows are counted a cell). */
    constructor(cellWorld: number) {
        this.soilMaterial = soilMaterial(cellWorld);
    }

    /** The marks standing now, for a spec and the probe. */
    markCount(): number {
        return this.marks?.count ?? 0;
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
     * soil (`camp3dBedSoil`), every damp mark (`camp3dDampMarks`, none
     * without a day) and every radiant ring (`camp3dRadiantMarks`).
     */
    draw(
        yard: RoomLayout | null,
        origin: PlotPoint,
        ground: Camp3dGardenGround,
        day: string | null | undefined,
        defs: Home3dDefLookup = getFurnitureDef,
    ): void {
        this.clear();
        this.drawSoil(camp3dBedSoil(yard, origin, ground, defs));
        this.drawRings(camp3dRadiantMarks(yard, origin, ground, defs));
        this.drawDamp(camp3dDampMarks(yard, origin, ground, day, defs));
    }

    dispose(): void {
        this.clear();
        this.geometry.dispose();
        this.material.dispose();
        this.ringGeometry.dispose();
        this.ringMaterial.dispose();
        this.soilGeometry.dispose();
        this.soilMaterial.dispose();
    }

    private drawDamp(marks: readonly Camp3dDampMark[]): void {
        if (marks.length === 0) return;
        const mesh = new THREE.InstancedMesh(this.geometry, this.material, marks.length);
        mesh.name = 'camp-3d-damp';
        mesh.renderOrder = 1;
        const matrix = new THREE.Matrix4();
        const position = new THREE.Vector3();
        const rotation = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        const colour = new THREE.Color();
        marks.forEach((mark, index) => {
            position.set(mark.x, mark.y, mark.z);
            // An ellipse, as the 2D mark is: wider than it is deep.
            scale.set(mark.size, 1, mark.size * 0.6);
            mesh.setMatrixAt(index, matrix.compose(position, rotation, scale));
            mesh.setColorAt(index, colour.set(mark.glint ? GLINT_COLOUR : DAMP_COLOUR));
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
        this.marks = mesh;
        this.group.add(mesh);
    }

    private drawSoil(beds: readonly Camp3dBedSoil[]): void {
        if (beds.length === 0) return;
        const mesh = new THREE.InstancedMesh(this.soilGeometry, this.soilMaterial, beds.length);
        mesh.name = 'camp-3d-soil';
        // Before the contact shadows (0), the damp marks (1) and the rings (2): it lies under all three.
        mesh.renderOrder = -1;
        mesh.receiveShadow = true;
        const matrix = new THREE.Matrix4();
        const position = new THREE.Vector3();
        const rotation = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        const colour = new THREE.Color();
        const { flower, crop } = CAMP_3D.bedSoil;
        beds.forEach((bed, index) => {
            position.set(bed.x, bed.y, bed.z);
            scale.set(bed.w, 1, bed.d);
            mesh.setMatrixAt(index, matrix.compose(position, rotation, scale));
            mesh.setColorAt(index, colour.set(bed.crop ? crop : flower));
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

    /** Take every mark down. The geometries and materials are shared across redraws; only the instance buffers go. */
    private clear(): void {
        for (const mesh of [this.soil, this.rings, this.marks]) {
            if (!mesh) continue;
            this.group.remove(mesh);
            mesh.dispose();
        }
        this.soil = null;
        this.rings = null;
        this.marks = null;
    }
}

/**
 * The garden's watch and its damp marks. The scene adds `group` once,
 * calls `sync` with each frame's `garden`, rebuilds its props from what it
 * returns, and disposes this with the rest.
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
    ) {
        this.marks = new Camp3dGardenMarks(CELL_PX * field.worldPerPx);
        this.group = this.marks.group;
        this.group.name = 'camp-3d-garden';
        this.facts = facts;
        this.day = gardenDay ?? null;
        this.emptyYard = facts.yard && facts.yard.placed.length === 0 ? facts.yard : null;
        this.drawMarks();
    }

    /** The marks standing now, for a spec and the probe. */
    markCount(): number {
        return this.marks.markCount();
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
