import * as THREE from 'three';

import { crispDecalSampling } from '../../../../shared/lib/three/crisp-surface';
import { home3dTurnaroundArt, type Home3dImageArt } from './home-3d-art';
import {
    home3dBoxPixels, home3dBoxSilhouette, home3dBoxSourceInset, home3dBoxTexture, home3dBoxUncut, home3dFiveFaceBoxGeometry,
} from './home-3d-box';
import { home3dDecalGeometry, Home3dDecalSampling, type Home3dDecalGround } from './home-3d-decal';
import type { Home3dPiece } from './home-3d-layout';
import type { Home3dStrips } from './home-3d-strip';

/** Where a view's pictures come from: `PmdAssetTextures` in the view, a stub in a spec. */
export interface Home3dTextureSource {
    load(art: Home3dImageArt): Promise<THREE.Texture>;
}

/** What a view lends its pieces. */
export interface Home3dPieceLook {
    /**
     * The view's animated pieces (`Home3dStrips`): an animated strip's card
     * or decal plays its frames there once its picture is in. Absent, the
     * piece stands on frame one.
     */
    readonly strips?: Home3dStrips;
    /** What a floor piece lies on (`home-3d-decal.ts`): the camp's relief. Absent, a flat plane. Read by a floor piece only. */
    readonly ground?: Home3dDecalGround;
    /**
     * The floor pieces' sampled pictures at the view's tier
     * (`Home3dDecalSampling`, which the view moves with its anisotropy).
     * Absent, the piece keeps its own at anisotropy 1. Read by a floor piece
     * only.
     */
    readonly sampling?: Home3dDecalSampling;
}

/** Where a piece's picture is cut, in its texels' own alpha. */
const PIECE_ALPHA_TEST = 0.5;

/**
 * One piece's mesh (a card, a box or a floor decal), positioned. Invisible
 * until its picture is in (a flash of tint reads as a bug), its tint if the
 * picture never comes.
 *
 * Lit by the scene's lights (Lambert) rather than drawn at its picture's own
 * brightness: it stands in a scene with a day and a night (the camp's road
 * sign, owner 2026-11-05, and its yard pieces, owner 2026-11-10). A box's
 * normals face up (`faceNormalsUp`); a standing card's lean up is the
 * caller's (`liftCardNormals`).
 *
 * A FLOOR piece (a rug, a mat, a flower row) is drawn as a piece of its
 * ground (#4720, `home-3d-decal.ts`): it receives shadows and casts none,
 * rides the ground's relief where `look.ground` has one, and is sampled
 * crisp (`crispDecalSampling`, over a copy from `look.sampling`).
 */
export function home3dPieceMesh(
    piece: Home3dPiece,
    art: Home3dImageArt | null,
    textures: Home3dTextureSource,
    alive: () => boolean,
    look: Home3dPieceLook = {},
): THREE.Mesh {
    if (piece.kind === 'turnaround' && art) {
        try {
            art = home3dTurnaroundArt(art, piece.frame);
        } catch {
            art = null;
        }
    }
    const material = new THREE.MeshLambertMaterial({
        color: art ? 0xffffff : piece.tint,
        alphaTest: PIECE_ALPHA_TEST,
        side: THREE.DoubleSide,
        vertexColors: piece.kind === 'box',
    });
    const floor = piece.kind === 'floor';
    const geometry = piece.kind === 'box'
        ? home3dFiveFaceBoxGeometry(piece, home3dBoxUncut(piece))
        : piece.kind === 'floor'
            ? home3dDecalGeometry(piece, look.ground ?? null)
            : new THREE.PlaneGeometry(piece.w, piece.h);
    if (piece.kind === 'box') faceNormalsUp(geometry);
    const sampling = floor ? look.sampling ?? new Home3dDecalSampling() : null;
    if (floor) crispDecalSampling(material);
    const mesh = new THREE.Mesh(geometry, material);
    // A floor piece lies on its ground: it takes the ground's shadows and casts none of its own.
    mesh.receiveShadow = floor;
    mesh.castShadow = false;
    mesh.name = `home-3d-${piece.kind}:${piece.instanceId}`;
    mesh.userData['furnitureId'] = piece.furnitureId;
    mesh.userData['instanceId'] = piece.instanceId;
    if (piece.flipX) mesh.scale.x = -1;

    if (piece.kind === 'card' || piece.kind === 'turnaround') {
        // Pivot on the bottom-centre, so the card turns about its feet.
        geometry.translate(0, piece.h / 2, 0);
    }
    mesh.position.set(piece.x, piece.y, piece.z);

    let disposed = false;
    let boxTexture: THREE.Texture | null = null;
    let unstrip = (): void => undefined;
    /** A floor piece's sampled copies (its picture and each strip frame), freed with it. */
    const copies: THREE.Texture[] = [];
    const sampled = (texture: THREE.Texture): THREE.Texture => {
        if (!sampling || disposed) return texture;
        const copy = sampling.copy(texture);
        copies.push(copy);
        return copy;
    };
    // disposeObject also disposes a removed piece's material.
    // Only this generated atlas and the sampled copies belong to the mesh; the sources stay cached.
    material.addEventListener('dispose', () => {
        if (disposed) return;
        disposed = true;
        boxTexture?.dispose();
        for (const copy of copies) sampling?.release(copy);
        copies.length = 0;
        unstrip();
    });
    const fail = () => {
        if (disposed || !alive()) return;
        material.color.set(piece.tint);
        mesh.userData['artFailed'] = true;
        mesh.visible = true;
    };
    if (!art) return mesh;
    const drawn = art;
    mesh.visible = false;
    void textures.load(drawn).then(
        texture => {
            if (disposed || !alive()) return;
            try {
                if (piece.kind === 'box') {
                    const pixels = home3dBoxPixels(texture);
                    boxTexture = home3dBoxTexture(piece, pixels);
                    const inset = home3dBoxSourceInset(piece, pixels);
                    const composed = home3dFiveFaceBoxGeometry(piece, home3dBoxSilhouette(piece, pixels), inset);
                    faceNormalsUp(composed);
                    mesh.geometry.dispose();
                    mesh.geometry = composed;
                    material.map = boxTexture;
                } else {
                    material.map = sampled(texture);
                    // An animated strip plays on its card or decal (a box keeps its frame-0 faces).
                    const strip = piece.strip;
                    if (look.strips && strip && drawn.region && drawn.stripFrames !== undefined && drawn.stripFrames > 1) {
                        unstrip = look.strips.add({
                            mesh, material, art: drawn, frames: drawn.stripFrames, play: strip,
                            load: frame => textures.load(frame).then(sampled),
                        });
                    }
                }
                material.needsUpdate = true;
                mesh.visible = true;
            } catch {
                boxTexture?.dispose();
                boxTexture = null;
                fail();
            }
        },
        fail,
    );
    return mesh;
}

/**
 * A lit box's normals, every one straight up: its five faces keep the
 * shade baked into their vertex colours and take the light as the ground
 * under them does, so the night darkens the box as much as its ground. The
 * box geometry carries no normals of its own, and Lambert without them
 * draws black.
 */
function faceNormalsUp(geometry: THREE.BufferGeometry): void {
    const count = geometry.getAttribute('position').count;
    const normals = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) normals[i * 3 + 1] = 1;
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
}

/** The camp's road sign's wood, where its picture has not arrived (or never will). */
export const LOT_SIGN_TINT = 0x8a6a3e;
