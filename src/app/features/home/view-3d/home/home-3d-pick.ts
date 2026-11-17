import * as THREE from 'three';

import type { Cell, PlacedItem } from '../../../../shared/lib/home-layout/placement';
import { snapPlacementCoord, type PlacementMode } from '../../../../shared/lib/home-snapshot/placement-pose';
import { gridToWorld } from '../../../../shared/lib/three/grid-world';
import { home3dBoxPixels } from './home-3d-box';
import { home3dPickCell, home3dShell, type Home3dRoomShape } from './home-3d-layout';

/** A client-px box: the canvas's `getBoundingClientRect()`. */
export interface Home3dViewRect {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

/** What a pointer is over: the cell to act on, and the standing piece drawn there (null: the floor or the wall). */
export interface Home3dPick {
    readonly cell: Cell;
    readonly instanceId: string | null;
}

/** The room as the piece pick reads it: its shape, and where each placement is anchored. */
export type Home3dPickRoom = Home3dRoomShape & { readonly placed: readonly Pick<PlacedItem, 'instanceId' | 'x' | 'y'>[] };

/**
 * Pointer → cell in the 3D room (ticket #1583, step 3): the codebase's first
 * `THREE.Raycaster`. The raycaster turns a pointer into a world ray from the
 * camera; `home3dPickCell` (three-free, beside the room's layout) turns the
 * ray into a cell. Nothing here knows what a cell may hold — the cell goes
 * to the same `HomeEditorStore` calls the 2D scene's pointer makes.
 */
export class Home3dPicker {
    private readonly raycaster = new THREE.Raycaster();
    private readonly ndc = new THREE.Vector2();
    private readonly point = new THREE.Vector3();
    private readonly hits: THREE.Intersection[] = [];

    /**
     * The floor or wall cell under client point (x, y) on a canvas at `rect`, or null. Pieces are not seen.
     * `mode` is doc 73 §6's: the cell (`snap`), or a float cell on the placement quantum (`free`).
     */
    pick(camera: THREE.Camera, room: Home3dRoomShape, rect: Home3dViewRect, clientX: number, clientY: number, mode: PlacementMode = 'snap'): Cell | null {
        if (!this.aim(camera, rect, clientX, clientY)) return null;
        return home3dPickCell(room, this.raycaster.ray, mode);
    }

    /**
     * The standing piece under client point (x, y) — the nearest card,
     * turnaround or box in `pieces` (`Home3dRoom.standingPieces`, by
     * instance id) whose PICTURE is there, as `home3dOpaqueAt` samples it —
     * resolved to its placement's anchor cell. A miss, a see-through texel
     * or a piece the room no longer holds falls back to `pick`'s floor or
     * wall cell, with no piece.
     *
     * So the top of a tall card aims at the card, not at the floor cell
     * behind it, and the gap between a chair's legs is still the floor.
     *
     * A piece off the grid (doc 73) is anchored at a float cell: `snap`
     * answers the cell that anchor is in, which its footprint covers, and
     * `free` the anchor itself.
     */
    pickPiece(
        camera: THREE.Camera,
        room: Home3dPickRoom,
        rect: Home3dViewRect,
        clientX: number,
        clientY: number,
        pieces: ReadonlyMap<string, THREE.Object3D>,
        mode: PlacementMode = 'snap',
    ): Home3dPick | null {
        if (!this.aim(camera, rect, clientX, clientY)) return null;
        const hits = this.hits;
        hits.length = 0;
        for (const mesh of pieces.values()) {
            // Not drawn yet (its picture is still loading): nothing to click.
            if (!mesh.visible) continue;
            mesh.updateWorldMatrix(true, false);
            this.raycaster.intersectObject(mesh, false, hits);
        }
        hits.sort((a, b) => a.distance - b.distance);
        for (const hit of hits) {
            if (!home3dOpaqueAt(hit)) continue;
            const instanceId = pieceId(pieces, hit.object);
            const placed = instanceId === null ? undefined : room.placed.find(item => item.instanceId === instanceId);
            if (placed) {
                hits.length = 0;
                const cell = { x: snapPlacementCoord(placed.x, mode), y: snapPlacementCoord(placed.y, mode) };
                return { cell, instanceId: placed.instanceId };
            }
        }
        hits.length = 0;
        const cell = home3dPickCell(room, this.raycaster.ray, mode);
        return cell ? { cell, instanceId: null } : null;
    }

    private aim(camera: THREE.Camera, rect: Home3dViewRect, clientX: number, clientY: number): boolean {
        if (rect.width <= 0 || rect.height <= 0) return false;
        this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1));
        this.raycaster.setFromCamera(this.ndc, camera);
        return true;
    }

    /**
     * Where a cell's centre lands on screen, in client px — the inverse, for
     * the e2e seam (`__pmdTestApi.home3d.cellToClient`), which clicks a cell
     * the way a player would. The wall row's centre is half way up its face.
     */
    project(camera: THREE.Camera, room: Home3dRoomShape, rect: Home3dViewRect, cell: Cell): { x: number; y: number } {
        const shell = home3dShell(room);
        if (cell.y < 1 && !shell.outdoors) {
            const at = gridToWorld(shell.grid, cell.x + 0.5, 0);
            this.point.set(at.x, shell.faceHeight / 2, shell.wallZ);
        } else {
            const at = gridToWorld(shell.grid, cell.x + 0.5, cell.y + 0.5);
            this.point.set(at.x, 0, at.z);
        }
        this.point.project(camera);
        return {
            x: rect.left + ((this.point.x + 1) / 2) * rect.width,
            y: rect.top + ((1 - this.point.y) / 2) * rect.height,
        };
    }
}

function pieceId(pieces: ReadonlyMap<string, THREE.Object3D>, object: THREE.Object3D): string | null {
    for (const [instanceId, mesh] of pieces) if (mesh === object) return instanceId;
    return null;
}

/**
 * A texture's alpha, one byte a texel in picture rows top first — read once
 * per texture (`home3dBoxPixels`, the box atlas's own reader) and kept while
 * the texture lives. Null when it cannot be read (no 2D canvas, a tainted
 * image): that piece is then hit on its bounds.
 */
interface AlphaMask {
    readonly width: number;
    readonly height: number;
    readonly alpha: Uint8Array;
}

const ALPHA_MASKS = new WeakMap<THREE.Texture, AlphaMask | null>();

function alphaMask(texture: THREE.Texture): AlphaMask | null {
    if (ALPHA_MASKS.has(texture)) return ALPHA_MASKS.get(texture) ?? null;
    let mask: AlphaMask | null = null;
    try {
        const pixels = home3dBoxPixels(texture);
        const alpha = new Uint8Array(pixels.width * pixels.height);
        for (let i = 0; i < alpha.length; i++) alpha[i] = pixels.data[i * 4 + 3];
        mask = { width: pixels.width, height: pixels.height, alpha };
    } catch {
        mask = null;
    }
    ALPHA_MASKS.set(texture, mask);
    return mask;
}

const scratchUv = new THREE.Vector2();

/**
 * Is the piece's picture drawn where `hit` landed? The ALPHA is sampled at
 * the hit's uv against the material's own `alphaTest`, the cut the GPU
 * makes — so a click through a see-through texel (between a chair's legs,
 * round a plant's leaves) misses, as the eye says it should. A piece with
 * no picture (its tint, while art failed) or an unreadable one is solid
 * over its card or box bounds.
 */
export function home3dOpaqueAt(hit: THREE.Intersection): boolean {
    const material = (hit.object as THREE.Mesh).material;
    if (!material || Array.isArray(material) || !hit.uv) return true;
    const map = (material as THREE.MeshBasicMaterial).map;
    if (!map) return true;
    const mask = alphaMask(map);
    if (!mask || mask.width <= 0 || mask.height <= 0) return true;
    if (map.matrixAutoUpdate) map.updateMatrix();
    const uv = scratchUv.copy(hit.uv).applyMatrix3(map.matrix);
    // v runs up the picture; the mask's rows run down it.
    const x = Math.min(mask.width - 1, Math.max(0, Math.floor(uv.x * mask.width)));
    const y = Math.min(mask.height - 1, Math.max(0, Math.floor((1 - uv.y) * mask.height)));
    // The GPU's cut is the texel's alpha times the opacity against
    // `alphaTest`; a see-through piece scales both (`Home3dRoom.setSeeThrough`).
    return (mask.alpha[y * mask.width + x] / 255) * material.opacity >= material.alphaTest;
}
