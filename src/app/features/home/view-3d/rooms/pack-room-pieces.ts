import * as THREE from 'three';

import { matteModel } from '../../../../shared/lib/three/model-finish';
import { floorLevel } from './floor-level';
import { ROOM_PLOT, ROOM_PLOT_D, ROOM_PLOT_W, type PackRoomPart } from './pack-room';
import type { ArrangedPiece, FloorRect } from './pack-room-arrange';
import { LISTED_AS, isShell, namesFor, unringed, type DecorMount, type DecorPiece } from './pack-room-decor';
import { NATURE_FILE } from './pack-yard';
import type { PieceFacts, RoomFacts } from './pack-room-facts';
import type { YardPlot } from './pack-yard-plot';

/** The pack is glazed a little, and the game's models are matte. */
const GLAZE = { maxMetalness: 0, minRoughness: 0.5 } as const;
/** Lower than this off the floor, it stands on it. */
const ON_FLOOR = 0.08;
/** This near a wall, a piece with nothing under it hangs on that wall. */
const NEAR_WALL = 0.22;
const DOWN = new THREE.Vector3(0, -1, 0);

export interface LoadedRoom {
    readonly part: PackRoomPart;
    readonly root: THREE.Object3D;
}

/** How a set's rooms stand side by side, and where each file's own origin goes. */
export function packLayout(parts: readonly PackRoomPart[]): {
    readonly width: number;
    readonly depth: number;
    readonly plotW: number;
    readonly plotD: number;
    readonly at: (part: PackRoomPart) => { readonly x: number; readonly z: number };
} {
    const cols = Math.max(...parts.map(part => part.col)) + 1;
    const rows = Math.max(...parts.map(part => part.row)) + 1;
    // Rooms are joined only with others of the same plot.
    const [plotW, plotD] = parts[0].size ?? [ROOM_PLOT_W, ROOM_PLOT_D];
    return {
        width: cols * plotW,
        depth: rows * plotD,
        plotW,
        plotD,
        at: part => ({
            x: (part.col - (cols - 1) / 2) * plotW - ROOM_PLOT.minX - plotW / 2,
            z: (part.row - (rows - 1) / 2) * plotD - ROOM_PLOT.minZ - plotD / 2,
        }),
    };
}

/** One piece as its file has it. */
interface Source {
    readonly node: THREE.Object3D;
    /** The middle of its underside, the file's space, y over the file's floor. */
    readonly anchor: THREE.Vector3;
    readonly mount: DecorMount;
    /** Which way the wall behind it looks, degrees: 0 from the back wall, 90 from the left. */
    readonly faces: number;
    /** From its middle to that wall. */
    readonly standoff: number;
    /** Across, up and toward the front, as its file has it. */
    readonly size: THREE.Vector3;
    readonly on: string | null;
}

/** One room file taken apart into its pieces. */
interface FileOfPieces {
    readonly file: number;
    readonly floorY: number;
    readonly shell: readonly THREE.Object3D[];
    readonly sources: Map<string, Source>;
}

/** Marks a built node with the piece it is, and how it was turned, for `PackSet`. */
export interface DecorMark {
    readonly id: string;
    /** Radians, about the upright through `x`, `z` of the file's space. */
    readonly turn: number;
    readonly x: number;
    readonly z: number;
}

/**
 * The pack's pieces, put together into rooms from a list of them: each a file
 * of its own with what its room knew of it (`pack-room-facts.ts`), or taken
 * from a whole room that is on show. They stay as they were loaded: every
 * room is built from copies that share their shapes and pictures.
 */
export class PackPieces {
    /** The pack's own arrangement. */
    readonly first: readonly DecorPiece[];
    private rooms: readonly { readonly part: PackRoomPart; readonly from: FileOfPieces }[];
    private readonly library = new Map<number, FileOfPieces>();
    private readonly facts = new Map<number, RoomFacts>();
    private readonly materials = new Map<string, THREE.Material>();
    private layout: ReturnType<typeof packLayout>;

    /** `known`: what was worked out of these rooms before their shapes were packed. */
    constructor(private loaded: readonly LoadedRoom[], known: Iterable<RoomFacts> = []) {
        for (const facts of known) this.addFacts(facts);
        this.layout = packLayout(loaded.map(({ part }) => part));
        const first: DecorPiece[] = [];
        this.rooms = loaded.map(({ part, root }) => {
            const from = this.takeApart(root, part.file);
            this.library.set(part.file, from);
            const at = this.layout.at(part);
            const left = new Set(part.without ?? []);
            const id = (name: string): string => `${part.col}.${part.row}/${name}`;
            for (const [name, { anchor, on }] of from.sources) {
                if (part.empty || left.has(name)) continue;
                first.push({
                    id: id(name), file: part.file, name, turn: 0,
                    x: anchor.x + at.x, y: anchor.y, z: anchor.z + at.z,
                    on: on !== null && !left.has(on) ? id(on) : null,
                });
            }
            return { part, from };
        });
        this.first = first;
    }

    /** Is it known how a room's pieces stood, for `furnished`? */
    knows(file: number): boolean {
        return this.facts.has(file) || this.rooms.some(({ part }) => part.file === file);
    }

    /** Stand a home's furniture in its walls as they now are; what they were is freed by whoever built them. */
    reshape(home: LoadedRoom): THREE.Object3D[] {
        const spent = this.rooms.flatMap(({ from }) => [...from.shell]);
        this.loaded = [home];
        this.layout = packLayout([home.part]);
        const from = this.takeApart(home.root, home.part.file);
        this.library.set(home.part.file, from);
        this.rooms = [{ part: home.part, from }];
        return spent;
    }

    /** Let go of the pieces nothing needs any more; their trees, for their owner to free. */
    letGo(needed: Iterable<Pick<DecorPiece, 'file' | 'name'>>): THREE.Object3D[] {
        const kept = new Set([...needed].map(({ file, name }) => this.source(file, name)));
        const own = new Set(this.rooms.map(({ from }) => from));
        const spent: THREE.Object3D[] = [];
        for (const from of this.library.values()) {
            if (own.has(from)) continue;
            for (const [name, source] of from.sources) {
                if (kept.has(source)) continue;
                from.sources.delete(name);
                spent.push(source.node);
            }
        }
        return spent;
    }

    addFacts(facts: RoomFacts): void {
        this.facts.set(facts.file, facts);
    }

    /** Offer one piece of a room whose facts are here. */
    addPiece(file: number, name: string, root: THREE.Object3D): void {
        const facts = this.facts.get(file);
        const its = facts?.pieces.get(name);
        if (!facts || !its || this.has(file, name)) return;
        matteModel(root, GLAZE);
        this.shareMaterials(root);
        root.updateMatrixWorld(true);
        const [node] = root.children;
        node.name = name;
        const from = this.library.get(file) ?? { file, floorY: facts.floorY, shell: [], sources: new Map<string, Source>() };
        from.sources.set(name, sourceOf(node, its));
        this.library.set(file, from);
    }

    /** Offer a nature model: whatever is in its file, it stands on the ground by its lowest point. */
    addModel(name: string, root: THREE.Object3D): void {
        if (this.has(NATURE_FILE, name)) return;
        matteModel(root, GLAZE);
        const node = new THREE.Group();
        node.name = name;
        node.add(root);
        node.updateMatrixWorld(true);
        // As it was before its crown was thinned, so it stands where it always did.
        const whole = root.children[0]?.userData['box'] as readonly number[] | undefined;
        const box = whole ? new THREE.Box3(new THREE.Vector3().fromArray(whole), new THREE.Vector3().fromArray(whole, 3)) : new THREE.Box3().setFromObject(node, true);
        const middle = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const models = this.library.get(NATURE_FILE) ?? { file: NATURE_FILE, floorY: 0, shell: [], sources: new Map<string, Source>() };
        models.sources.set(name, { node, anchor: new THREE.Vector3(middle.x, box.min.y, middle.z), mount: 'stand', faces: 0, standoff: size.z / 2, size, on: null });
        this.library.set(NATURE_FILE, models);
    }

    has(file: number, name: string): boolean {
        return this.source(file, name) !== undefined;
    }

    /** How much room a piece takes up, to stand the large ones first; 0 while its file is not here. */
    bulk({ file, name }: Pick<DecorPiece, 'file' | 'name'>): number {
        const size = this.source(file, name)?.size;
        return size ? size.x * size.y * size.z : 0;
    }

    /** The room's own name for a piece the pack's list names, or null when the room has none. */
    nameIn(file: number, name: string): string | null {
        return this.source(file, name)?.node.name ?? null;
    }

    /** The parts the set is made of. */
    get parts(): readonly PackRoomPart[] {
        return this.rooms.map(({ part }) => part);
    }

    /** A file's furniture as the pack arranged it, in the file's own space, and the floor its walls leave it. */
    furnished(file: number): { readonly pieces: readonly ArrangedPiece[]; readonly room: FloorRect } | null {
        const facts = this.facts.get(file);
        if (facts) {
            return {
                room: facts.room,
                pieces: [...facts.pieces].map(([name, { anchor: [x, y, z], mount, faces, standoff, size, on }]) => ({ id: name, file, name, turn: 0, x, y, z, on, mount, faces, standoff, size })),
            };
        }
        const from = this.library.get(file);
        if (!from) return null;
        const floor = new THREE.Box3();
        const boxes = from.shell.map(node => ({ name: node.name, box: new THREE.Box3().setFromObject(node, true) }));
        for (const { name, box } of boxes) if (/(^|_)Floor(_?\d+)*$/.test(name)) floor.union(box);
        let [minX, minZ] = [floor.min.x, floor.min.z];
        for (const { name, box } of boxes) {
            if (!/(^|_)Wall_\d+$/.test(name)) continue;
            const [w, d] = [box.max.x - box.min.x, box.max.z - box.min.z];
            if (w < 0.8 && d > w) minX = Math.max(minX, Math.min(box.max.x, floor.min.x + 0.8));
            else if (d < 0.8) minZ = Math.max(minZ, Math.min(box.max.z, floor.min.z + 0.8));
        }
        return {
            room: { minX, minZ, maxX: floor.max.x, maxZ: floor.max.z },
            pieces: [...from.sources].map(([name, { anchor, mount, faces, standoff, size, on }]) => ({
                id: name, file, name, turn: 0, x: anchor.x, y: anchor.y, z: anchor.z,
                on: on !== null && from.sources.has(on) ? on : null, mount, faces, standoff, size: [size.x, size.y, size.z] as const,
            })),
        };
    }

    /** One of the set's rooms: the floor its walls leave, the windows, doorways and columns nothing goes over, and what of its own it keeps; the set's space. */
    roomOf(part: PackRoomPart): { readonly room: FloorRect; readonly openings: readonly THREE.Box3[]; readonly own: readonly ArrangedPiece[] } | null {
        const own = this.furnished(part.file);
        if (!own) return null;
        const { x, z } = this.layout.at(part);
        const { minX, maxX, minZ, maxZ } = own.room;
        return {
            room: { minX: minX + x, maxX: maxX + x, minZ: minZ + z, maxZ: maxZ + z },
            openings: this.openings(part),
            own: own.pieces.filter(({ name }) => !(part.without ?? []).includes(name)).map(piece => ({ ...piece, x: piece.x + x, z: piece.z + z })),
        };
    }

    /** The windows, doorways and columns of one of the set's rooms, the set's space. */
    openings(part: PackRoomPart): THREE.Box3[] {
        const shell = this.rooms.find(room => room.part === part)?.from.shell ?? [];
        const { x, z } = this.layout.at(part);
        return shell.filter(({ name }) => /wi[nm]dow|doorway|column/i.test(name)).map(node => new THREE.Box3().setFromObject(node, true).translate(new THREE.Vector3(x, 0, z)));
    }

    /** A copy of one piece, its middle at 0; the file's own shapes and pictures, for nobody to free. */
    single(file: number, name: string): THREE.Group | null {
        const source = this.source(file, name);
        if (!source) return null;
        const copy = source.node.clone(true);
        source.node.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale);
        const out = new THREE.Group();
        out.add(copy);
        out.updateMatrixWorld(true);
        copy.position.sub(new THREE.Box3().setFromObject(copy, true).getCenter(new THREE.Vector3()));
        return out;
    }

    /** How a piece is held up, and how it stands to the wall behind it. */
    ways(piece: Pick<DecorPiece, 'file' | 'name'>): Pick<Source, 'mount' | 'faces' | 'standoff'> & { readonly high: number } {
        const { mount, faces, standoff, anchor } = this.source(piece.file, piece.name)!;
        return { mount, faces, standoff, high: anchor.y };
    }

    /** The rooms with these pieces in them, for `PackSet`. */
    build(pieces: readonly DecorPiece[]): LoadedRoom[] {
        const { width, depth, plotW, plotD, at } = this.layout;
        const built = this.rooms.map(({ part, from }) => {
            const root = new THREE.Group();
            for (const node of from.shell) root.add(node.clone(true));
            return { part, root, from };
        });
        const cols = Math.round(width / plotW);
        const rows = Math.round(depth / plotD);
        const cell = (value: number, size: number, count: number): number => THREE.MathUtils.clamp(Math.floor(value / size), 0, count - 1);
        for (const piece of pieces) {
            const source = this.source(piece.file, piece.name);
            if (!source) continue;
            const col = cell(piece.x + width / 2, plotW, cols);
            const row = cell(piece.z + depth / 2, plotD, rows);
            const room = built.find(({ part }) => part.col === col && part.row === row) ?? built[0];
            const origin = at(room.part);
            const { anchor } = source;
            const to = new THREE.Vector3(piece.x - origin.x, piece.y + room.from.floorY, piece.z - origin.z);
            const turn = THREE.MathUtils.degToRad(piece.turn);
            const floorY = this.library.get(piece.file)?.floorY ?? room.from.floorY;
            const node = source.node.clone(true);
            new THREE.Matrix4().makeTranslation(to)
                .multiply(new THREE.Matrix4().makeRotationY(turn))
                .multiply(new THREE.Matrix4().makeTranslation(-anchor.x, -anchor.y - floorY, -anchor.z))
                .multiply(source.node.matrixWorld)
                .decompose(node.position, node.quaternion, node.scale);
            node.userData['decor'] = { id: piece.id, turn, x: to.x, z: to.z } satisfies DecorMark;
            room.root.add(node);
        }
        return built;
    }

    /** Every loaded tree, for its owner to free. */
    roots(): THREE.Object3D[] {
        // Taken apart, a tree no longer holds its pieces.
        return [
            ...this.loaded.map(({ root }) => root),
            ...[...this.rooms.map(({ from }) => from), ...this.library.values()].flatMap(({ shell, sources }) => [...shell, ...[...sources.values()].map(({ node }) => node)]),
        ];
    }

    private source(file: number, name: string): Source | undefined {
        const sources = this.library.get(file)?.sources;
        // Among all the room's pieces: another of its kind may be here before it is.
        const all = this.facts.get(file)?.pieces ?? sources;
        const known = namesFor(name).find(each => all?.has(each));
        return known === undefined ? undefined : sources?.get(known);
    }

    private takeApart(root: THREE.Object3D, file: number): FileOfPieces {
        matteModel(root, GLAZE);
        this.shareMaterials(root);
        let top = root;
        while (top.children.length === 1) [top] = top.children;
        root.updateMatrixWorld(true);
        const nodes = [...top.children];
        const flat = new THREE.Group();
        for (const node of nodes) {
            node.matrixWorld.clone().decompose(node.position, node.quaternion, node.scale);
            node.name = LISTED_AS.get(node.name) ?? node.name;
            flat.add(node);
        }
        flat.updateMatrixWorld(true);
        const shell = nodes.filter(node => isShell(node.name));
        const facts = this.facts.get(file);
        if (facts) {
            const kept = nodes.flatMap(node => {
                const its = facts.pieces.get(node.name);
                return its ? [[node.name, sourceOf(node, its)] as const] : [];
            });
            return { file, floorY: facts.floorY, shell, sources: new Map(kept) };
        }
        const boxes = new Map(nodes.map(node => [node, new THREE.Box3().setFromObject(node, true)]));
        const floors: THREE.Mesh[] = [];
        for (const node of nodes) if (/(^|_)Floor(_?\d+)*$/.test(node.name)) node.traverse(object => (object as THREE.Mesh).isMesh && floors.push(object as THREE.Mesh));
        const floorY = floorLevel(floors) ?? 0;
        const sources = new Map<string, Source>();
        for (const node of nodes) if (!isShell(node.name) && !boxes.get(node)!.isEmpty()) sources.set(node.name, readSource(node, boxes, floorY));
        const on = unringed([...sources].map(([name, source]) => ({ id: name, on: source.on })));
        for (const [name, source] of sources) if (source.on !== null && !on.get(name)) sources.set(name, { ...source, on: null });
        return { file, floorY, shell, sources };
    }

    /** The pack paints every room from the same few pictures: a second file uses the first one's. */
    private shareMaterials(root: THREE.Object3D): void {
        root.traverse(object => {
            const mesh = object as THREE.Mesh;
            if (!mesh.isMesh) return;
            const own = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
            const known = this.materials.get(own.name);
            if (!known) this.materials.set(own.name, own);
            else if (known !== own) {
                for (const value of Object.values(own)) if (value instanceof THREE.Texture) value.dispose();
                own.dispose();
                mesh.material = known;
            }
        });
    }
}

function sourceOf(node: THREE.Object3D, its: PieceFacts): Source {
    return { ...its, node, anchor: new THREE.Vector3(...its.anchor), size: new THREE.Vector3(...its.size) };
}

/** How a piece is held up where the pack put it: by the floor, by what is under it, by what it is in, or by a wall. */
function readSource(node: THREE.Object3D, boxes: ReadonlyMap<THREE.Object3D, THREE.Box3>, floorY: number): Source {
    const box = boxes.get(node)!;
    const middle = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const others = [...boxes].filter(([other, its]) => other !== node && !its.isEmpty());
    const ray = new THREE.Raycaster();
    const struck = (from: THREE.Vector3, way: THREE.Vector3, far: number, among: (other: THREE.Object3D) => boolean): { node: THREE.Object3D; distance: number } | null => {
        ray.set(from, way);
        ray.far = far;
        let best: { node: THREE.Object3D; distance: number } | null = null;
        for (const [other, its] of others) {
            if (!among(other) || !ray.ray.intersectsBox(its)) continue;
            const [hit] = ray.intersectObject(other, true);
            if (hit && (!best || hit.distance < best.distance)) best = { node: other, distance: hit.distance };
        }
        return best;
    };
    const wall = ([['back', 0], ['left', 90]] as const).map(([side, faces]) => {
        const way = side === 'back' ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(-1, 0, 0);
        const reach = (side === 'back' ? size.z : size.x) / 2;
        // Its edges too: behind the middle of a curtain is a window, and the wall it hangs on is round that.
        const along = (side === 'back' ? new THREE.Vector3(size.x, 0, 0) : new THREE.Vector3(0, 0, size.z)).multiplyScalar(0.46);
        const points = [middle, middle.clone().add(along), middle.clone().sub(along)]
            .flatMap(point => [point, point.clone().setY(middle.y + size.y * 0.46)]);
        const hit = points.map(point => struck(point, way, 12, other => /(^|_)Wall_?\d*(_\d+)*$/.test(other.name)))
            .reduce((least, each) => (each && (!least || each.distance < least.distance) ? each : least), null);
        return { faces, standoff: hit?.distance ?? reach, gap: hit ? hit.distance - reach : Number.POSITIVE_INFINITY };
    }).sort((a, b) => a.gap - b.gap)[0];
    const volume = (its: THREE.Box3): number => its.getSize(new THREE.Vector3()).toArray().reduce((all, side) => all * side, 1);
    /** Something smaller inside it, a plant on its lower board, is on it: never what holds it up. */
    const stoodIn = (its: THREE.Box3): boolean => volume(its) < volume(box) && box.clone().expandByScalar(0.05).containsPoint(its.getCenter(new THREE.Vector3()));
    const rest = {
        node, size, faces: wall.faces, standoff: Math.max(0.01, wall.standoff),
        anchor: new THREE.Vector3(middle.x, box.min.y - floorY, middle.z),
    };
    if (box.min.y - floorY < ON_FLOOR) return { ...rest, mount: 'stand', on: null };
    for (const [across, along] of [[0, 0], [0.25, 0.25], [-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25]]) {
        const under = struck(new THREE.Vector3(middle.x + size.x * across, box.min.y + 0.04, middle.z + size.z * along), DOWN, 0.12, other => boxes.get(other)!.min.y < box.min.y - 0.004 && !stoodIn(boxes.get(other)!));
        if (under) return { ...rest, mount: 'stand', on: isShell(under.node.name) ? null : under.node.name };
    }
    // A towel on its rail, a coat on its hook: held by whatever it hangs inside.
    // A card flat on the wall is the wall's, though a bed stands in front of it.
    const flat = wall.gap < 0.06 && (wall.faces === 0 ? size.z : size.x) < 0.12;
    const held = flat ? undefined : others
        .filter(([other, its]) => !isShell(other.name) && !/curtain|blind/i.test(other.name) && its.clone().expandByScalar(0.05).containsPoint(middle) && volume(its) > volume(box))
        .sort((a, b) => volume(a[1]) - volume(b[1]))[0];
    if (held) return { ...rest, mount: 'stand', on: held[0].name };
    if (wall.gap >= NEAR_WALL && !/curtain|blind/i.test(node.name)) {
        if (!/shelf|painting|picture|poster|mirror|clock/i.test(node.name)) return { ...rest, mount: 'free', on: null };
        // Only a wall holds a picture or a shelf up. Its own may be one the pack drew no back to, on the
        // room's open side, or left out: the way it is thin is the way it hangs.
        const deep = size.z < size.x ? 'z' : 'x';
        const out = new THREE.Vector3(deep === 'x' ? 1 : 0, 0, deep === 'z' ? 1 : 0);
        const open = struck(middle, out, size[deep] / 2 + NEAR_WALL, other => /(^|_)Wall_?\d*(_\d+)*$/.test(other.name));
        const faces = (deep === 'x' ? 90 : 0) + (open ? 180 : 0);
        return { ...rest, faces, standoff: size[deep] / 2 + 0.01, mount: 'wall', on: null };
    }
    // Hung on something that itself hangs there: a basket on its pegboard.
    const reach = (wall.faces === 0 ? size.z : size.x) / 2;
    const behind = struck(middle, wall.faces === 0 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(-1, 0, 0), reach + 0.05, other => !isShell(other.name) && volume(boxes.get(other)!) > volume(box));
    return { ...rest, mount: 'wall', on: behind && /board|rack|rail|shelf|grid/i.test(behind.node.name) ? behind.node.name : null };
}

/** The yard as a room file would have it: a floor to walk and to stand things on, in two so that neither is taken for the whole file. It is seen only where the camp is not drawn round it. */
export function yardGround({ w, d, around }: YardPlot): THREE.Group {
    const root = new THREE.Group();
    const lawn = new THREE.MeshStandardMaterial({ name: 'pack-yard-lawn', color: 0x7fae5a, roughness: 1, visible: !around });
    for (const half of [0, 1]) {
        const floor = new THREE.Group();
        floor.name = `Yard_Floor_${half + 1}`;
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d / 2).rotateX(-Math.PI / 2), lawn);
        mesh.name = 'mesh_0';
        mesh.position.set(ROOM_PLOT.minX + w / 2, 0, ROOM_PLOT.minZ + (d * (2 * half + 1)) / 4);
        floor.add(mesh);
        root.add(floor);
    }
    return root;
}
