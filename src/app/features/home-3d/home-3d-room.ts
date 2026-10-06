import * as THREE from 'three';

import { HOME_3D } from '../../shared/config/home-3d.config';
import { disposeObject } from '../../shared/lib/three/dispose-object';
import type { Home3dArt, Home3dImageArt, Home3dSurfaceArt } from './home-3d-art';
import { cardYaw, type Home3dCard, type Home3dPiece, type Home3dShell } from './home-3d-layout';

/** Where the room's pictures come from: `PmdAssetTextures` in the view, a stub in a spec. */
export interface Home3dTextureSource {
    load(art: Home3dArt): Promise<THREE.Texture>;
}

export interface Home3dRoomArt {
    readonly floor: Home3dSurfaceArt;
    readonly wall: Home3dSurfaceArt;
    /** The style's trim: the side walls and the wall's top. */
    readonly trim: number;
    readonly furniture: (piece: Home3dPiece) => Home3dImageArt | null;
}

/** What the room drew, by kind — the e2e probe's furniture count. */
export interface Home3dRoomCounts {
    readonly furniture: number;
    readonly cards: number;
    readonly floorDecals: number;
    readonly wallDecals: number;
}

interface CardVisual {
    readonly piece: Home3dCard;
    readonly mesh: THREE.Mesh;
}

/**
 * The home's room as three.js objects (ticket #1583, step 2), with no
 * renderer: the scene owns the renderer and the loop, this owns what they
 * draw, so a spec can build a room in jsdom and read it back.
 *
 * - The floor is ONE plane, its picture repeated once per cell.
 * - The back wall is a box extruded behind its face, the picture repeated
 *   once per column; the side walls are low trim-coloured boxes, and the
 *   front is open.
 * - Standing pieces are CARDS: a plane anchored at its bottom-centre that
 *   turns about the vertical axis only (`faceCamera`), never a
 *   `THREE.Sprite`, which would tip back to meet a camera above it.
 * - Floor and rug pieces are decals on the floor, wall pieces decals on the
 *   face.
 *
 * Pictures arrive asynchronously; a piece waits invisible for its own and
 * falls back to its tint if it never comes, as the 2D placeholder does.
 */
export class Home3dRoom {
    readonly group = new THREE.Group();
    private readonly cards: CardVisual[] = [];
    private readonly shadows = new THREE.Group();
    /** Repeating copies of shared textures: the registry owns the originals, this owns these. */
    private readonly repeats: THREE.Texture[] = [];
    private readonly counted: Home3dRoomCounts;
    private disposed = false;

    constructor(
        readonly shell: Home3dShell,
        pieces: readonly Home3dPiece[],
        art: Home3dRoomArt,
        private readonly textures: Home3dTextureSource,
    ) {
        this.group.name = 'home-3d-room';
        this.shadows.name = 'home-3d-shadows';
        this.group.add(this.shadows);
        this.buildFloor(art.floor);
        this.buildWalls(art.wall, art.trim);
        let cards = 0;
        let floorDecals = 0;
        let wallDecals = 0;
        for (const piece of pieces) {
            this.addPiece(piece, art.furniture(piece));
            if (piece.kind === 'card') cards++;
            else if (piece.kind === 'floor') floorDecals++;
            else wallDecals++;
        }
        this.counted = { furniture: pieces.length, cards, floorDecals, wallDecals };
    }

    counts(): Home3dRoomCounts {
        return this.counted;
    }

    /** The standing pieces' meshes, in placement order. */
    cardMeshes(): THREE.Mesh[] {
        return this.cards.map(card => card.mesh);
    }

    /** Turn every card to the camera, about the vertical axis only. */
    faceCamera(cameraX: number, cameraZ: number): void {
        for (const { piece, mesh } of this.cards) mesh.rotation.y = cardYaw(piece.x, piece.z, cameraX, cameraZ);
    }

    setShadowsVisible(on: boolean): void {
        this.shadows.visible = on;
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        disposeObject(this.group);
        for (const texture of this.repeats) texture.dispose();
        this.repeats.length = 0;
        this.cards.length = 0;
    }

    private buildFloor(surface: Home3dSurfaceArt): void {
        const { floor } = this.shell;
        const material = new THREE.MeshLambertMaterial({ color: HOME_3D.fallback.floor });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(floor.w, floor.d), material);
        mesh.name = 'home-3d-floor';
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(floor.x, 0, floor.z);
        this.group.add(mesh);
        this.paint(material, surface.art, floor.cells.w, floor.cells.h);
    }

    private buildWalls(surface: Home3dSurfaceArt, trim: number): void {
        const { floor, wallZ, faceHeight } = this.shell;
        const thickness = HOME_3D.wallThickness;
        const plain = new THREE.MeshLambertMaterial({ color: trim });
        const face = new THREE.MeshLambertMaterial({ color: HOME_3D.fallback.wall });
        // BoxGeometry's groups: +x, -x, +y, -y, +z, -z. The face is +z.
        const back = new THREE.Mesh(new THREE.BoxGeometry(floor.w, faceHeight, thickness), [
            plain,
            plain,
            plain,
            plain,
            face,
            plain,
        ]);
        back.name = 'home-3d-back-wall';
        back.position.set(floor.x, faceHeight / 2, wallZ - thickness / 2);
        this.group.add(back);
        this.paint(face, surface.art, floor.cells.w, surface.repeatY);

        const side = HOME_3D.sideWallThickness;
        const height = HOME_3D.sideWallHeight;
        const depth = floor.d + thickness;
        for (const sign of [-1, 1]) {
            const wall = new THREE.Mesh(new THREE.BoxGeometry(side, height, depth), plain);
            wall.name = 'home-3d-side-wall';
            wall.position.set(floor.x + sign * (floor.w / 2 + side / 2), height / 2, floor.z - thickness / 2);
            this.group.add(wall);
        }
    }

    /** Map a surface picture, repeated, onto a material once it arrives; flat colour until then. */
    private paint(material: THREE.MeshLambertMaterial, art: Home3dArt | null, repeatX: number, repeatY: number): void {
        if (!art) return;
        void this.textures.load(art).then(
            texture => {
                if (this.disposed) return;
                const repeat = texture.clone();
                repeat.wrapS = THREE.RepeatWrapping;
                repeat.wrapT = THREE.RepeatWrapping;
                repeat.repeat.set(repeatX, repeatY);
                repeat.needsUpdate = true;
                this.repeats.push(repeat);
                material.map = repeat;
                material.color.set(0xffffff);
                material.needsUpdate = true;
            },
            () => undefined,
        );
    }

    private addPiece(piece: Home3dPiece, art: Home3dImageArt | null): void {
        const material = new THREE.MeshBasicMaterial({
            color: art ? 0xffffff : piece.tint,
            alphaTest: 0.5,
            side: THREE.DoubleSide,
        });
        const geometry = new THREE.PlaneGeometry(piece.w, piece.h);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = `home-3d-${piece.kind}:${piece.instanceId}`;
        mesh.userData['furnitureId'] = piece.furnitureId;
        if (piece.flipX) mesh.scale.x = -1;

        if (piece.kind === 'card') {
            // Pivot on the bottom-centre, so the card turns about its feet.
            geometry.translate(0, piece.h / 2, 0);
            mesh.position.set(piece.x, piece.y, piece.z);
            this.cards.push({ piece, mesh });
            if (piece.shadow) this.addShadow(piece.shadow);
        } else if (piece.kind === 'floor') {
            // Flat, the art's top reaching back (-z), as it reads from above in 2D.
            geometry.rotateX(-Math.PI / 2);
            mesh.position.set(piece.x, piece.y, piece.z);
        } else {
            mesh.position.set(piece.x, piece.y, piece.z);
        }
        this.group.add(mesh);

        if (!art) return;
        // Invisible until the picture is in: a flash of tint reads as a bug.
        mesh.visible = false;
        void this.textures.load(art).then(
            texture => {
                if (this.disposed) return;
                material.map = texture;
                material.needsUpdate = true;
                mesh.visible = true;
            },
            () => {
                if (this.disposed) return;
                material.color.set(piece.tint);
                mesh.visible = true;
            },
        );
    }

    private addShadow(shadow: NonNullable<Home3dCard['shadow']>): void {
        const blob = new THREE.Mesh(
            new THREE.CircleGeometry(0.5, 16),
            new THREE.MeshBasicMaterial({
                color: 0x000000,
                transparent: true,
                opacity: HOME_3D.shadowAlpha,
                depthWrite: false,
            }),
        );
        blob.rotation.x = -Math.PI / 2;
        blob.scale.set(shadow.w, shadow.d, 1);
        blob.position.set(shadow.x, HOME_3D.floorLift.shadow, shadow.z);
        this.shadows.add(blob);
    }
}
