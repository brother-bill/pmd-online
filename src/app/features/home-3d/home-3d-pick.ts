import * as THREE from 'three';

import type { Cell } from '../../shared/lib/home/placement';
import { gridToWorld } from '../../shared/lib/three/grid-world';
import { home3dPickCell, home3dShell, type Home3dRoomShape } from './home-3d-layout';

/** A client-px box: the canvas's `getBoundingClientRect()`. */
export interface Home3dViewRect {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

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

    /** The cell under client point (x, y) on a canvas at `rect`, or null. */
    pick(camera: THREE.Camera, room: Home3dRoomShape, rect: Home3dViewRect, clientX: number, clientY: number): Cell | null {
        if (rect.width <= 0 || rect.height <= 0) return null;
        this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1));
        this.raycaster.setFromCamera(this.ndc, camera);
        return home3dPickCell(room, this.raycaster.ray);
    }

    /**
     * Where a cell's centre lands on screen, in client px — the inverse, for
     * the e2e seam (`__pmdTestApi.home3d.cellToClient`), which clicks a cell
     * the way a player would. The wall row's centre is half way up its face.
     */
    project(camera: THREE.Camera, room: Home3dRoomShape, rect: Home3dViewRect, cell: Cell): { x: number; y: number } {
        const shell = home3dShell(room);
        if (cell.y <= 0 && !shell.outdoors) {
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
