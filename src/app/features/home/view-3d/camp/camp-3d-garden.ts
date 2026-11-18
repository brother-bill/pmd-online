import * as THREE from 'three';

import type { PlotFacts, PlotGardenFrame, PlotPoint } from '../../services/camp-3d-walk.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { flowerLook } from '../../../../shared/lib/garden/garden';
import { footprintSize, type RoomLayout } from '../../../../shared/lib/home-layout/placement';
import type { Home3dDefLookup } from '../home/home-3d-layout';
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
 *     day with what was last drawn, and hands back the facts to rebuild the
 *     props from when either moved. The props then draw each flower at its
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

/** The radiant ring's gold, and how much wider than one cell it is. */
const RADIANT_COLOUR = 0xffd76b;
const RADIANT_SCALE = 1.3;

/** The 2D mark's colour (`drawWaterMark`'s fallback disc), and the glint's brighter one. */
const DAMP_COLOUR = 0x8fd8ff;
const GLINT_COLOUR = 0xd8f4ff;
const DAMP_OPACITY = 0.5;
/** Over the contact shadows (`CAMP_3D.view.shadowLift`), so a mark is never under its own blob. */
const DAMP_LIFT = CAMP_3D.view.shadowLift * 2;

/**
 * Every flower in `yard` that drank on `day`, as a mark on the camp (THREE-
 * free). Sized as the 2D mark is: the footprint's width capped at one cell,
 * times `flowerDampMarkScale` unless it glints. No day, no marks: damp is
 * "watered on the garden's day", and without the day nothing is.
 */
export function camp3dDampMarks(
    yard: RoomLayout | null,
    origin: PlotPoint,
    field: CampHeightfield,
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
    field: CampHeightfield,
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
 * The garden's watch and its damp marks. The scene adds `group` once,
 * calls `sync` with each frame's `garden`, rebuilds its props from what it
 * returns, and disposes this with the rest.
 */
export class Camp3dGarden {
    readonly group = new THREE.Group();
    private facts: PlotFacts;
    private day: string | null;
    /**
     * The yard as the plot reports it with no yard room: the staging's own
     * empty one (a new camp's campfire stands on an empty yard grid), so a
     * frame's `null` reads as that and not as a change.
     */
    private readonly emptyYard: RoomLayout | null;
    private marks: THREE.InstancedMesh | null = null;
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

    constructor(
        facts: PlotFacts,
        private readonly field: CampHeightfield,
        gardenDay: string | undefined,
        private readonly defs: Home3dDefLookup = getFurnitureDef,
    ) {
        this.group.name = 'camp-3d-garden';
        this.facts = facts;
        this.day = gardenDay ?? null;
        this.emptyYard = facts.yard && facts.yard.placed.length === 0 ? facts.yard : null;
        this.drawMarks();
    }

    /** The marks standing now, for a spec and the probe. */
    markCount(): number {
        return this.marks?.count ?? 0;
    }

    /** The radiant rings standing now, for a spec and the probe. */
    ringCount(): number {
        return this.rings?.count ?? 0;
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
        this.clearMarks();
        this.geometry.dispose();
        this.material.dispose();
        this.ringGeometry.dispose();
        this.ringMaterial.dispose();
    }

    private drawMarks(): void {
        this.clearMarks();
        this.drawRings();
        const marks = camp3dDampMarks(this.facts.yard, this.facts.yardOrigin, this.field, this.day, this.defs);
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

    private drawRings(): void {
        const rings = camp3dRadiantMarks(this.facts.yard, this.facts.yardOrigin, this.field, this.defs);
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

    private clearMarks(): void {
        if (this.rings) {
            this.group.remove(this.rings);
            this.rings.dispose();
            this.rings = null;
        }
        if (!this.marks) return;
        this.group.remove(this.marks);
        // The geometry and material are shared across redraws; only the instance buffers go.
        this.marks.dispose();
        this.marks = null;
    }
}
