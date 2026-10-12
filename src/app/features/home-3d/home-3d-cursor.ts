import * as THREE from 'three';

import { HOME_3D } from '../../shared/config/home-3d.config';
import { disposeObject } from '../../shared/lib/three/dispose-object';
import type { Home3dImageArt } from './home-3d-art';
import { cardYaw, home3dShell, type Home3dCursorRect, type Home3dPiece, type Home3dRoomShape } from './home-3d-layout';
import { home3dPieceMesh, type Home3dTextureSource } from './home-3d-room';

/** What the cursor shows: the editor's cursor, footprint and verdict, and the piece in hand. */
export interface Home3dCursorState {
    readonly rect: Home3dCursorRect;
    /** The store's verdict on placing here; true with empty hands (nothing to refuse). */
    readonly valid: boolean;
    /** The piece in hand where it would stand, or null with empty hands. */
    readonly ghost: { readonly piece: Home3dPiece; readonly art: Home3dImageArt | null } | null;
}

const WHITE = 0xffffff;
const BLACK = 0x000000;
/** The black band each side of the white line, in units of the line's width. */
const BAND = 3;

interface Bar {
    readonly white: THREE.Mesh;
    readonly black: THREE.Mesh;
}

/**
 * The editor's cursor in the 3D room (ticket #1583, step 3), drawn from
 * `HomeEditorStore` and nothing else — the 2D scene's cursor is the same
 * store read another way.
 *
 * - **The outline** is a rectangle on the floor around the footprint (on
 *   the wall's face for the wall row): a white line `HOME_3D.cursor.linePx`
 *   CSS px wide with a black band either side, re-measured every frame so it
 *   stays that many pixels at any zoom. White-on-black holds 3:1 against
 *   any floor (WCAG 1.4.11, 2.4.11), and it is drawn over everything, so a
 *   table in front of the cell cannot hide where the cursor is.
 * - **A refused cell** is crossed out with the same two-tone line, so the
 *   verdict is a shape and not a colour (1.4.1). The words are the editor
 *   panel's ("Blocked: …"), as in 2D.
 * - **The ghost** is the piece in hand, see-through, standing where it
 *   would be placed: a card turned to the camera like the room's cards, or
 *   a box like the room's boxes (`home3dPieceMesh` draws both).
 */
export class Home3dCursor {
    readonly group = new THREE.Group();
    private readonly floorUnit = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    private readonly wallUnit = new THREE.PlaneGeometry(1, 1);
    private readonly whiteMaterial = cursorMaterial(WHITE);
    private readonly blackMaterial = cursorMaterial(BLACK);
    /** Four edges, then the two strokes of the cross. */
    private readonly bars: Bar[] = [];
    private state: Home3dCursorState | null = null;
    private ghostKey = '';
    private ghost: THREE.Mesh | null = null;
    private ghostPiece: Home3dPiece | null = null;
    /** The back wall's face: fixed for this cursor's life (a different shell builds a new cursor). */
    private readonly wallZ: number;
    private disposed = false;

    constructor(
        room: Home3dRoomShape,
        private readonly textures: Home3dTextureSource,
    ) {
        this.wallZ = home3dShell(room).wallZ;
        this.group.name = 'home-3d-cursor';
        for (let i = 0; i < 6; i++) {
            const black = new THREE.Mesh(this.floorUnit, this.blackMaterial);
            const white = new THREE.Mesh(this.floorUnit, this.whiteMaterial);
            // Over everything, black first: the outline is never hidden.
            black.renderOrder = 1000;
            white.renderOrder = 1001;
            black.name = `home-3d-cursor-band:${i}`;
            white.name = `home-3d-cursor-line:${i}`;
            this.group.add(black, white);
            this.bars.push({ white, black });
        }
        this.group.visible = false;
    }

    /** Show the editor's cursor, or hide it (null: the editor shows no cursor). */
    set(state: Home3dCursorState | null): void {
        if (this.disposed) return;
        this.state = state;
        this.group.visible = state !== null;
        const ghost = state?.ghost ?? null;
        // A box turns its vertices; a turnaround selects a different strip
        // frame. Both need a new ghost even with a square footprint.
        const turn = ghost && (ghost.piece.kind === 'box' || ghost.piece.kind === 'turnaround') ? `:r${ghost.piece.rot}` : '';
        const key = ghost ? `${ghost.piece.furnitureId}:${ghost.piece.kind}:${ghost.piece.w}x${ghost.piece.h}:${ghost.piece.flipX}${turn}` : '';
        if (key !== this.ghostKey) {
            if (this.ghost) disposeObject(this.ghost);
            this.ghost = null;
            this.ghostKey = key;
            if (ghost) {
                const mesh = home3dPieceMesh(ghost.piece, ghost.art, this.textures, () => this.ghost === mesh, {
                    opacity: HOME_3D.cursor.ghostOpacity,
                });
                mesh.name = 'home-3d-ghost';
                mesh.renderOrder = 999;
                this.ghost = mesh;
                this.group.add(mesh);
            }
        }
        this.ghostPiece = ghost?.piece ?? null;
        if (this.ghost && this.ghostPiece) this.ghost.position.set(this.ghostPiece.x, this.ghostPiece.y, this.ghostPiece.z);
    }

    /** Is a refused cell crossed out right now? */
    get crossed(): boolean {
        return this.group.visible && this.state !== null && !this.state.valid;
    }

    /** The ghost's mesh, for a spec. */
    get ghostMesh(): THREE.Mesh | null {
        return this.ghost;
    }

    /**
     * Lay the lines out for this frame: `worldPerPx` is how many world units
     * one CSS px spans at the cursor, so a line is the same width on screen
     * near and far. The ghost card or turnaround turns to the camera.
     */
    frame(worldPerPx: number, cameraX: number, cameraZ: number): void {
        const state = this.state;
        if (!state || this.disposed) return;
        const line = HOME_3D.cursor.linePx * worldPerPx;
        const band = line * BAND;
        const { rect } = state;
        const width = rect.u1 - rect.u0;
        const depth = rect.v1 - rect.v0;
        const midU = (rect.u0 + rect.u1) / 2;
        const midV = (rect.v0 + rect.v1) / 2;
        const edges: [number, number, number, number][] = [
            [midU, rect.v0, width + band, 0],
            [midU, rect.v1, width + band, 0],
            [rect.u0, midV, depth + band, Math.PI / 2],
            [rect.u1, midV, depth + band, Math.PI / 2],
        ];
        edges.forEach(([u, v, length, angle], i) => this.place(this.bars[i], rect.surface, u, v, length, line, angle));
        const diagonal = Math.hypot(width, depth);
        const slope = Math.atan2(depth, width);
        const cross = !state.valid;
        this.place(this.bars[4], rect.surface, midU, midV, diagonal, line, slope, cross);
        this.place(this.bars[5], rect.surface, midU, midV, diagonal, line, -slope, cross);
        if (this.ghost && this.ghostPiece && ['card', 'turnaround'].includes(this.ghostPiece.kind)) {
            this.ghost.rotation.y = cardYaw(this.ghostPiece.x, this.ghostPiece.z, cameraX, cameraZ);
        }
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        if (this.ghost) disposeObject(this.ghost);
        this.ghost = null;
        this.group.removeFromParent();
        this.floorUnit.dispose();
        this.wallUnit.dispose();
        this.whiteMaterial.dispose();
        this.blackMaterial.dispose();
    }

    /**
     * One two-tone bar centred on (u, v) of its surface, `length` long, the
     * white line `line` wide in a black band `BAND` times that, turned by
     * `angle` from the u axis towards v.
     */
    private place(bar: Bar, surface: Home3dCursorRect['surface'], u: number, v: number, length: number, line: number, angle: number, visible = true): void {
        const lift = HOME_3D.cursor.lift;
        const wallZ = this.wallZ;
        for (const [mesh, width] of [
            [bar.black, line * BAND],
            [bar.white, line],
        ] as const) {
            mesh.visible = visible;
            if (!visible) continue;
            if (surface === 'floor') {
                mesh.geometry = this.floorUnit;
                mesh.position.set(u, lift, v);
                mesh.rotation.set(0, -angle, 0);
                mesh.scale.set(length, 1, width);
            } else {
                mesh.geometry = this.wallUnit;
                mesh.position.set(u, v, wallZ + lift);
                // On the wall, v runs UP, so the angle turns towards +y.
                mesh.rotation.set(0, 0, angle);
                mesh.scale.set(length, width, 1);
            }
        }
    }
}

function cursorMaterial(color: number): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
}
