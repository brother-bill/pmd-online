import * as THREE from 'three';

import { floorLevel } from './floor-level';
import { HOME_WALL_THICK, boundsOf, stretches, type HomePlan, type HomeRoom, type HomeSide, type HomeStretch } from './home-plan';
import { ROOM_PLOT } from './pack-room';
import { FLOOR_LAYS, WALL_LAYS, layOut, type Corner, type Face } from './home-lay';
import { STAND_IN_LOOK, type WindowLook } from './home-looks';
import { cutAway, doorwayFrame } from './pack-room-doorway';

/**
 * A home's walls, floors and windows, built to any size out of the pack's
 * own: a stretch of a room's wall and a square of its floor are laid by
 * their own pattern (`home-lay.ts`) and cut to the room.
 */

const HIGH = 3.6;
const THICK = HOME_WALL_THICK;
/** The plaster inside a wall is this much under its faces. */
const INSET = 0.02;
/** How wide and high a door and an arch are. */
const WAY = { door: { wide: 1.4, high: 2.5 }, arch: { wide: 3.2, high: 2.9 } } as const;
/** What is left of a wall on each side of what is in it. */
const JAMB = 0.25;
/** How much of a window's frame lies on the wall round its hole. */
const REBATE = 0.05;
const STRIPS = 14;

/** A hole through a wall: along it, and up. */
export interface WallHole {
    readonly from: number;
    readonly to: number;
    readonly low: number;
    readonly high: number;
}

/** Where along its wall a stretch's opening may be: past the corner its room's other wall makes. */
function usable({ room, side, from, to }: HomeStretch): readonly [number, number] {
    return [Math.max(from, (side === 'left' ? room.z : room.x) + THICK), to];
}

/** The whole of what is taken out of a stretch, or null: a window's by its size. */
export function holeOf(stretch: HomeStretch, window: Pick<WindowLook, 'w' | 'low' | 'high'> | null): WallHole | null {
    const { way } = stretch;
    const [low, high] = usable(stretch);
    if (way.kind === 'whole') return null;
    if (way.kind === 'none') return { from: low, to: high, low: 0, high: Infinity };
    const size = way.kind === 'window' ? window && { wide: window.w, low: window.low, high: window.high } : { ...WAY[way.kind], low: 0 };
    if (!size) return null;
    const wide = Math.min(size.wide, high - low - 2 * JAMB);
    if (way.kind === 'window' ? wide < size.wide : wide < 0.8) return null;
    const middle = THREE.MathUtils.clamp((low + high) / 2 + way.at, low + JAMB + wide / 2, high - JAMB - wide / 2);
    return { from: middle - wide / 2, to: middle + wide / 2, low: size.low, high: size.high };
}

/** The pack's walls, floors and windows, as its kit file has them. */
export class HomeKit {
    private readonly parts = new Map<string, { readonly geometry: THREE.BufferGeometry; readonly material: THREE.Material }[]>();
    private readonly shapes = new Map<string, readonly WallHole[]>();
    /** What was built lately: most of a home stays as it was when one wall of it moves. */
    private readonly built = new Map<string, THREE.BufferGeometry>();

    constructor(root: THREE.Object3D, readonly windows: ReadonlyMap<string, WindowLook>) {
        for (const node of root.children.length === 1 ? root.children[0].children : root.children) {
            const found: { geometry: THREE.BufferGeometry; material: THREE.Material }[] = [];
            node.traverse(object => {
                const mesh = object as THREE.Mesh;
                if (mesh.isMesh) found.push({ geometry: mesh.geometry, material: mesh.material as THREE.Material });
            });
            this.parts.set(node.name, found);
        }
    }

    windowOf({ way }: HomeStretch): WindowLook | null {
        return way.kind === 'window' ? this.windows.get(way.window) ?? this.windows.values().next().value ?? null : null;
    }

    /** The home as a room file would have it: walls, floors and windows by the names the rooms use, its plot's back left corner where a room's is. */
    build(plan: HomePlan): THREE.Group {
        const root = new THREE.Group();
        const bounds = boundsOf(plan);
        const [ox, oz] = [ROOM_PLOT.minX - bounds.x, ROOM_PLOT.minZ - bounds.z];
        const add = (name: string, meshes: readonly THREE.Mesh[]): void => {
            if (!meshes.length) return;
            const group = new THREE.Group();
            group.name = name;
            group.position.set(ox, 0, oz);
            meshes.forEach((mesh, i) => {
                mesh.name = `mesh_${i}`;
                group.add(mesh);
            });
            root.add(group);
        };
        for (const room of plan.rooms) add(`Home_Floor_${room.id}`, this.floor(room));
        let n = 0;
        for (const stretch of stretches(plan)) {
            n++;
            const window = this.windowOf(stretch);
            const hole = holeOf(stretch, window);
            const cuts = hole && window ? this.shapeOf(window).map(cut => ({ ...cut, from: cut.from + (hole.from + hole.to) / 2, to: cut.to + (hole.from + hole.to) / 2 })) : hole ? [hole] : [];
            add(`Home_Wall_${n}`, this.wall(stretch, cuts));
            if (!hole) continue;
            if (window) add(`Home_Window_${n}`, this.window(stretch, window, (hole.from + hole.to) / 2));
            else if (stretch.way.kind !== 'whole') add(`Home_Doorway_${n}`, this.frame(stretch, hole));
        }
        return root;
    }

    dispose(): void {
        for (const parts of this.parts.values()) for (const { geometry, material } of parts) {
            geometry.dispose();
            material.dispose();
        }
        for (const geometry of this.built.values()) geometry.dispose();
        this.built.clear();
    }

    private look(kind: 'Wall' | 'Floor', file: number): { readonly name: string; readonly parts: readonly { readonly geometry: THREE.BufferGeometry; readonly material: THREE.Material }[] } {
        const name = [`${kind}_${file}`, `${kind}_${STAND_IN_LOOK[kind]}`].find(each => this.parts.has(each)) ?? [...this.parts.keys()].find(each => each.startsWith(kind))!;
        return { name, parts: this.parts.get(name)! };
    }

    private wall(stretch: HomeStretch, cuts: readonly WallHole[]): THREE.Mesh[] {
        const { room, side, beyond, line } = stretch;
        // The corner is the left wall's, so two walls never fill the same place.
        const from = side === 'back' ? Math.max(stretch.from, room.x + THICK) : stretch.from;
        const { to } = stretch;
        if (to - from < 0.01) return [];
        const meshes: THREE.Mesh[] = [];
        const face = (look: number, far: boolean): void => {
            const seen: HomeSide = far ? (side === 'left' ? 'right' : 'front') : side;
            // The near face of a left wall and the far one of a back wall read the wall from its end.
            const turned = (side === 'left') !== far;
            const holes = cuts.map(({ from: a, to: b, low, high }) => ({ from: turned ? to - b : a - from, to: turned ? to - a : b - from, low, high }));
            // The room's own wall may be several stretches: its pattern runs on from one to the next.
            const of = far ? beyond! : room;
            const [begin, end] = side === 'left' ? [of.z, of.z + of.d] : [of.x, of.x + of.w];
            const past = Math.max(0, turned ? end - to : from - begin);
            const at = place(seen, turned ? to : from, far ? line : line + THICK);
            for (const { geometry, material } of this.laid('Wall', look, to - from, 0, holes, past)) {
                const mesh = new THREE.Mesh(geometry, material);
                mesh.applyMatrix4(at);
                meshes.push(mesh);
            }
        };
        face(room.looks[side], false);
        if (beyond) face(beyond.looks[side === 'left' ? 'right' : 'front'], true);
        const [near, back] = [line + THICK - INSET, beyond ? line + INSET : line];
        for (const { from: a, to: b, low, high } of leftOf({ from, to, low: -0.3, high: HIGH - INSET }, cuts)) {
            const [w, h, deep] = [b - a, high - low, near - back];
            const box = side === 'left' ? new THREE.BoxGeometry(deep, h, w) : new THREE.BoxGeometry(w, h, deep);
            const [u, v] = [(a + b) / 2, (near + back) / 2];
            meshes.push(new THREE.Mesh(box.translate(side === 'left' ? v : u, (low + high) / 2, side === 'left' ? u : v), PLASTER));
        }
        return meshes;
    }

    private floor({ x, z, w, d, floor }: HomeRoom): THREE.Mesh[] {
        const slab = new THREE.BoxGeometry(w, 0.26, d).translate(x + w / 2, -0.17, z + d / 2);
        const meshes = this.laid('Floor', floor, w, d, []).map(({ geometry, material }) => new THREE.Mesh(geometry, material));
        // Every floor is walked on at the walls' foot, however thick its boards are.
        const level = floorLevel(meshes) ?? 0;
        for (const mesh of meshes) mesh.position.set(x, -level, z);
        return [...meshes, new THREE.Mesh(slab, PLASTER)];
    }

    private window({ side, line }: HomeStretch, { id }: WindowLook, middle: number): THREE.Mesh[] {
        const at = place(side, middle, line + THICK);
        return (this.parts.get(`Window_${id}`) ?? []).map(({ geometry, material }) => {
            const mesh = new THREE.Mesh(geometry.clone(), material);
            mesh.applyMatrix4(at);
            return mesh;
        });
    }

    private frame({ side, line, way }: HomeStretch, { from, to, low, high }: WallHole): THREE.Mesh[] {
        const [min, max] = [new THREE.Vector3(), new THREE.Vector3()];
        const [along, through] = side === 'left' ? (['z', 'x'] as const) : (['x', 'z'] as const);
        [min[along], max[along], min[through], max[through], min.y, max.y] = [from, to, line, line + THICK, low, Math.min(high, HIGH)];
        const own = this.parts.get('Window_256_1')?.find(({ material }) => !/glass/i.test(material.name)) ?? this.look('Wall', 11).parts[0];
        const uv = own.geometry.getAttribute('uv');
        return doorwayFrame(new THREE.Box3(min, max), { u: uv.getX(0), v: uv.getY(0) }, way.kind === 'none').map(geometry => new THREE.Mesh(geometry, own.material));
    }

    /** A look laid over a length (a wall), or a length and a depth (a floor), less the holes. */
    private laid(kind: 'Wall' | 'Floor', file: number, long: number, deep: number, holes: readonly WallHole[], before = 0): { readonly geometry: THREE.BufferGeometry; readonly material: THREE.Material }[] {
        const { name, parts } = this.look(kind, file);
        const own = (kind === 'Wall' ? WALL_LAYS : FLOOR_LAYS)[Number(name.split('_')[1])];
        const size = spanOf(parts, 'x');
        const lay = own ?? { x: [0, size], z: deep ? [0, size] : undefined };
        // A plain one is the same all along.
        const past = own ? before : 0;
        return parts.map(({ geometry: source, material }, i) => {
            const key = `${name} ${i} ${long.toFixed(3)} ${deep.toFixed(3)} ${past.toFixed(3)} ${holes.map(({ from, to, low, high }) => [from, to, low, high].map(value => value.toFixed(3)).join()).join(';')}`;
            let geometry = this.built.get(key);
            this.built.delete(key);
            if (!geometry) {
                geometry = shapeOf(layOut(facesOf(source), lay, long, deep, past));
                for (const { from, to, low, high } of holes) {
                    geometry = cutAway(geometry, new THREE.Box3(new THREE.Vector3(from, low - (low <= 0 ? 1 : 0), -1), new THREE.Vector3(to, high, 1)));
                }
            }
            this.built.set(key, geometry);
            if (this.built.size > KEPT_SHAPES) {
                const [[oldest, spent]] = this.built;
                spent.dispose();
                this.built.delete(oldest);
            }
            // A copy: whoever takes the room apart frees what is in it.
            return { geometry: geometry.clone(), material };
        });
    }

    /** What a window takes out of its wall, about its own middle: one box, or a stack of them for a round one. */
    private shapeOf({ id, w, low, high }: WindowLook): readonly WallHole[] {
        let shape = this.shapes.get(id);
        if (shape) return shape;
        const step = (high - low) / STRIPS;
        const reach = Array.from({ length: STRIPS + 1 }, () => 0);
        const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
        for (const { geometry } of this.parts.get(`Window_${id}`) ?? []) {
            const position = geometry.getAttribute('position');
            const index = geometry.getIndex()!;
            for (let i = 0; i < index.count; i++) {
                a.fromBufferAttribute(position, index.getX(i));
                b.fromBufferAttribute(position, index.getX(i % 3 === 2 ? i - 2 : i + 1));
                for (let k = 0; k <= STRIPS; k++) {
                    const y = low + k * step;
                    if ((a.y - y) * (b.y - y) > 0) continue;
                    const t = Math.abs(b.y - a.y) < 1e-6 ? 0 : (y - a.y) / (b.y - a.y);
                    reach[k] = Math.max(reach[k], Math.abs(a.x + (b.x - a.x) * t));
                }
            }
        }
        const round = reach.slice(1, -1).some(half => half < w / 2 - 0.06);
        shape = round
            ? reach.slice(1).map((half, k) => ({ half: Math.min(half, reach[k]) - REBATE, low: low + k * step, high: low + (k + 1) * step }))
                .filter(({ half }) => half > 0.05).map(({ half, low: from, high: to }) => ({ from: -half, to: half, low: from, high: to }))
            : [{ from: REBATE - w / 2, to: w / 2 - REBATE, low: low + REBATE, high: high - REBATE }];
        this.shapes.set(id, shape);
        return shape;
    }
}

const KEPT_SHAPES = 160;
const PLASTER = new THREE.MeshStandardMaterial({ name: 'Home_Plaster', color: 0xefe9e1, roughness: 0.95 });

/** From a wall lying along x and looking to +z to where it stands: `at` along it, `line` its face. */
function place(side: HomeSide, at: number, line: number): THREE.Matrix4 {
    const turn = { back: 0, left: Math.PI / 2, front: Math.PI, right: -Math.PI / 2 }[side];
    const level = side === 'left' || side === 'right';
    return new THREE.Matrix4().makeRotationY(turn).setPosition(level ? line : at, 0, level ? at : line);
}

function spanOf(parts: readonly { readonly geometry: THREE.BufferGeometry }[], axis: 'x' | 'z'): number {
    return Math.max(...parts.map(({ geometry }) => {
        geometry.computeBoundingBox();
        return geometry.boundingBox!.max[axis];
    }));
}

function facesOf(geometry: THREE.BufferGeometry): Face[] {
    const [position, normal, uv] = ['position', 'normal', 'uv'].map(name => geometry.getAttribute(name));
    const index = geometry.getIndex()!;
    const corners = Array.from({ length: position.count }, (_, i): Corner => [position.getX(i), position.getY(i), position.getZ(i), normal.getX(i), normal.getY(i), normal.getZ(i), uv.getX(i), uv.getY(i)]);
    return Array.from({ length: index.count / 3 }, (_, i): Face => [corners[index.getX(3 * i)], corners[index.getX(3 * i + 1)], corners[index.getX(3 * i + 2)]]);
}

function shapeOf(faces: readonly Face[]): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    const corners = faces.flat();
    for (const [name, at, size] of [['position', 0, 3], ['normal', 3, 3], ['uv', 6, 2]] as const) {
        const values = new Float32Array(corners.length * size);
        corners.forEach((corner, i) => {
            for (let k = 0; k < size; k++) values[i * size + k] = corner[at + k];
        });
        geometry.setAttribute(name, new THREE.BufferAttribute(values, size));
    }
    return geometry.setIndex(Array.from({ length: corners.length }, (_, i) => i));
}

/** A wall's side view less its holes, as upright boxes. */
function leftOf(wall: WallHole, cuts: readonly WallHole[]): WallHole[] {
    const ups = [...new Set([wall.low, wall.high, ...cuts.flatMap(({ low, high }) => [low <= 0 ? -0.03 : low, Math.min(high, wall.high)])])].filter(y => y >= wall.low && y <= wall.high).sort((a, b) => a - b);
    return ups.slice(1).flatMap((high, i) => {
        const low = ups[i];
        const middle = (low + high) / 2;
        const holes = cuts.filter(cut => (cut.low <= 0 ? -0.03 : cut.low) < middle && cut.high > middle).sort((a, b) => a.from - b.from);
        const out: WallHole[] = [];
        let at = wall.from;
        for (const hole of holes) {
            if (hole.from > at) out.push({ from: at, to: hole.from, low, high });
            at = Math.max(at, hole.to);
        }
        if (at < wall.to) out.push({ from: at, to: wall.to, low, high });
        return out;
    });
}
