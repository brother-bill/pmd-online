import * as THREE from 'three';

import type { PlotFacts, PlotPoint } from '../../core/services/home/camp-3d-walk.service';
import type { Home3dYardHouse } from '../../core/services/home/home-3d-overlay.service';
import { CAMP_3D } from '../../shared/config/camp-3d.config';
import { PLOT_SIGN_ART } from '../../shared/config/friend-plots';
import { HOME_3D } from '../../shared/config/home-3d.config';
import { CELL_PX } from '../../shared/lib/home/furniture-draw';
import { flowerLook, type FlowerLook } from '../../shared/lib/home/garden';
import type { RoomLayout } from '../../shared/lib/home/placement';
import { disposeObject } from '../../shared/lib/three/dispose-object';
import {
    home3dFurnitureArt,
    home3dHouseArt,
    home3dLotSignArt,
    type Home3dSheetLookup,
} from '../home-3d/home-3d-art';
import { Home3dHouseFacade, type Home3dHouseLook } from '../home-3d/home-3d-house';
import {
    HOME_3D_WORLD_PER_PX,
    home3dPieces,
    type Home3dCard,
    type Home3dDefLookup,
    type Home3dPiece,
} from '../home-3d/home-3d-layout';
import { home3dPieceMesh, LOT_SIGN_TINT, type Home3dTextureSource } from '../home-3d/home-3d-room';
import type { CampHeightfield } from './camp-heightfield';

/**
 * What stands on the camp's ground in its 3D view (ticket #3303): the
 * house, the yard's pieces and the road sign. Nothing here is a second
 * opinion about the yard. Its pieces are `home3dPieces`, the room's own
 * layout, drawn by `home3dPieceMesh`, the room's own builder, and the
 * authored house is `Home3dHouseFacade`. The only step taken is moving
 * them from the yard grid onto the camp: the grid's top-left on
 * `yardOrigin`, the feet on the heightfield.
 */

/** One yard piece as the camp stands it, in camp world units. */
export interface Camp3dYardPiece {
    /** The room's piece, moved onto the camp, feet on the ground (a flower at its stage's size). */
    readonly piece: Home3dPiece;
    /** The ground's height under the piece, world units. */
    readonly ground: number;
    /** How a flower draws today; null for any other piece. */
    readonly flower: FlowerLook | null;
}

/** Where a yard-grid world point lands on the camp: the grid centred on the yard, the yard at `origin`. */
function yardOffset(yard: Pick<RoomLayout, 'w' | 'h'>, origin: PlotPoint, worldPerPx: number): { dx: number; dz: number } {
    return {
        dx: (origin.x + (yard.w * CELL_PX) / 2) * worldPerPx,
        dz: (origin.y + (yard.h * CELL_PX) / 2) * worldPerPx,
    };
}

/**
 * The yard's pieces on the camp (THREE-free): each of `home3dPieces`
 * moved by the yard's offset, its height over the ground added to the
 * ground's height where it stands. A flower takes `flowerLook`'s size,
 * scaled about its feet as the 2D bed's strip is: a standing card keeps its
 * bottom edge (and its drop below the contact line shrinks with it), and a
 * bed lying flat, as the flower rows do, keeps its front edge. Boxes keep
 * their size. Wall decals are dropped: a yard has no wall.
 */
export function camp3dYardPieces(
    yard: RoomLayout,
    origin: PlotPoint,
    field: CampHeightfield,
    options: { readonly gardenDay?: string; readonly defs?: Home3dDefLookup } = {},
): Camp3dYardPiece[] {
    const { dx, dz } = yardOffset(yard, origin, field.worldPerPx);
    const items = new Map(yard.placed.map(item => [item.instanceId, item]));
    const out: Camp3dYardPiece[] = [];
    for (const piece of home3dPieces(yard, options.defs)) {
        if (piece.kind === 'wall') continue;
        const item = items.get(piece.instanceId);
        const flower = item ? flowerLook(item, options.gardenDay) : null;
        const x = piece.x + dx;
        const z = piece.z + dz;
        const ground = field.heightAt(x / field.worldPerPx, z / field.worldPerPx);
        const scale = flower && piece.kind !== 'box' ? flower.scale : 1;
        const shadow = piece.kind !== 'floor' && piece.shadow
            ? { ...piece.shadow, x: piece.shadow.x + dx, z: piece.shadow.z + dz }
            : null;
        const moved = {
            ...piece,
            x,
            // A flat bed's `y` is its lift, never scaled; its centre moves back towards its front edge.
            y: ground + (piece.kind === 'floor' ? piece.y : piece.y * scale),
            z: piece.kind === 'floor' ? z + (piece.h * (1 - scale)) / 2 : z,
            w: piece.w * scale,
            h: piece.h * scale,
            ...(piece.kind === 'floor' ? {} : { shadow }),
        } as Home3dPiece;
        out.push({ piece: moved, ground, flower });
    }
    return out;
}

/** The house's facade on the camp: its bottom-centre on the door, world units, and its size. */
export function camp3dHouseUpright(
    house: Pick<Home3dYardHouse, 'w' | 'h' | 'door'>,
    field: CampHeightfield,
): { readonly x: number; readonly y: number; readonly z: number; readonly w: number; readonly h: number } {
    const door = field.toWorld(house.door.x, house.door.y);
    return { ...door, w: house.w * HOME_3D_WORLD_PER_PX, h: house.h * HOME_3D_WORLD_PER_PX };
}

/** The road sign as a card piece: the road's picture cut at its feet row, feet on the sign's point. */
export function camp3dSignCard(sign: PlotPoint, field: CampHeightfield): Home3dCard {
    const feet = field.toWorld(sign.x, sign.y);
    return {
        kind: 'card',
        instanceId: 'camp-sign',
        furnitureId: 'camp-sign',
        sheet: null,
        animated: false,
        flipX: false,
        tint: LOT_SIGN_TINT,
        w: PLOT_SIGN_ART.w * HOME_3D_WORLD_PER_PX,
        h: PLOT_SIGN_ART.feetRow * HOME_3D_WORLD_PER_PX,
        x: feet.x,
        y: feet.y,
        z: feet.z,
        surface: false,
        shadow: null,
    };
}

export interface Camp3dPropsOptions {
    /** The objects manifest, for an animated piece's strip and the authored house's sheets. */
    readonly sheets: Home3dSheetLookup;
    /** Today's garden day: a flower watered today wears it (`flowerLook`). */
    readonly gardenDay?: string;
    /** The furniture rows; absent, the registry. A spec hands in its own. */
    readonly defs?: Home3dDefLookup;
}

/** What the props drew, for a spec and the probe. */
export interface Camp3dPropsCounts {
    readonly pieces: number;
    readonly shadows: number;
    readonly house: boolean;
    readonly sign: boolean;
}

/** Where a piece's picture is cut, in its texels' own alpha (the room's cut). */
const PIECE_ALPHA_TEST = 0.5;

/**
 * The camp's props as three.js objects, with no renderer: the scene owns
 * the renderer and the loop, this owns what they draw, so a spec can build
 * the camp in jsdom and read it back.
 *
 * - Yard pieces are the room's cards, boxes and floor decals. A flower is
 *   tinted and sized by `flowerLook`.
 * - The house is the authored facade (one unlit plane for both sheets), or
 *   the sheet's first frame on a plain plane for a structure without one.
 *   It faces the camp's open front and never turns.
 * - The sign is a card, turned to the view plane with the pieces.
 * - Every contact shadow is one instance of ONE mesh: one draw call however
 *   big the yard, shown only while the sun casts no shadow map
 *   (`setShadowsVisible`).
 */
export class Camp3dProps {
    readonly group = new THREE.Group();
    /** Everything turned to the view plane: card pieces and the sign. */
    private readonly cards: THREE.Mesh[] = [];
    private readonly pieces: THREE.Mesh[] = [];
    private readonly facade: Home3dHouseFacade | null = null;
    private readonly houseMesh: THREE.Mesh | null = null;
    private readonly signMesh: THREE.Mesh | null = null;
    private readonly shadows: THREE.InstancedMesh | null = null;
    private disposed = false;

    constructor(
        facts: PlotFacts,
        field: CampHeightfield,
        private readonly textures: Home3dTextureSource,
        options: Camp3dPropsOptions,
    ) {
        this.group.name = 'camp-3d-props';
        const alive = () => !this.disposed;

        const yard = facts.yard ? camp3dYardPieces(facts.yard, facts.yardOrigin, field, options) : [];
        for (const { piece, flower } of yard) {
            const mesh = home3dPieceMesh(piece, home3dFurnitureArt(piece.sheet, piece.animated, options.sheets), textures, alive);
            if (flower) this.dressFlower(mesh, flower);
            if (piece.kind === 'card' || piece.kind === 'turnaround') this.cards.push(mesh);
            this.pieces.push(mesh);
            this.group.add(mesh);
        }

        const blobs = yard.flatMap(({ piece }) => ('shadow' in piece && piece.shadow ? [piece.shadow] : []));
        if (blobs.length) {
            this.shadows = this.buildShadows(blobs, field);
            this.group.add(this.shadows);
        }

        if (facts.house) {
            const at = camp3dHouseUpright(facts.house, field);
            const authored = facts.house.visual ? home3dHouseArt(facts.house.visual, options.sheets) : null;
            if (authored) {
                this.facade = new Home3dHouseFacade(at, authored, textures, alive);
                this.facade.setLight(0xffffff, 0);
                this.houseMesh = this.facade.mesh;
            } else {
                this.houseMesh = this.plainHouse(at, home3dFurnitureArt(facts.house.sheet, true, options.sheets));
            }
            if (this.houseMesh) {
                this.houseMesh.name = 'camp-3d-house';
                this.houseMesh.position.y = at.y;
                this.group.add(this.houseMesh);
            }
        }

        if (facts.sign) {
            this.signMesh = home3dPieceMesh(camp3dSignCard(facts.sign, field), home3dLotSignArt(), textures, alive);
            this.signMesh.name = 'camp-3d-sign';
            this.cards.push(this.signMesh);
            this.group.add(this.signMesh);
        }
    }

    /** Turn every card and the sign to the view plane, at the camera's yaw (the room's `faceView`). */
    faceView(yaw: number): void {
        for (const mesh of this.cards) mesh.rotation.y = yaw;
    }

    /** The authored house's flicker cell for this draw; reduced motion holds its first phase. */
    stepHouse(nowMs: number, reducedMotion: boolean): void {
        if (!this.disposed) this.facade?.step(nowMs, reducedMotion);
    }

    /** The contact shadows show when the sun has no shadow map, and stand in for it. */
    setShadowsVisible(on: boolean): void {
        if (this.shadows) this.shadows.visible = on;
    }

    /** The cut-out cards: the card pieces and the sign. */
    cardMeshes(): readonly THREE.Mesh[] {
        return this.cards;
    }

    /** The yard pieces' meshes, in the save's order. */
    pieceMeshes(): readonly THREE.Mesh[] {
        return this.pieces;
    }

    /** What the authored house shows now, or null without one. */
    houseLook(): Home3dHouseLook | null {
        return this.facade?.look() ?? null;
    }

    counts(): Camp3dPropsCounts {
        return {
            pieces: this.pieces.length,
            shadows: this.shadows?.count ?? 0,
            house: this.houseMesh !== null,
            sign: this.signMesh !== null,
        };
    }

    /** Takes the props out of the scene and frees every geometry and material; the textures are the source's. */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.shadows?.dispose();
        disposeObject(this.group);
        this.cards.length = 0;
        this.pieces.length = 0;
    }

    /**
     * A flower's look over its strip: the tint, and a wilt or a seed drawn
     * see-through by its alpha, with the cut scaled to match (the room's
     * see-through rule), so a faint flower is not cut away whole.
     */
    private dressFlower(mesh: THREE.Mesh, look: FlowerLook): void {
        const material = mesh.material as THREE.MeshBasicMaterial;
        material.color.set(look.tint);
        if (look.alpha < 1) {
            material.transparent = true;
            material.opacity = look.alpha;
            material.alphaTest = PIECE_ALPHA_TEST * look.alpha;
            material.depthWrite = false;
        }
        mesh.userData['flower'] = look.stage;
    }

    /**
     * A structure without an authored pair: its sheet's first frame on one
     * lit plane, hidden until the picture is in and absent if it never
     * comes — the yard pane's fallback house.
     */
    private plainHouse(at: { x: number; z: number; w: number; h: number }, art: ReturnType<typeof home3dFurnitureArt>): THREE.Mesh | null {
        if (!art) return null;
        const material = new THREE.MeshLambertMaterial({ color: 0xffffff, alphaTest: PIECE_ALPHA_TEST, side: THREE.DoubleSide });
        const geometry = new THREE.PlaneGeometry(at.w, at.h);
        geometry.translate(0, at.h / 2, 0);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(at.x, 0, at.z);
        mesh.visible = false;
        void this.textures.load(art).then(
            texture => {
                if (this.disposed) return;
                material.map = texture;
                material.needsUpdate = true;
                mesh.visible = true;
            },
            () => undefined,
        );
        return mesh;
    }

    /** Every contact shadow as one instanced blob, each on the ground under its piece. */
    private buildShadows(blobs: readonly NonNullable<Home3dCard['shadow']>[], field: CampHeightfield): THREE.InstancedMesh {
        const geometry = new THREE.CircleGeometry(0.5, 16);
        geometry.rotateX(-Math.PI / 2);
        const material = new THREE.MeshBasicMaterial({
            color: 0x000000,
            transparent: true,
            opacity: HOME_3D.shadowAlpha,
            depthWrite: false,
        });
        const mesh = new THREE.InstancedMesh(geometry, material, blobs.length);
        mesh.name = 'camp-3d-shadows';
        const matrix = new THREE.Matrix4();
        const position = new THREE.Vector3();
        const rotation = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        blobs.forEach((blob, index) => {
            const ground = field.heightAt(blob.x / field.worldPerPx, blob.z / field.worldPerPx);
            position.set(blob.x, ground + CAMP_3D.view.shadowLift, blob.z);
            scale.set(blob.w, 1, blob.d);
            mesh.setMatrixAt(index, matrix.compose(position, rotation, scale));
        });
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        return mesh;
    }
}
