import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { isCraftingTable } from '../../../../shared/config/crafting-table-piece';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { GATE_BANNER_GROUP } from '../../config/gate-banner.config';
import { furniturePointLight } from '../../lib/furniture-light-3d';
import { emissionReader, givesLight, lightKind, type LightKind } from '../rooms/pack-room-bulb';
import { PackFiles } from '../rooms/pack-files';
import type { DecorPiece } from '../rooms/pack-room-decor';
import { PackPieces, packLayout, yardGround, type DecorMark } from '../rooms/pack-room-pieces';
import { seatKind, SeatTop } from '../rooms/pack-room-parts';
import { alongSurface, plainGeometry } from '../rooms/pack-room-set';
import type { YardPiece, YardScenery } from '../rooms/pack-yard-plot';
import type { Camp3dLampSource } from './camp-3d-lights';
import { BED_IDS } from './camp-3d-garden';
import { camp3dYardOffset } from './camp-3d-props';
import type { CampStage, YardPick } from '../rooms/yard-camp-stage';

/**
 * The yard furnished with the packs' pieces, both ways round: the pieces as
 * they stand in the camp (`CampYard`), and the camp as it stands round them
 * while they are arranged (`campAround`). A chunk of its own, loaded once a
 * player has something out there or goes to put something there.
 */

/** Where a yard's middle is in the camp, and how large a meter of the packs is there: a cell of the yard's grid. */
interface YardSpot {
    readonly at: THREE.Vector3;
    readonly meter: number;
}

function yardSpot(field: CampStage['field'], yard: { readonly w: number; readonly h: number }, origin: { readonly x: number; readonly y: number }): YardSpot {
    const { dx, dz } = camp3dYardOffset(yard, origin, field.worldPerPx);
    return { at: new THREE.Vector3(dx, field.heightAt(dx / field.worldPerPx, dz / field.worldPerPx), dz), meter: CELL_PX * field.worldPerPx };
}

/** Between these heights a piece is in a walker's way, and smaller than this it is stepped over, meters. */
const IN_THE_WAY = { from: 0.12, to: 1.4, least: 0.25 } as const;
/** Nothing higher than this is sat on, meters: a canopy, an upper bunk. */
const SEAT_MOST = 1;
/** The packs' whites are painted pure white: a little under, as in their rooms (`pack-room-set.ts`). */
const ALBEDO = 0.9;
/** How far a light of the packs shines out here, in the camp's pixels: the camp's own lanterns' reach (`FurnitureEmissive.radius`), less for one that is spread along a sign or a string. */
const SHINES: Readonly<Record<LightKind, number>> = { lamp: 18, sign: 12, string: 12 };
const GROUP = 'camp-yard';

/** The pieces a player put in their yard, standing in the camp. */
export class CampYard {
    private readonly group = new THREE.Group();
    private readonly files: PackFiles;
    private readonly drawn: { readonly geometry: THREE.BufferGeometry; readonly material: THREE.Material }[] = [];
    private asked = 0;

    constructor(private readonly camp: CampStage, request?: typeof fetch) {
        this.files = new PackFiles(request);
        this.group.name = GROUP;
        camp.scene.add(this.group);
    }

    /**
     * Stand these there in place of what stood there before. Answers the
     * ground each takes up and its seat, meters from the yard's middle, or null when
     * something newer was asked for meanwhile.
     */
    async show(pieces: readonly DecorPiece[]): Promise<readonly YardPiece[] | null> {
        const asked = ++this.asked;
        const { layout, origin } = this.camp.props.editorYard();
        if (!layout || !pieces.length) {
            this.clear();
            return [];
        }
        const part = { file: 0, col: 0, row: 0, size: [layout.w, layout.h] as const, yard: { w: layout.w, d: layout.h, taken: [] } };
        const pack = new PackPieces([{ part, root: yardGround(part.yard) }]);
        await this.files.into(pack, pieces);
        if (asked !== this.asked) {
            free(pack, new Set());
            return null;
        }
        this.clear();
        const { at, meter } = yardSpot(this.camp.field, layout, origin);
        this.group.position.copy(at);
        this.group.scale.setScalar(meter);
        const [{ root }] = pack.build(pieces);
        // As the files have it, a room's corner is not its middle.
        const corner = packLayout([part]).at(part);
        root.position.set(corner.x, 0, corner.z);
        root.updateMatrixWorld(true);
        const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
        const stood: YardPiece[] = [];
        const boxes: { readonly box: THREE.Box3; readonly table: string | null }[] = [];
        const scratch = new THREE.Vector3();
        const lamps: Camp3dLampSource[] = [];
        const paint = emissionReader();
        for (const node of root.children) {
            const mark = node.userData['decor'] as DecorMark | undefined;
            if (!mark) continue;
            const box = new THREE.Box3();
            const whole = new THREE.Box3().setFromObject(node, true);
            const size = whole.getSize(new THREE.Vector3());
            const kind = seatKind(node.name);
            const table = isCraftingTable(node.name) ? mark.id : null;
            boxes.push({ box: whole, table });
            const top = kind && new SeatTop(whole);
            const steppedOver = Math.max(size.x, size.y, size.z) < IN_THE_WAY.least;
            node.traverse(object => {
                const mesh = object as THREE.Mesh;
                if (!mesh.isMesh) return;
                const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
                const shape = plainGeometry(mesh.geometry, mesh.matrixWorld);
                byMaterial.set(material, [...(byMaterial.get(material) ?? []), shape]);
                if (!steppedOver) widen(box, shape, scratch);
                if (top) alongSurface(shape, SeatTop.CELL * 0.8, (x, y, z) => top.add(x, y, z, SEAT_MOST));
                // One a piece: the camp has few lights to hand out.
                if (lamps.at(-1)?.id === mark.id || !givesLight(material)) return;
                shape.computeBoundingBox();
                const { x, y, z } = this.group.position.clone().addScaledVector(shape.boundingBox!.getCenter(new THREE.Vector3()), meter);
                const color = paint(material as THREE.MeshStandardMaterial, shape).getHex();
                lamps.push({ id: mark.id, x, y, z, ground: at.y, fire: false, light: furniturePointLight({ color, radius: SHINES[lightKind(object.name)] }, this.camp.field.worldPerPx, 0) });
            });
            if (box.isEmpty()) continue;
            const { min, max } = box;
            const ground = { minX: min.x, minZ: min.z, maxX: max.x, maxZ: max.z, ...(table && { table }) };
            stood.push(!top ? ground : { ...ground, seat: from => {
                const spot = top.spot(kind, from);
                return spot && { x: spot.x, z: spot.z, faceX: spot.faceX, faceZ: spot.faceZ, lift: spot.y * meter };
            } });
        }
        for (const [source, shapes] of byMaterial) {
            const geometry = mergeGeometries(shapes);
            shapes.forEach(shape => shape.dispose());
            const material = source.clone();
            (material as THREE.MeshStandardMaterial).color.multiplyScalar(ALBEDO);
            const mesh = new THREE.Mesh(geometry, material);
            mesh.name = `${GROUP}-${source.name}`;
            mesh.castShadow = !material.transparent && !givesLight(material);
            mesh.receiveShadow = true;
            this.group.add(mesh);
            this.drawn.push({ geometry, material });
        }
        this.group.updateMatrixWorld(true);
        this.camp.yardPick = boxes.some(({ table }) => table) ? pickOf(this.camp, ray => tableOn(ray, boxes, at, meter)) : undefined;
        free(pack, new Set(byMaterial.keys()));
        this.light(lamps);
        return stood;
    }

    private clear(): void {
        this.group.clear();
        this.camp.yardPick = undefined;
        this.light([]);
        for (const { geometry, material } of this.drawn.splice(0)) {
            geometry.dispose();
            freeMaterial(material);
        }
    }

    dispose(): void {
        this.asked++;
        this.clear();
        this.group.removeFromParent();
        this.files.dispose();
    }

    private light(lamps: readonly Camp3dLampSource[]): void {
        this.camp.lamps.yard = lamps;
        this.camp.lamps.handOut();
    }
}

/** A table met by a ray: its id, and how far off. */
interface Met {
    readonly id: string;
    readonly distance: number;
}

function pickOf({ props: camp, field: { worldPerPx } }: CampStage, tableAt: (ray: THREE.Ray) => Met | null): YardPick {
    return { walkHit: ray => {
        const table = tableAt(ray.ray);
        if (!table) return camp.walkHit(ray);
        const { far } = ray;
        ray.far = table.distance;
        const before = camp.walkHit(ray);
        ray.far = far;
        if (before) return before;
        const { x, z } = ray.ray.at(table.distance, new THREE.Vector3());
        return { point: { x: x / worldPerPx, y: z / worldPerPx }, piece: null, table: table.id };
    } };
}

/** The nearest of the boxes, meters from the yard's middle, that the ray meets, when that is a table. */
function tableOn({ origin, direction }: THREE.Ray, boxes: readonly { readonly box: THREE.Box3; readonly table: string | null }[], at: THREE.Vector3, meter: number): Met | null {
    const local = new THREE.Ray(origin.clone().sub(at).divideScalar(meter), direction);
    const met = new THREE.Vector3();
    let nearest: { readonly table: string | null; readonly far: number } | null = null;
    for (const { box, table } of boxes) {
        if (!local.intersectBox(box, met)) continue;
        const far = met.distanceTo(local.origin);
        if (!nearest || far < nearest.far) nearest = { table, far };
    }
    return nearest?.table ? { id: nearest.table, distance: nearest.far * meter } : null;
}

/** What of a shape's triangles is between the heights a walker bumps into. */
function widen(box: THREE.Box3, shape: THREE.BufferGeometry, corner: THREE.Vector3): void {
    const position = shape.getAttribute('position');
    const index = shape.getIndex();
    const count = index ? index.count : position.count;
    const { from, to } = IN_THE_WAY;
    for (let i = 0; i + 2 < count; i += 3) {
        const triangle = new THREE.Box3();
        for (let j = 0; j < 3; j++) triangle.expandByPoint(corner.fromBufferAttribute(position, index ? index.getX(i + j) : i + j));
        if (triangle.max.y > from && triangle.min.y < to) box.union(triangle);
    }
}

function freeMaterial(material: THREE.Material): void {
    for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
    material.dispose();
}

/** Let go of the files' trees; the pictures of what is drawn stay. */
function free(pack: PackPieces, drawn: ReadonlySet<THREE.Material>): void {
    for (const root of pack.roots()) {
        root.traverse(object => {
            const mesh = object as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.geometry.dispose();
            for (const material of [mesh.material].flat()) {
                if (drawn.has(material)) material.dispose();
                else freeMaterial(material);
            }
        });
    }
}

/** What of the camp stands round the yard while it is furnished; no lawn, no sky, nobody. */
const AROUND: readonly string[] = ['camp-3d-ground', 'camp-3d-foliage', 'camp-3d-scenery', 'camp-3d-wild-flowers', 'camp-3d-props', 'camp-3d-garden', GATE_BANNER_GROUP];
/** Where its garden beds are. */
const BEDS_IN: readonly string[] = ['camp-3d-props', 'camp-3d-garden'];
/** Its own shadows lie on the ground there already. */
const LEFT_OUT = /shadow|smoke|glow|flame|ember|sparkle/;

/** The one that can be moved a mesh is part of. */
function partOf(mesh: THREE.Object3D, root: THREE.Object3D, { house, shop }: { readonly house: THREE.Group; readonly shop: THREE.Group }): THREE.Group | null {
    for (let at: THREE.Object3D | null = mesh; at && at !== root; at = at.parent) {
        if (at.name === 'camp-3d-house') return house;
        if (at.name === 'camp-3d-wares') return shop;
    }
    return null;
}

/** The one of these beds a mesh is part of. */
function bedOf(mesh: THREE.Object3D, root: THREE.Object3D, beds: ReadonlySet<string>): string | null {
    for (let at: THREE.Object3D | null = mesh; at && at !== root; at = at.parent) {
        const id: unknown = at.userData['instanceId'];
        if (typeof id === 'string' && beds.has(id)) return id;
    }
    return null;
}

/** One of a mark's instances, alone. */
function oneOf(marks: THREE.InstancedMesh, index: number): THREE.InstancedMesh {
    const one = new THREE.InstancedMesh(marks.geometry, marks.material, 1);
    const matrix = new THREE.Matrix4();
    marks.getMatrixAt(index, matrix);
    one.setMatrixAt(0, matrix);
    if (marks.instanceColor) {
        const color = new THREE.Color();
        marks.getColorAt(index, color);
        one.setColorAt(0, color);
    }
    one.name = marks.name;
    one.renderOrder = marks.renderOrder;
    one.receiveShadow = marks.receiveShadow;
    return one;
}

/**
 * The camp as it stands now, to see round the yard in another picture:
 * copies that share its shapes' numbers and its pictures' files, the yard's
 * middle at 0, 0 and a cell a meter.
 */
export function campAround(stage: CampStage): YardScenery | null {
    const { scene, field, props } = stage;
    const { layout, origin } = props.editorYard();
    if (!layout) return null;
    const { at, meter } = yardSpot(field, layout, origin);
    const group = new THREE.Group();
    group.name = 'camp-around';
    group.scale.setScalar(1 / meter);
    group.position.copy(at).multiplyScalar(-1 / meter);
    const geometries = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
    const materials = new Map<THREE.Material, THREE.Material>();
    const pictures = new Map<THREE.Texture, THREE.Texture>();
    const far: THREE.Object3D[] = [];
    const movable = { house: new THREE.Group(), shop: new THREE.Group() };
    group.add(movable.house, movable.shop);
    const shapeOf = (source: THREE.BufferGeometry): THREE.BufferGeometry => {
        let shape = geometries.get(source);
        if (!shape) {
            shape = new THREE.BufferGeometry().setIndex(source.getIndex());
            for (const [name, attribute] of Object.entries(source.attributes)) shape.setAttribute(name, attribute);
            for (const { start, count, materialIndex } of source.groups) shape.addGroup(start, count, materialIndex);
            shape.setDrawRange(source.drawRange.start, source.drawRange.count);
            geometries.set(source, shape);
        }
        return shape;
    };
    const paintOf = (source: THREE.Material): THREE.Material => {
        let paint = materials.get(source);
        if (!paint) {
            paint = source.clone();
            paint.onBeforeCompile = source.onBeforeCompile;
            paint.customProgramCacheKey = source.customProgramCacheKey;
            // Three's own copy leaves these out for most kinds of material.
            paint.defines = source.defines && { ...source.defines };
            const slots = paint as unknown as Record<string, unknown>;
            for (const [slot, value] of Object.entries(paint)) {
                if (!(value instanceof THREE.Texture) || value.isRenderTargetTexture) continue;
                let picture = pictures.get(value);
                if (!picture) pictures.set(value, picture = value.clone());
                slots[slot] = picture;
            }
            materials.set(source, paint);
        }
        return paint;
    };
    const beds = new Map<string, THREE.Group>();
    const bedFar = new Set<THREE.Object3D>();
    let bedIds: ReadonlySet<string> = new Set(layout.placed.map(({ instanceId }) => instanceId));
    const partsOfBed = (id: string): THREE.Group => {
        let bed = beds.get(id);
        if (!bed) {
            beds.set(id, bed = new THREE.Group());
            group.add(bed);
        }
        return bed;
    };
    /** Copy what is seen of a root: all of it, or its beds alone. */
    const copyOf = (root: THREE.Object3D, bedsOnly: boolean): void => {
        root.updateWorldMatrix(true, true);
        root.traverseVisible(object => {
            const mesh = object as THREE.Mesh;
            if (!mesh.isMesh || LEFT_OUT.test(mesh.name)) return;
            const place = (copy: THREE.Mesh, into: THREE.Object3D, bed: boolean): void => {
                copy.geometry = shapeOf(mesh.geometry);
                copy.material = Array.isArray(mesh.material) ? mesh.material.map(paintOf) : paintOf(mesh.material);
                copy.matrixAutoUpdate = false;
                copy.matrix.copy(mesh.matrixWorld);
                into.add(copy);
                if (root.name === 'camp-3d-ground') return;
                far.push(copy);
                if (bed) bedFar.add(copy);
            };
            const marks = mesh.userData[BED_IDS] as readonly string[] | undefined;
            if (marks) {
                marks.forEach((id, index) => place(oneOf(mesh as THREE.InstancedMesh, index), partsOfBed(id), true));
                return;
            }
            const bed = bedOf(mesh, root, bedIds);
            if (bed) place(mesh.clone(false), partsOfBed(bed), true);
            else if (!bedsOnly) place(mesh.clone(false), partOf(mesh, root, movable) ?? group, false);
        });
    };
    const freeCopies = (root: THREE.Object3D): void => root.traverse(child => { if ((child as THREE.InstancedMesh).isInstancedMesh) (child as THREE.InstancedMesh).dispose(); });
    for (const root of scene.children) if (AROUND.includes(root.name)) copyOf(root, false);
    let gone = false;
    let asked = 0;
    const redraw = async (yard: Parameters<CampStage['showYard']>[0]): Promise<boolean> => {
        const ask = ++asked;
        await stage.showYard(yard);
        if (gone || ask !== asked) return false;
        for (const bed of beds.values()) {
            freeCopies(bed);
            bed.removeFromParent();
        }
        beds.clear();
        far.splice(0, far.length, ...far.filter(each => !bedFar.has(each)));
        bedFar.clear();
        bedIds = new Set(yard.placed.map(({ instanceId }) => instanceId));
        for (const root of scene.children) if (BEDS_IN.includes(root.name)) copyOf(root, true);
        group.updateMatrixWorld(true);
        return true;
    };
    return {
        group,
        far,
        movable,
        cell: meter,
        beds: { parts: () => beds, redraw },
        dispose: () => {
            gone = true;
            group.removeFromParent();
            freeCopies(group);
            for (const each of [...geometries.values(), ...materials.values(), ...pictures.values()]) each.dispose();
        },
    };
}
