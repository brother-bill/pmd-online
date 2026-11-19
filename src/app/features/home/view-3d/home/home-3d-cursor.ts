import * as THREE from 'three';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { contactShadowTexture } from '../../../../shared/lib/three/contact-shadows';
import { disposeObject } from '../../../../shared/lib/three/dispose-object';
import type { Home3dImageArt } from './home-3d-art';
import { home3dShell, type Home3dCells, type Home3dCursorRect, type Home3dPiece, type Home3dRoomShape } from './home-3d-layout';
import { home3dPieceMesh, home3dTurnKey, type Home3dTextureSource } from './home-3d-room';

/** What the cursor shows: the editor's cursor, footprint and verdict, and the piece in hand. */
export interface Home3dCursorState {
    readonly rect: Home3dCursorRect;
    /** The store's verdict on placing here; true with empty hands (nothing to refuse). */
    readonly valid: boolean;
    /** The piece in hand where it would stand, or null with empty hands. */
    readonly ghost: { readonly piece: Home3dPiece; readonly art: Home3dImageArt | null } | null;
    /**
     * The cells the outline covers: what stands ON them is the cursor's
     * subject, never in its way (`Home3dScene`'s see-through). Absent: none.
     */
    readonly cells?: Home3dCells;
    /** Empty hands: the piece the outline snapped to (`home3dEmptyHandCursor`), if any. */
    readonly target?: string | null;
}

const WHITE = 0xffffff;
const BLACK = 0x000000;
/** The black band each side of the white line, in units of the line's width. */
const BAND = 3;
/** The blocked fill's stripe tile, texels a side: one diagonal stripe crosses it. */
const HATCH_TEXELS = 16;
/** The share of the tile the stripe covers. */
const HATCH_SHARE = 0.4;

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
 * - **Where it lands**, with a piece in hand: the outline is filled, solid
 *   green where it fits and red stripes where it is refused — a shape as
 *   well as a colour (1.4.1), as the 2D editor's fill is a colour. The
 *   ghost casts the room's contact shadow, and a wall or tabletop piece,
 *   which casts none, hangs a thin two-tone line down to the floor, so
 *   its height reads against the floor it is over.
 *
 * Every part is one of a fixed set of meshes, built once and laid out each
 * frame over the cursor's two unit planes: no frame allocates a mesh.
 */
export class Home3dCursor {
    readonly group = new THREE.Group();
    private readonly floorUnit = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    private readonly wallUnit = new THREE.PlaneGeometry(1, 1);
    private readonly whiteMaterial = cursorMaterial(WHITE);
    private readonly blackMaterial = cursorMaterial(BLACK);
    /** Four edges, then the two strokes of the cross. */
    private readonly bars: Bar[] = [];
    /** The line from a wall or tabletop ghost down to the floor. */
    private readonly drop: Bar;
    private readonly hatch = hatchTexture();
    private readonly fitsMaterial: THREE.MeshBasicMaterial;
    private readonly blockedMaterial: THREE.MeshBasicMaterial;
    /** The footprint's fill: one mesh, its material the verdict's. */
    private readonly fill: THREE.Mesh;
    /** The ghost's soft blob, the room's own (`contactShadowTexture`). */
    private readonly shadowUnit = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    private readonly shadowFalloff = contactShadowTexture();
    private readonly shadowMaterial = new THREE.MeshBasicMaterial({
        color: BLACK,
        alphaMap: this.shadowFalloff,
        transparent: true,
        opacity: HOME_3D.shadowAlpha,
        depthWrite: false,
    });
    /** The ghost's contact shadow. */
    private readonly shadow: THREE.Mesh;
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
        this.drop = {
            black: new THREE.Mesh(this.wallUnit, this.blackMaterial),
            white: new THREE.Mesh(this.wallUnit, this.whiteMaterial),
        };
        this.drop.black.renderOrder = 1000;
        this.drop.white.renderOrder = 1001;
        this.drop.black.name = 'home-3d-drop-band';
        this.drop.white.name = 'home-3d-drop-line';
        this.group.add(this.drop.black, this.drop.white);

        const { fill } = HOME_3D.cursor;
        this.fitsMaterial = fillMaterial(fill.fits.colour, fill.fits.opacity, null);
        this.blockedMaterial = fillMaterial(fill.blocked.colour, fill.blocked.opacity, this.hatch);
        this.fill = new THREE.Mesh(this.floorUnit, this.fitsMaterial);
        this.fill.name = 'home-3d-cursor-fill';
        // Under the ghost (999) and the outline, over the room.
        this.fill.renderOrder = 998;
        this.shadow = new THREE.Mesh(this.shadowUnit, this.shadowMaterial);
        this.shadow.name = 'home-3d-ghost-shadow';
        this.group.add(this.fill, this.shadow);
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
        const turn = ghost ? home3dTurnKey(ghost.piece) : '';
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
        const contact = this.ghostPiece && 'shadow' in this.ghostPiece ? this.ghostPiece.shadow : null;
        this.shadow.visible = contact !== null;
        if (contact) {
            this.shadow.position.set(contact.x, HOME_3D.floorLift.shadow, contact.z);
            this.shadow.scale.set(contact.w, 1, contact.d);
            this.shadow.rotation.y = contact.yaw ?? 0;
        }
        this.fill.visible = state !== null && this.ghostPiece !== null;
        this.fill.material = state?.valid === false ? this.blockedMaterial : this.fitsMaterial;
        if (state) this.layFill(state.rect);
    }

    /** Is a refused cell crossed out right now? */
    get crossed(): boolean {
        return this.group.visible && this.state !== null && !this.state.valid;
    }

    /** The ghost's mesh, for a spec. */
    get ghostMesh(): THREE.Mesh | null {
        return this.ghost;
    }

    /** The ghost's contact shadow, while it casts one — for a spec. */
    get ghostShadow(): THREE.Mesh | null {
        return this.group.visible && this.shadow.visible ? this.shadow : null;
    }

    /** The footprint's fill, while a piece is in hand — for a spec. */
    get fillMesh(): THREE.Mesh | null {
        return this.group.visible && this.fill.visible ? this.fill : null;
    }

    /** The drop line's white stroke, while it shows — for a spec. */
    get dropLine(): THREE.Mesh | null {
        return this.group.visible && this.drop.white.visible ? this.drop.white : null;
    }

    /**
     * Lay the lines out for this frame: `worldPerPx` is how many world units
     * one CSS px spans at the cursor, so a line is the same width on screen
     * near and far. The ghost card or turnaround faces the view plane, at
     * the camera's `yaw`, as the placed cards do (`Home3dRoom.faceView`).
     */
    frame(worldPerPx: number, yaw: number): void {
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
            this.ghost.rotation.y = yaw;
        }
        this.layDrop(this.ghostPiece, HOME_3D.cursor.dropLinePx * worldPerPx, yaw);
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        if (this.ghost) disposeObject(this.ghost);
        this.ghost = null;
        this.group.removeFromParent();
        this.floorUnit.dispose();
        this.wallUnit.dispose();
        this.shadowUnit.dispose();
        this.shadowFalloff.dispose();
        this.whiteMaterial.dispose();
        this.blackMaterial.dispose();
        this.fitsMaterial.dispose();
        this.blockedMaterial.dispose();
        this.shadowMaterial.dispose();
        this.hatch.dispose();
    }

    /** The fill over the footprint, its stripes `stripesPerCell` to a cell whatever its size. */
    private layFill(rect: Home3dCursorRect): void {
        const width = rect.u1 - rect.u0;
        const depth = rect.v1 - rect.v0;
        const midU = (rect.u0 + rect.u1) / 2;
        const midV = (rect.v0 + rect.v1) / 2;
        const lift = HOME_3D.cursor.lift;
        if (rect.surface === 'floor') {
            this.fill.geometry = this.floorUnit;
            this.fill.position.set(midU, lift, midV);
            this.fill.scale.set(width, 1, depth);
        } else {
            this.fill.geometry = this.wallUnit;
            this.fill.position.set(midU, midV, this.wallZ + lift);
            this.fill.scale.set(width, depth, 1);
        }
        const stripes = HOME_3D.cursor.fill.stripesPerCell / HOME_3D.cellWorld;
        this.hatch.repeat.set(width * stripes, depth * stripes);
    }

    /**
     * A wall piece's line runs down the wall's face from its bottom edge; a
     * tabletop piece's from its feet, turned to the view plane like its card.
     * A piece that already stands on the floor has none.
     */
    private layDrop(piece: Home3dPiece | null, line: number, yaw: number): void {
        let from: { x: number; y: number; z: number; yaw: number } | null = null;
        if (piece?.kind === 'wall') from = { x: piece.x, y: piece.y - piece.h / 2, z: this.wallZ + HOME_3D.cursor.lift, yaw: 0 };
        else if ((piece?.kind === 'card' || piece?.kind === 'turnaround') && piece.surface) from = { x: piece.x, y: piece.y, z: piece.z, yaw };
        const show = from !== null && from.y > 0;
        for (const [mesh, width] of [
            [this.drop.black, line * BAND],
            [this.drop.white, line],
        ] as const) {
            mesh.visible = show;
            if (!from || !show) continue;
            mesh.position.set(from.x, from.y / 2, from.z);
            mesh.rotation.set(0, from.yaw, 0);
            mesh.scale.set(width, from.y, 1);
        }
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

/** The footprint's fill: over the room like the outline, see-through, striped when `map` is the hatch. */
function fillMaterial(color: number, opacity: number, map: THREE.Texture | null): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({
        color,
        map,
        transparent: true,
        opacity,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
    });
}

/** One diagonal stripe across a square tile, white where it is and clear elsewhere, to be repeated. */
function hatchTexture(): THREE.DataTexture {
    const size = HATCH_TEXELS;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const on = (x + y) % size < size * HATCH_SHARE;
            data.set([255, 255, 255, on ? 255 : 0], (y * size + x) * 4);
        }
    }
    const texture = new THREE.DataTexture(data, size, size);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
}
