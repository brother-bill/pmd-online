import * as THREE from 'three';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { contactShadowTexture } from '../../../../shared/lib/three/contact-shadows';
import { disposeObject } from '../../../../shared/lib/three/dispose-object';
import { isOutlineMesh } from '../../../../shared/lib/three/object-outline';
import { MODEL_FILE } from '../../../../shared/lib/three/pmd-model-library';
import type { PlacedItem } from '../../../../shared/lib/home-layout/placement';
import type { Home3dImageArt } from './home-3d-art';
import { home3dShell, type Home3dCells, type Home3dCursorRect, type Home3dPiece, type Home3dRoomShape } from './home-3d-layout';
import { home3dPieceMesh, home3dTurnKey, type Home3dTextureSource } from './home-3d-room';

/** What the cursor shows: the editor's cursor, footprint and verdict, and the piece in hand. */
export interface Home3dCursorState {
    readonly rect: Home3dCursorRect;
    /** The store's verdict on placing here; true with empty hands (nothing to refuse). */
    readonly valid: boolean;
    /**
     * The piece in hand where it would stand, or null with empty hands:
     * its picture (`piece`, `art`) and the placement it would be written
     * as (`item`), which is what the view's ghost model is stood from
     * (`Home3dGhostModels`). No `item`: the picture alone.
     */
    readonly ghost: { readonly piece: Home3dPiece; readonly art: Home3dImageArt | null; readonly item?: PlacedItem } | null;
    /**
     * The cells the outline covers: what stands ON them is the cursor's
     * subject, never in its way (`Home3dScene`'s see-through). Absent: none.
     */
    readonly cells?: Home3dCells;
    /** Empty hands: the piece the outline snapped to (`home3dEmptyHandCursor`), if any. */
    readonly target?: string | null;
}

/**
 * The model the piece in hand stands as in one view (owner playtest
 * 2026-11-21: a lifted piece switched "from 3d to 2d"), stood exactly as
 * that view stands the placed piece, so the ghost IS the placed piece.
 */
export interface Home3dGhostModel {
    /**
     * Its identity as drawn, never its position: the same key is the same
     * model, only moved (`place`); a new key (a turn, another stage of a
     * bed, another piece) asks again.
     */
    readonly key: string;
    /**
     * The model stood in the cursor's space, or null when the view has none
     * for it (a placeholder slot, a miss): the ghost is then the piece's
     * picture, as the placed piece is. What it hands back is a library
     * clone the cursor dresses in its own copies of the materials.
     */
    readonly stand: () => Promise<THREE.Object3D | null>;
    /** Move the stood model to this placement, cursor space (a piece on a table onto its host's top). */
    readonly place: (model: THREE.Object3D) => void;
}

/**
 * The view's ghost model for a candidate placement, or null for a piece the
 * view draws as its picture (a decal, a row with no model slot, or a yard
 * piece in the room's yard, which stands only its flower beds as models).
 */
export type Home3dGhostModels = (item: PlacedItem) => Home3dGhostModel | null;

/** What the ghost is drawn as now: the view's model of the piece, its picture, or nothing. */
export type Home3dGhostKind = 'model' | 'picture' | null;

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
 *   would be placed, drawn as the view draws the placed piece: its MODEL
 *   wherever the view stands one (`Home3dGhostModels`), through lift,
 *   move, turn and a take from the bag, never its 2D picture (owner
 *   playtest 2026-11-21). The model is asked for when the piece comes into
 *   hand, and nothing stands until it answers (the room just stood it, so
 *   it is in the library); a turn keeps the model standing until the
 *   turned one lands. Only a piece the view draws as a picture (no slot,
 *   a placeholder, a miss) is a card turned to the camera or a box like
 *   the room's (`home3dPieceMesh`). Where it is refused it is tinted
 *   (`HOME_3D.cursor.ghostBlocked`), beside the fill's stripes and the cross.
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
    /** What stands for the piece in hand: its model (in `ghostCopies`), its picture's mesh, or nothing yet. */
    private ghost: THREE.Object3D | null = null;
    /** The ghost model's own copies of the library's materials; null while the ghost is a picture or nothing. */
    private ghostCopies: THREE.Material[] | null = null;
    /** The furniture the ghost stands for: a turn of the same piece keeps it until its replacement lands. */
    private ghostFurniture = '';
    /** Counts the model asks: only the latest one's answer stands. */
    private modelAsk = 0;
    /** The view's model for the piece in hand at the cursor now, or null. */
    private liveModel: Home3dGhostModel | null = null;
    /** Is the ghost tinted as refused? */
    private ghostTinted = false;
    /** Each tinted material's colour before the tint. */
    private readonly ghostBase = new WeakMap<THREE.Material, THREE.Color>();
    private readonly blockedTint = new THREE.Color(HOME_3D.cursor.ghostBlocked);
    private ghostPiece: Home3dPiece | null = null;
    /** The back wall's face: fixed for this cursor's life (a different shell builds a new cursor). */
    private readonly wallZ: number;
    private disposed = false;

    constructor(
        room: Home3dRoomShape,
        private readonly textures: Home3dTextureSource,
        /** The view's models for the piece in hand; absent, the ghost is always its picture. */
        private readonly ghostModels?: Home3dGhostModels,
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
        const model = ghost?.item && this.ghostModels ? this.ghostModels(ghost.item) : null;
        this.liveModel = model;
        // A box turns its vertices; a turnaround selects a different strip
        // frame. Both need a new ghost even with a square footprint.
        const turn = ghost ? home3dTurnKey(ghost.piece) : '';
        const picture = ghost ? `${ghost.piece.furnitureId}:${ghost.piece.kind}:${ghost.piece.w}x${ghost.piece.h}:${ghost.piece.flipX}${turn}` : '';
        const key = model ? `model:${model.key}` : picture;
        if (key !== this.ghostKey) {
            this.ghostKey = key;
            const furniture = ghost?.piece.furnitureId ?? '';
            // A turn or a re-dress of the same piece keeps its model up until the
            // replacement lands; another piece, a picture or empty hands drop it now.
            if (!model || furniture !== this.ghostFurniture || !this.ghostCopies) this.dropGhost();
            this.ghostFurniture = furniture;
            const ask = ++this.modelAsk;
            if (model) void this.askModel(model, ask);
            else if (ghost) this.standPicture(ghost.piece, ghost.art);
        }
        this.ghostPiece = ghost?.piece ?? null;
        this.placeGhost();
        this.tintGhost(state?.valid !== false);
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

    /** The ghost's picture mesh while it is drawn as its picture (null while a model stands for it), for a spec. */
    get ghostMesh(): THREE.Mesh | null {
        return this.ghost && !this.ghostCopies ? (this.ghost as THREE.Mesh) : null;
    }

    /** What stands for the piece in hand now, model or picture: what the see-through aims at. */
    get ghostObject(): THREE.Object3D | null {
        return this.ghost;
    }

    /** What the ghost is drawn as now: for the probe (`__pmdTestApi.home3d.state().ghostKind`) and a spec. */
    get ghostKind(): Home3dGhostKind {
        return !this.ghost ? null : this.ghostCopies ? 'model' : 'picture';
    }

    /** The library clones the ghost model stands as: what `PmdModelLibrary.releaseUnused` must keep. */
    ghostModelObjects(): THREE.Object3D[] {
        const out: THREE.Object3D[] = [];
        if (this.ghostCopies) this.ghost?.traverse(node => {
            if (node.userData[MODEL_FILE] !== undefined) out.push(node);
        });
        return out;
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
        if (this.ghost && !this.ghostCopies && this.ghostPiece && ['card', 'turnaround'].includes(this.ghostPiece.kind)) {
            this.ghost.rotation.y = yaw;
        }
        this.layDrop(this.ghostPiece, HOME_3D.cursor.dropLinePx * worldPerPx, yaw);
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.dropGhost();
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

    /**
     * One ask for the ghost's model. Only the latest ask's answer stands. A
     * model takes the ghost's place, see-through in its own copies of the
     * materials; no model (or a failed ask) stands the piece's picture, as
     * the view stands the placed piece then.
     */
    private async askModel(model: Home3dGhostModel, ask: number): Promise<void> {
        const stood = await model.stand().catch(() => null);
        if (this.disposed || ask !== this.modelAsk) return;
        this.dropGhost();
        const ghost = this.state?.ghost ?? null;
        if (stood) {
            this.ghostCopies = dressGhostModel(stood);
            stood.name = 'home-3d-ghost-model';
            this.ghost = stood;
            this.group.add(stood);
        } else if (ghost) {
            this.standPicture(ghost.piece, ghost.art);
        }
        this.placeGhost();
        this.tintGhost(this.state?.valid !== false);
    }

    /** The piece's picture as the ghost (`home3dPieceMesh`, see-through). */
    private standPicture(piece: Home3dPiece, art: Home3dImageArt | null): void {
        const mesh = home3dPieceMesh(piece, art, this.textures, () => this.ghost === mesh, {
            opacity: HOME_3D.cursor.ghostOpacity,
        });
        mesh.name = 'home-3d-ghost';
        mesh.renderOrder = 999;
        this.ghost = mesh;
        this.group.add(mesh);
    }

    /** The ghost where the piece in hand would stand now: a model by its view's rule, a picture on the piece's point. */
    private placeGhost(): void {
        const ghost = this.ghost;
        const piece = this.ghostPiece;
        if (!ghost || !piece) return;
        if (!this.ghostCopies) ghost.position.set(piece.x, piece.y, piece.z);
        else this.liveModel?.place(ghost);
    }

    /** Take the ghost down: a model's copies freed (its geometry is the library's), a picture freed whole. */
    private dropGhost(): void {
        const ghost = this.ghost;
        this.ghost = null;
        this.ghostTinted = false;
        if (!ghost) return;
        if (this.ghostCopies) {
            for (const material of this.ghostCopies) material.dispose();
            this.ghostCopies = null;
            ghost.removeFromParent();
        } else {
            disposeObject(ghost);
        }
    }

    /** Tint the ghost as refused (`HOME_3D.cursor.ghostBlocked`, a multiply), or give it its own colours back. */
    private tintGhost(valid: boolean): void {
        const tinted = !valid && this.ghost !== null;
        if (tinted === this.ghostTinted) return;
        this.ghostTinted = tinted;
        this.ghost?.traverse(node => {
            if (isOutlineMesh(node)) return;
            for (const material of [(node as THREE.Mesh).material ?? []].flat()) {
                const colour = (material as Partial<THREE.MeshBasicMaterial>).color;
                if (!colour?.isColor) continue;
                if (tinted) {
                    this.ghostBase.set(material, colour.clone());
                    colour.multiply(this.blockedTint);
                } else {
                    const base = this.ghostBase.get(material);
                    if (base) colour.copy(base);
                }
            }
        });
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

/**
 * A library clone made the ghost: every mesh in its own see-through copy of
 * each material (`HOME_3D.cursor.ghostOpacity`, the cut scaled with it as a
 * picture's is), drawn after the room and casting nothing. Returns the
 * copies, which are the cursor's to free; the geometry stays the library's.
 */
function dressGhostModel(model: THREE.Object3D): THREE.Material[] {
    const share = HOME_3D.cursor.ghostOpacity;
    const copies: THREE.Material[] = [];
    model.traverse(node => {
        node.castShadow = false;
        node.receiveShadow = false;
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh || isOutlineMesh(mesh)) return;
        mesh.renderOrder = 999;
        const copy = (material: THREE.Material) => {
            const own = material.clone();
            own.transparent = true;
            own.opacity = material.opacity * share;
            own.alphaTest = material.alphaTest * share;
            own.depthWrite = false;
            copies.push(own);
            return own;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(copy) : copy(mesh.material);
    });
    model.userData['ghostModel'] = true;
    return copies;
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
