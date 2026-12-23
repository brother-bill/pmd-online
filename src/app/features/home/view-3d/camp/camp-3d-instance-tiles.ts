import * as THREE from 'three';

/** One instanced attribute as its scatter holds it: four numbers an instance. */
export interface TiledAttribute {
    readonly name: string;
    readonly array: Float32Array | Uint8Array;
    readonly normalized: boolean;
}

/** What every tile of a layer shares. */
export interface InstanceTilesOptions {
    readonly name: string;
    readonly strip: { readonly position: Float32Array; readonly index: Uint16Array; /** The same, simpler, drawn past `thin.simpleFrom`. */ readonly far: Uint16Array };
    readonly material: THREE.MeshLambertMaterial;
    /** A tile's side, world units. */
    readonly size: number;
    /** How far an instance can reach off its root, world units: sideways and up. */
    readonly margin: { readonly side: number; readonly up: number };
    /** How it thins with distance from the lens: the shader widens what is left (`patchBladeShader`). */
    readonly thin: InstanceThin;
    /** Told the share of what is laid that the setting shows, for the shader. */
    readonly share: { value: number };
}

/** All of a layer is drawn up to `near` units from the lens, and past it `(near / distance) ^ power` of it, never less than `floor`. */
export interface InstanceThin {
    readonly near: number;
    readonly power: number;
    readonly floor: number;
    readonly simpleFrom: number;
}

/** The share of a layer drawn this far from the lens. */
export function thinShare({ near, power, floor }: InstanceThin, distance: number): number {
    return Math.max(floor, Math.min(1, (near / Math.max(distance, 1e-3)) ** power));
}

/** An instance's place in its tile is kept in whole turns of its root's fourth number: this many. */
export const RANKS = 512;
const TURN = Math.PI * 2;

export type InstanceTileMesh = THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshLambertMaterial>;

interface Tile {
    readonly mesh: InstanceTileMesh;
    /** The layer's instance numbers standing here, ascending. */
    readonly order: Uint32Array;
    /** How many of them the setting shows. */
    shown: number;
}

/** How many of `order` (ascending) are under `n`. */
function under(order: Uint32Array, n: number): number {
    let low = 0;
    let high = order.length;
    while (low < high) {
        const mid = (low + high) >> 1;
        if (order[mid] < n) low = mid + 1;
        else high = mid;
    }
    return low;
}

/** The GPU has its copy: the page's is let go (the scatter keeps the one a denser setting is laid from). */
function letGo(this: THREE.BufferAttribute): void {
    this.array = new (this.array.constructor as Float32ArrayConstructor)(0);
}

/**
 * One instanced layer spread over a whole field (a lawn's blades), cut into
 * square tiles of ground, each its own draw with its own bounds, so three's
 * frustum culling skips the tiles off screen. One draw for the field could
 * only be culled whole, so every blade was run through the vertex shader
 * every frame, wherever the camera looked.
 *
 * The instances stay a stream: tile by tile they keep their order, so
 * `show(n)` draws exactly the stream's first `n`, whatever the tiles.
 * `mesh` is the fullest tile and carries the others as its children: hiding
 * it hides the layer.
 *
 * A tile far from the lens draws only the first of its instances, each of
 * the simpler strip (`thin`), set as it is drawn. The shader works out the
 * same share an instance at a time, from its place in the tile, so they
 * shrink away one by one and no tile's edge shows.
 */
export class InstanceTiles {
    readonly mesh: InstanceTileMesh;
    private tiles: Tile[] = [];
    private drawn = 0;
    private laid = 0;
    private readonly lens = new THREE.Vector3();
    private readonly position: THREE.BufferAttribute;
    private readonly normal: THREE.BufferAttribute;
    private readonly index: THREE.BufferAttribute;

    constructor(private readonly options: InstanceTilesOptions, attributes: readonly TiledAttribute[]) {
        const { position, index, far } = options.strip;
        this.position = new THREE.BufferAttribute(position, 3);
        // Never read (the shader makes each blade's normal), but three flat-shades
        // a Lambert geometry with no normal, and that drops the varying the blade's lives in.
        this.normal = new THREE.BufferAttribute(new Float32Array(position.length), 3);
        this.index = new THREE.BufferAttribute(Uint16Array.from([...index, ...far]), 1);
        // One instance's room, undrawn, so the layer can be compiled before anything is laid.
        this.mesh = this.tileMesh(this.geometry(attributes, new Uint32Array(1)));
        this.mesh.visible = false;
    }

    /** Lay the first `count` instances out over the tiles, in place of what was laid before. `attributes[0]` is the root: x, y, z first. */
    lay(attributes: readonly TiledAttribute[], count: number): void {
        const root = attributes[0].array;
        const { size, margin } = this.options;
        const cells = new Map<string, number[]>();
        for (let i = 0; i < count; i++) {
            const key = `${Math.floor(root[i * 4] / size)},${Math.floor(root[i * 4 + 2] / size)}`;
            const cell = cells.get(key);
            if (cell) cell.push(i);
            else cells.set(key, [i]);
        }
        for (const { mesh } of this.tiles) if (mesh !== this.mesh) mesh.removeFromParent();
        this.disposeGeometry();
        this.tiles = [...cells.values()].sort((a, b) => b.length - a.length).map((cell, n) => {
            const order = Uint32Array.from(cell);
            const geometry = this.geometry(attributes, order);
            const box = new THREE.Box3();
            const at = new THREE.Vector3();
            for (const i of cell) box.expandByPoint(at.set(root[i * 4], root[i * 4 + 1], root[i * 4 + 2]));
            box.min.x -= margin.side;
            box.min.z -= margin.side;
            box.max.x += margin.side;
            box.max.z += margin.side;
            box.max.y += margin.up;
            geometry.boundingBox = box;
            geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
            if (n === 0) {
                this.mesh.geometry = geometry;
                return this.thinned({ mesh: this.mesh, order, shown: 0 });
            }
            const mesh = this.tileMesh(geometry);
            this.mesh.add(mesh);
            return this.thinned({ mesh, order, shown: 0 });
        });
        this.laid = count;
    }

    /** Draw the stream's first `count`, each tile its share. */
    show(count: number): void {
        this.drawn = count;
        this.options.share.value = this.laid ? Math.min(1, count / this.laid) : 1;
        for (const tile of this.tiles) {
            const { mesh, order } = tile;
            tile.shown = mesh.geometry.instanceCount = under(order, count);
            mesh.visible = tile.shown > 0;
        }
        // The carrier stands for the layer: shown while any tile draws.
        this.mesh.visible = count > 0;
    }

    /** Instances drawn now, on screen or not. */
    get count(): number {
        return this.mesh.visible ? this.drawn : 0;
    }

    dispose(): void {
        this.disposeGeometry();
    }

    /** Draw no more of a tile than its nearest corner to the lens needs. */
    private thinned(tile: Tile): Tile {
        const { strip, thin } = this.options;
        tile.mesh.onBeforeRender = (_renderer, _scene, camera) => {
            const { geometry } = tile.mesh;
            const distance = geometry.boundingBox!.distanceToPoint(this.lens.setFromMatrixPosition(camera.matrixWorld));
            geometry.instanceCount = Math.ceil(tile.shown * thinShare(thin, distance));
            if (distance < thin.simpleFrom) geometry.setDrawRange(0, strip.index.length);
            else geometry.setDrawRange(strip.index.length, strip.far.length);
        };
        return tile;
    }

    private disposeGeometry(): void {
        this.mesh.geometry.dispose();
        for (const { mesh } of this.tiles) mesh.geometry.dispose();
    }

    private tileMesh(geometry: THREE.InstancedBufferGeometry): InstanceTileMesh {
        const mesh = new THREE.Mesh(geometry, this.options.material);
        mesh.name = this.options.name;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        return mesh;
    }

    /** The strip, shared, with each attribute's rows for the instances in `order`. */
    private geometry(attributes: readonly TiledAttribute[], order: Uint32Array): THREE.InstancedBufferGeometry {
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.setAttribute('position', this.position);
        geometry.setAttribute('normal', this.normal);
        geometry.setIndex(this.index);
        geometry.setDrawRange(0, this.options.strip.index.length);
        for (const { name, array, normalized } of attributes) {
            const rows = new (array.constructor as Float32ArrayConstructor)(order.length * 4);
            for (let n = 0; n < order.length; n++) {
                for (let c = 0; c < 4; c++) rows[n * 4 + c] = array[order[n] * 4 + c] ?? 0;
            }
            if (attributes[0].name === name) for (let n = 0; n < order.length; n++) rows[n * 4 + 3] += TURN * Math.floor((n / order.length) * RANKS);
            const attribute = new THREE.InstancedBufferAttribute(rows, 4, normalized);
            attribute.onUpload(letGo);
            geometry.setAttribute(name, attribute);
        }
        geometry.instanceCount = 0;
        return geometry;
    }
}
