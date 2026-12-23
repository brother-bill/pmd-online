import { GROUND_TIMBER } from '../../../../shared/lib/home-draw/yard-ground';
import type { YardRect } from '../../../../shared/lib/home-draw/yard-ground';
import {
    home3dBoxPixels, home3dBoxSilhouette, home3dBoxSourceInset, home3dBoxTexture, home3dBoxUncut, home3dFiveFaceBoxGeometry,
} from './home-3d-box';
import * as THREE from 'three';

import { BALANCE } from '../../../../shared/config/balance.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { liftCardNormals, standingCard } from '../../../../shared/lib/three/card-lighting';
import { ContactShadows, contactBlobOver, contactFootprintFlat, contactFootprintOf, type ContactBlob } from '../../../../shared/lib/three/contact-shadows';
import { crispDecalSampling, crispSurfaceSampling, crispSurfaceTexture } from '../../../../shared/lib/three/crisp-surface';
import { disposeObject } from '../../../../shared/lib/three/dispose-object';
import { isOutlineMesh } from '../../../../shared/lib/three/object-outline';
import { MODEL_FILE } from '../../../../shared/lib/three/pmd-model-library';
import { expandByVisibleObject } from '../../../../shared/lib/three/visible-bounds';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { flowerLook } from '../../../../shared/lib/garden/garden';
import type { RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { gridToWorld } from '../../../../shared/lib/three/grid-world';
import { Camp3dGardenMarks, type Camp3dGardenGround, type Camp3dSparkleSource } from '../camp/camp-3d-garden';
import { flowerFootprints, type PetalsMaterialSource } from '../camp/camp-3d-flower';
import { home3dTurnaroundArt } from './home-3d-art';
import { Home3dStrips } from './home-3d-strip';
import type { WalkEffectFrame } from '../../services/walk-frame';
import { home3dDecalGeometry, Home3dDecalSampling, type Home3dDecalGround } from './home-3d-decal';
import { home3dPanelGeometry, type Home3dPanelWall } from './home-3d-panel';
import { buildHome3dDiorama, type Home3dDiorama } from './home-3d-diorama';
import { home3dHangModel, home3dModelBlob, home3dModelKey, home3dSeat, home3dSpotBase, home3dStandFlower, home3dStandModel, home3dYardStandsModel, type Home3dModelSpot } from './home-3d-models';
import type { Home3dArt, Home3dHouseArt, Home3dImageArt, Home3dSurfaceArt, Home3dWeaveArt } from './home-3d-art';
import type { Home3dWeaveFace } from './home-3d-surface-weave';
import { Home3dHouseFacade, type Home3dHouseLook } from './home-3d-house';
import { home3dFloorOcclusion, home3dOcclusionTexture, home3dWallOcclusion } from './home-3d-surfaces';
import {
    HOME_3D_WORLD_PER_PX,
    homeGrid,
    home3dPictureless,
    home3dYardShell,
    type Home3dBox,
    type Home3dCard,
    type Home3dDefLookup,
    type Home3dTurnaround,
    type Home3dGroundRect,
    type Home3dUpright,
    type Home3dPiece,
    type Home3dShell,
    type Home3dWallDecal as Home3dWallDecalPiece,
    type Home3dYardShell,
} from './home-3d-layout';

/** Where the room's pictures come from: `PmdAssetTextures` in the view, a stub in a spec. */
export interface Home3dTextureSource {
    load(art: Home3dArt): Promise<THREE.Texture>;
}

export interface Home3dRoomArt {
    readonly floor: Home3dSurfaceArt;
    readonly wall: Home3dSurfaceArt;
    /** The style's trim: the side walls and the wall's top. */
    readonly trim: number;
    /** The back wall cell the back room's door stands on (`backRoomDoor`), or absent for a room without one. */
    readonly backDoor?: { readonly x: number; readonly y: number } | null;
    readonly furniture: (piece: Home3dPiece) => Home3dImageArt | null;
    /**
     * What the YARD stands on (owner playtest 2026-10-07). Read only when the
     * shell is outdoors, and then `floor`, `wall` and `trim` are not: the
     * yard draws its camp's ground and its structure, never a room's surfaces.
     */
    readonly yard?: Home3dYardArt | null;
}

/** The yard's pictures, and where `home3dYardShell` lays them. */
export interface Home3dYardArt {
    readonly onSupportFailure?: () => void;
    readonly supports?: readonly { readonly at: YardRect; readonly art: Home3dImageArt }[];
    readonly shell: Home3dYardShell;
    /** The camp painting's cut; null draws generic grass alone. */
    readonly ground: Home3dImageArt | null;
    /**
     * The structure: its sheet's first frame, or its authored day and night
     * sheets (`home3dHouseArt`), drawn as one unlit paired facade. Null draws
     * no structure.
     */
    readonly house: Home3dImageArt | Home3dHouseArt | null;
    /**
     * The structure's model slots, in the order they are asked for
     * (`camp3dHouseModelIds`: a themed house's own, then the one it is drawn
     * as), as the camp asks them. Once the scene hands the room its model
     * source (`standHouse`) the facade is held off the yard while they are
     * asked, and the first model that comes stands on the facade's door
     * point instead; with none, the facade stands back, as it always did.
     * It is never shown and then swapped (owner 2026-11-05). Absent or
     * empty: the facade alone, with no ask.
     */
    readonly houseModels?: readonly string[];
    /** How far behind the door line each of `houseModels` stands its origin, world units (`Home3dYardHouse.modelSetbacks`). */
    readonly houseSetbacks?: Readonly<Record<string, number>>;
    /**
     * A friend-plot slot's sign (doc 22 §6.4, `home3dLotSignArt`), standing
     * where `shell.sign` puts it. Absent everywhere but a slot's view.
     */
    readonly sign?: Home3dImageArt | null;
}

/**
 * Where a room's 3D models come from: the view's `PmdModelLibrary`, a stub
 * in a spec. Null is "no model": the slot is a placeholder, or its file
 * missed, and the piece stays its picture.
 */
export interface Home3dModelSource {
    load(modelId: string): Promise<THREE.Object3D | null>;
    /**
     * After `load` gave no model: may another ask land? The room then asks
     * again after each of `BALANCE.home3dModelRetryMs`. The view's
     * `PmdModelLibrary` says yes: it fetches again only a file that failed
     * on the way or ran out its bound, and answers a placeholder slot or a
     * file the CDN answered as missing from memory, with no request. Absent,
     * never.
     */
    retryable?(modelId: string): boolean;
}

/**
 * The yard's house (`Home3dRoom.standHouse`): its model slots, its
 * placeholder (the facade or the plain card; null for a structure with no
 * picture) and the model once one came. The placeholder is held off the
 * group while the slots are asked and stands back on a miss; once a model
 * stands the placeholder is freed, and the model stays through any later
 * miss. The model wears the room's own copies of its materials, so its
 * see-through never touches the library's.
 */
interface HouseSlot {
    readonly ids: readonly string[];
    /** Each slot's setback behind the door line (`Home3dRoomYard.houseSetbacks`). */
    readonly setbacks: Readonly<Record<string, number>>;
    readonly at: Home3dUpright;
    placeholder: THREE.Object3D | null;
    model: THREE.Object3D | null;
    /** Counts the asks, 0 before `standHouse`: only the latest one's answer stands (`reloadModels`). */
    ask: number;
}

/** One model slot as drawn: where it stands, its holder and model once loaded, and its latest ask. */
interface ModelVisual {
    readonly spot: Home3dModelSpot;
    holder: THREE.Group | null;
    /** The library's clone inside the holder: what `modelObjects` hands to `releaseUnused`. */
    model: THREE.Object3D | null;
    /**
     * The room's own copies of the model's materials, made the first time
     * it is drawn see-through (`fadeModel`) and freed with it: a fade never
     * touches what the library shares with every other placement.
     */
    copies: THREE.Material[] | null;
    /** Counts the asks: only the latest one's answer stands (`reloadModels`). */
    ask: number;
    /** The asks made again after one gave no model and the source said it may (`Home3dModelSource.retryable`). */
    retries: number;
    /** The next of those asks, waiting its turn; null when none is. */
    retry: ReturnType<typeof setTimeout> | null;
    /**
     * The slot's first ask has not answered yet, and it was asked after the
     * room's first stand (a piece put down, moved or turned): its piece's
     * picture is held hidden meanwhile, so it never shows its 2D picture
     * before its model stands (owner playtest 2026-11-21). A miss stands the
     * picture back, and so does the library's own download timeout. The
     * room's first stand holds nothing: a load that never answers there
     * still shows every picture.
     */
    held: boolean;
}

/**
 * The room's floor as the garden's marks read a ground (`Camp3dGardenGround`):
 * a yard pixel of `room`'s grid (origin at its top-left, as the 2D room
 * draws a piece) on the flat floor at height 0. A room cell is a camp
 * cell (`HOME_3D_WORLD_PER_PX`), so the camp's mark sizes carry over.
 */
export function home3dGardenGround(room: Pick<RoomLayout, 'w' | 'h'>): Camp3dGardenGround {
    const grid = homeGrid(room);
    return {
        worldPerPx: HOME_3D_WORLD_PER_PX,
        toWorld: (px, py) => ({ ...gridToWorld(grid, px / CELL_PX, py / CELL_PX), y: 0 }),
    };
}

/** A model slot's faded copies of its materials (`Home3dRoom.fadeModel`), freed: the room's own. */
function freeCopies(visual: { copies: THREE.Material[] | null }): void {
    for (const material of visual.copies ?? []) material.dispose();
    visual.copies = null;
}

/** A slot's waiting re-ask (`ModelVisual.retry`) called off: the slot went, or an ask is being made now. */
function cancelRetry(visual: { retry: ReturnType<typeof setTimeout> | null }): void {
    if (visual.retry !== null) clearTimeout(visual.retry);
    visual.retry = null;
}

/** Take the yard house's model down: its geometry is the library's, its material copies the room's. */
function freeHouseModel(model: THREE.Object3D): void {
    model.removeFromParent();
    model.traverse(node => {
        if (isOutlineMesh(node)) return;
        for (const material of [(node as THREE.Mesh).material ?? []].flat()) material.dispose();
    });
}

/** The sign's wood, where its picture has not arrived (or never will). */
export const LOT_SIGN_TINT = 0x8a6a3e;

/** What the room drew, by kind — the e2e probe's furniture count. */
export interface Home3dRoomCounts {
    readonly furniture: number;
    readonly cards: number;
    readonly boxes: number;
    readonly floorDecals: number;
    readonly wallDecals: number;
}

interface CardVisual {
    readonly piece: Home3dCard | Home3dTurnaround;
    readonly mesh: THREE.Mesh;
}

/** One placed piece as drawn: its mesh, and its contact shadow if it has one. */
interface PieceVisual {
    readonly piece: Home3dPiece;
    readonly mesh: THREE.Mesh;
    /** Its drawn footprint, `y` over the floor, what its blob is laid over (one instance of the room's `ContactShadows`), or null. */
    readonly shadow: ContactBlob | null;
    /** Its colour under white light: white over its picture, its tint without one. */
    readonly hasArt: boolean;
}

/** How a piece's mesh is drawn: the room's, opaque, or the cursor's ghost. */
export interface Home3dPieceLook {
    /** Below 1: see-through, and never hiding what is behind it from the depth test. */
    readonly opacity?: number;
    /**
     * Lit by the scene's lights (Lambert) instead of drawn at its picture's
     * own brightness: a piece standing in a scene with a day and a night
     * (the camp's road sign, owner 2026-11-05, and its yard pieces, owner
     * 2026-11-10), and since the home room 3D light ticket the room's and
     * the yard's pieces too, so a lamp's point light reaches the cards and
     * boxes beside the models. A lit box's normals face up
     * (`faceNormalsUp`); a lit standing card's lean up is the caller's
     * (`liftCardNormals`), as the camp's always was. The cursor's ghost
     * stays unlit.
     */
    readonly lit?: boolean;
    /**
     * The view's animated pieces (`Home3dStrips`): an animated strip's card
     * or decal plays its frames there once its picture is in. Absent (the
     * cursor's ghost), the piece stands on frame one.
     */
    readonly strips?: Home3dStrips;
    /** While true the strip holds frame one (`Home3dStripPiece.held`): a bed whose flower is a seed or wilted. */
    readonly stripHeld?: () => boolean;
    /**
     * What a floor piece lies on (`home-3d-decal.ts`): the camp's relief,
     * the room floor's occlusion. Absent (the cursor's ghost), a flat plane
     * with no shade of its own. Read by a floor piece only.
     */
    readonly ground?: Home3dDecalGround;
    /**
     * The floor pieces' sampled pictures at the view's tier
     * (`Home3dDecalSampling`, which the view moves with its anisotropy).
     * Absent, the piece keeps its own at anisotropy 1. Read by a floor piece
     * and a wall panel.
     */
    readonly sampling?: Home3dDecalSampling;
    /**
     * What a wall panel hangs on (`home-3d-panel.ts`): its builder, and the
     * back wall's occlusion where the view has one (the cursor's ghost has
     * none). Absent (the camp, which has no wall), a wall piece is the flat
     * picture at its point. Read by a wall piece only.
     */
    readonly wall?: Home3dPanelWall;
}

/** Where a piece's picture is cut, in its texels' own alpha: the GPU compares it with alpha times opacity. */
const PIECE_ALPHA_TEST = 0.5;

/** Five quads in one geometry, rotated about the placement's pivot. */
export function home3dBoxGeometry(box: Home3dBox): THREE.BufferGeometry {
    return home3dFiveFaceBoxGeometry(box, home3dBoxUncut(box));
}

/**
 * One piece's mesh — a card, a box, a floor decal or a wall panel,
 * positioned — shared by the room, the camp and the cursor's ghost so they
 * cannot draw a piece differently. Invisible until its picture is in (a
 * flash of tint reads as a bug), its tint if the picture never comes.
 *
 * A FLOOR piece (a rug, a mat, a flower row) is drawn as a piece of its
 * ground (#4720, `home-3d-decal.ts`): it receives shadows and casts none,
 * rides the ground's relief and takes its occlusion where `look.ground`
 * has them, and is sampled as the room's floor is (`crispDecalSampling`,
 * over a copy from `look.sampling`).
 *
 * A WALL PANEL (#4720, `home-3d-panel.ts`) is lit as the wall behind it:
 * its front the picture and its edges cut from the picture's border once
 * its pixels are in (the rectangle's four until then, or where they cannot
 * be read), true normals on every face, the wall's shadows and occlusion
 * (`look.wall`) received and none cast, and sampled as a floor piece is.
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
    const ghost = (look.opacity ?? 1) < 1;
    const params = {
        color: art ? 0xffffff : piece.tint,
        alphaTest: PIECE_ALPHA_TEST * (look.opacity ?? 1),
        side: THREE.DoubleSide,
        transparent: ghost,
        opacity: look.opacity ?? 1,
        depthWrite: !ghost,
        vertexColors: piece.kind === 'box',
    };
    const material = look.lit ? new THREE.MeshLambertMaterial(params) : new THREE.MeshBasicMaterial(params);
    const floor = piece.kind === 'floor';
    const panel = piece.kind === 'wall' && piece.panel && look.wall ? piece : null;
    const geometry = piece.kind === 'box'
        ? home3dBoxGeometry(piece)
        : piece.kind === 'floor'
            ? home3dDecalGeometry(piece, look.ground ?? null)
            : panel && look.wall ? look.wall.build(panel, null, look.wall) : new THREE.PlaneGeometry(piece.w, piece.h);
    if (look.lit && piece.kind === 'box') faceNormalsUp(geometry);
    // Sampled as its ground's or wall's surface is, and shaded by its occlusion (read on `uv1`, which the geometry carries then).
    const sampling = floor || panel ? look.sampling ?? new Home3dDecalSampling() : null;
    if (floor || panel) crispDecalSampling(material);
    if (floor && look.ground?.occlusion) material.aoMap = look.ground.occlusion.map;
    if (panel && look.wall?.occlusion) material.aoMap = look.wall.occlusion.map;
    const mesh = new THREE.Mesh(geometry, material);
    // A floor piece lies on its ground, a panel hangs on its wall: each takes their shadows and casts none of its own.
    mesh.receiveShadow = (floor && look.ground?.shadowed !== false) || panel !== null;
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
    // disposeObject also disposes materials for removed pieces and cursor ghosts.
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
                    if (look.lit) faceNormalsUp(composed);
                    mesh.geometry.dispose();
                    mesh.geometry = composed;
                    material.map = boxTexture;
                } else {
                    material.map = sampled(texture);
                    if (panel && look.wall) cutPanel(mesh, panel, texture, look.wall);
                    // An animated strip plays on its card or decal (a box keeps its frame-0 faces).
                    const strip = piece.strip;
                    if (look.strips && strip && drawn.region && drawn.stripFrames !== undefined && drawn.stripFrames > 1) {
                        unstrip = look.strips.add({
                            mesh, material, art: drawn, frames: drawn.stripFrames, play: strip, key: piece.instanceId,
                            load: frame => textures.load(frame).then(sampled),
                            ...(look.stripHeld ? { held: look.stripHeld } : {}),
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
 * `at` moved in until `half` either side of it lies within `[min, max]`; the
 * middle when it cannot (a picture wider than the top). Where a picture
 * lying on a host's top is seated (`Home3dRoom`'s `seatSurfaceModels`).
 */
export function home3dWithin(at: number, min: number, max: number, half: number): number {
    return min + half > max - half ? (min + max) / 2 : Math.min(max - half, Math.max(min + half, at));
}

/**
 * A panel's edges cut from its picture's border (`home3dPanelGeometry`),
 * once its pixels are in. A picture whose pixels cannot be read (no image,
 * no 2D canvas) keeps the rectangle's four edges: still a panel, and still
 * its picture.
 */
function cutPanel(mesh: THREE.Mesh, panel: Home3dWallDecalPiece, texture: THREE.Texture, wall: Home3dPanelWall): void {
    let pixels: ReturnType<typeof home3dBoxPixels>;
    try {
        pixels = home3dBoxPixels(texture);
    } catch {
        return;
    }
    if (pixels.width <= 0 || pixels.height <= 0) return;
    mesh.geometry.dispose();
    mesh.geometry = wall.build(panel, pixels, wall);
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

/** A piece's identity as drawn: the same instance moved, re-hosted or turned is a new picture. */
function pieceKey(piece: Home3dPiece): string {
    return `${piece.instanceId}@${piece.x},${piece.y},${piece.z}${home3dTurnKey(piece)}`;
}

/**
 * The turn in a piece's key: a box's vertices turn and a turnaround's strip
 * frame changes, so both name their quarter-turn, and on a heading off it
 * (doc 73) its degrees too, which turn the box and both their shadows. Every other piece's picture is placed, not
 * turned, and its position is already in the key. A quarter-turn's suffix is
 * the one it always was.
 */
export function home3dTurnKey(piece: Home3dPiece): string {
    if (piece.kind !== 'box' && piece.kind !== 'turnaround') return '';
    return piece.heading === piece.rot * 90 ? `:r${piece.rot}` : `:r${piece.rot}h${piece.heading}`;
}

/**
 * The home's room as three.js objects (ticket #1583, step 2), with no
 * renderer: the scene owns the renderer and the loop, this owns what they
 * draw, so a spec can build a room in jsdom and read it back.
 *
 * - The floor is ONE plane. A dungeon swatch is WOVEN onto it, one
 *   picture of the tileset's varied frames mapped once across the plane
 *   (`home-3d-surface-weave.ts`, #4727); any other picture is repeated
 *   once per cell.
 * - A room's floor and wall faces are sampled CRISP (`crispSurfaceSampling`:
 *   square texels close up, mipmapped and anisotropic at the stage camera's
 *   grazing angle, `setSurfaceAnisotropy` per tier) and carry an occlusion
 *   map (`home-3d-surfaces.ts`): soft shade where the floor meets a wall,
 *   and a soft light that rises and falls across the floor, crossing cell
 *   edges. No draw of their own.
 * - …except in the YARD (owner playtest 2026-10-07), which is outdoors: no
 *   floor and no walls, but generic grass under the camp painting's cut,
 *   the margin round the grid dimmed, and the structure's facade standing
 *   on its door — `home3dYardShell`, the 2D yard pane's layout.
 * - The back wall is a box extruded behind its face, woven like the floor
 *   (the wall's edge frames along its foot and top) or its picture repeated
 *   once per column; the side walls are low trim-coloured boxes, and the
 *   front is open.
 * - Standing pieces are CARDS: a plane anchored at its bottom-centre that
 *   turns about the vertical axis only, to the view plane (`faceView`),
 *   never a `THREE.Sprite`, which would tip back to meet a camera above it.
 * - …or BOXES, for a boxy row (doc 58 §2.3): cut from the same picture,
 *   turned with the piece and never towards the camera.
 * - Floor and rug pieces are decals on the floor, wall pieces PANELS on the
 *   face (#4720, `home-3d-panel.ts`): the picture standing proud of the face
 *   by its row's depth class, its edges cut from the picture's border, lit,
 *   shadowed and occluded as the wall is (the wall's map on `uv1`), and
 *   sampled as a floor piece is. A floor piece is drawn as a piece of the floor (#4720,
 *   `home-3d-decal.ts`): it takes the key light's shadow map and casts none,
 *   reads the floor's own occlusion map where it lies (`uv1`, channel 1 on
 *   both), and is sampled crisp, mipmapped and anisotropic as the floor is,
 *   at the same tier's anisotropy (`setSurfaceAnisotropy`).
 * - Every piece is LIT (Lambert, the builder's `lit` path: a card's
 *   normals leaned up as the camp's are, a box's up), so the scene's
 *   ambient and key, and a lamp's point light, fall on the cards and boxes
 *   as they fall on the models and the floor. A standing card takes a
 *   direct light as a round model does (`roundCardShading`), so it reads
 *   as bright as the model beside it, and is sampled crisp
 *   (`crispCardEdges`), so its cut edge holds still as it turns.
 * - Every contact shadow is one soft instance of ONE mesh
 *   (`ContactShadows`), shown at every tier: every standing piece's
 *   (model, card or box, a floor piece never), the yard's house and a
 *   slot's sign, each over its drawn footprint (`contactBlobOver`, #4819).
 *
 * Pictures arrive asynchronously; a piece waits invisible for its own and
 * falls back to its tint if it never comes, as the 2D placeholder does.
 */
export class Home3dRoom {
    readonly group = new THREE.Group();
    private readonly cards: CardVisual[] = [];
    /** Every piece's contact shadow: one soft instanced draw, at every tier. */
    private readonly shadows = new ContactShadows('home-3d-shadows', HOME_3D.shadowAlpha, 8, 'footprint');
    /** Every drawn piece, by `pieceKey`, in placement order. */
    private readonly pieces = new Map<string, PieceVisual>();
    /** The surfaces' own copies of shared textures, repeated or woven: the registry owns the originals, this owns these. */
    private readonly repeats: THREE.Texture[] = [];
    /** The surfaces' occlusion maps (`home-3d-surfaces.ts`), made here and freed here. */
    private readonly occlusion: THREE.Texture[] = [];
    /** The surfaces' anisotropy (`setSurfaceAnisotropy`): 1 until the scene gives its tier's. */
    private surfaceAnisotropy = 1;
    /** The floor pieces' sampled pictures, at the surfaces' anisotropy (`home-3d-decal.ts`). */
    private readonly decalSampling = new Home3dDecalSampling();
    /**
     * What a floor piece lies on: the floor's occlusion indoors
     * (`buildFloor`); outdoors the yard's flat grass, which takes no shadow map.
     */
    private decalGround: Home3dDecalGround = { shadowed: false };
    /** What a wall panel hangs on: the back wall's occlusion (`buildWalls`); nothing in the yard, which has no wall. */
    private panelWall: Home3dPanelWall = { build: home3dPanelGeometry };
    /** The town's tint in the yard (`setLightTint`), on the slot's unlit sign: white indoors. */
    private readonly lightTint = new THREE.Color(0xffffff);
    /** The town's tint as given and its dusk, for the authored house (`setDuskMix`). */
    private lightHex = 0xffffff;
    private duskMix = 0;
    /** The standing pieces' meshes by instance id, rebuilt on demand after a `sync`. */
    private standing: Map<string, THREE.Mesh> | null = null;
    /** The selection highlight's piece (`setHighlight`), or null: the scene outlines it (`pieceObjects`). */
    private highlighted: string | null = null;
    /** The pieces drawn see-through (`setSeeThrough`), by instance id. */
    private readonly seeThrough = new Set<string>();
    /** The models standing for pieces (`syncModels`), by `home3dModelKey`. */
    private readonly models = new Map<string, ModelVisual>();
    /** Has `syncModels` run before? Only a later one holds a new slot's picture (`ModelVisual.held`). */
    private modelsStood = false;
    /**
     * The garden's marks on the floor (`syncGarden`): each bed's soil, wet
     * with a sparkle over it where it drank today, and a gold ring round a
     * radiant one, as the camp draws them. The scene sets its Reduce Motion
     * and steps its sparkles each draw (`setReducedMotion`, `step`).
     */
    readonly garden: Camp3dGardenMarks;
    /** A flower bed's petal tint, by instance id (`syncGarden`): its picture wears it until the model is in. */
    private readonly flowerTints = new Map<string, number>();
    /**
     * The tinted petals materials a flower model wears (`dressFlowerModel`),
     * one per source material and color, shared by every bed that wears
     * it. The room owns these copies and frees them; the sources stay the
     * library's.
     */
    private readonly petals = new Map<string, THREE.Material>();
    private readonly petalsMaterial: PetalsMaterialSource = (source, tint) => {
        const key = `${source.uuid}:${tint}`;
        let material = this.petals.get(key);
        if (!material) {
            material = source.clone();
            (material as THREE.MeshStandardMaterial).color?.multiply(new THREE.Color(tint));
            this.petals.set(key, material);
        }
        return material;
    };
    /** The pieces rocking last draw (`setRocks`), by instance id: a ring that ends sets its piece back at rest. */
    private readonly rocking = new Set<string>();
    /** The animated strips standing in the room (a flower bed's sway, a carpet's gust), stepped by `stepStrips`. */
    private readonly strips = new Home3dStrips();
    /** The beds whose flower stands still today (a seed, a wilt: `FlowerLook.still`), as `syncGarden` last read them. */
    private readonly stillFlowers = new Set<string>();
    /** Scratch: the axis a rock turns about, towards the lens on the plan. */
    private readonly rockAxis = new THREE.Vector3();
    /** A room's cutaway dressing: walls' beam, slab, window and shaft. Never the yard's. */
    private diorama: Home3dDiorama | null = null;
    /** Whether the key casts a shadow map now (`setShadowMapped`): a dressing built later takes it. */
    private shadowMapped = false;
    /** The authored house's paired facade, when the yard stands one and no model took its place. */
    private house: Home3dHouseFacade | null = null;
    /** The yard's house: its placeholder, its model slots and the model that came (`standHouse`). */
    private houseSlot: HouseSlot | null = null;
    /** Is the house drawn see-through (`setHouseSeeThrough`)? */
    private houseFaded = false;
    /** A friend-plot slot's sign: an unlit card facing the view plane, like a piece. */
    private sign: { readonly mesh: THREE.Mesh; readonly material: THREE.MeshBasicMaterial; readonly w: number; readonly h: number; base: number } | null = null;
    /** The yard's veil bands over the grass (`buildYard`): see-through, drawn after the post chain's output (`afterOutput`). */
    private readonly veils: THREE.Mesh[] = [];
    private disposed = false;
    private supportDeadline: ReturnType<typeof setTimeout> | null = null;
    private supportFailed = false;
    private readySuccess = false;
    get isReady(): boolean { return !this.disposed && this.readySuccess; }
    private settleReady!: (success: boolean) => void;
    /** Required traversal art, unlike optional furniture, cannot use a flat fallback. */
    readonly ready = new Promise<boolean>(resolve => { this.settleReady = success => { this.readySuccess = success; resolve(success); }; });

    constructor(
        readonly shell: Home3dShell,
        pieces: readonly Home3dPiece[],
        private readonly art: Home3dRoomArt,
        private readonly textures: Home3dTextureSource,
        /** Where a watered bed's sparkle sheet comes from (`Camp3dSparkleSource`); absent, beds wear only the wet soil. */
        sparkle?: Camp3dSparkleSource,
    ) {
        this.garden = new Camp3dGardenMarks(HOME_3D.cellWorld, sparkle);
        this.group.name = 'home-3d-room';
        this.group.add(this.shadows.group);
        this.garden.group.name = 'home-3d-garden';
        this.group.add(this.garden.group);
        if (shell.outdoors) {
            this.buildYard(art.yard ?? null);
        } else {
            this.buildFloor(art.floor);
            this.buildWalls(art.wall, art.trim);
        }
        this.sync(pieces);
        if (!shell.outdoors || !art.yard?.supports?.length) this.settleReady(true);
    }

    counts(): Home3dRoomCounts {
        let cards = 0;
        let boxes = 0;
        let floorDecals = 0;
        let wallDecals = 0;
        for (const { piece } of this.pieces.values()) {
            if (piece.kind === 'card' || piece.kind === 'turnaround') cards++;
            else if (piece.kind === 'box') boxes++;
            else if (piece.kind === 'floor') floorDecals++;
            else wallDecals++;
        }
        return { furniture: this.pieces.size, cards, boxes, floorDecals, wallDecals };
    }

    /** The standing pieces' meshes, in placement order. */
    cardMeshes(): THREE.Mesh[] {
        return this.cards.map(card => card.mesh);
    }

    /**
     * What the post chain's AO pass must not see (`stage-post.ts`, the
     * camp's rule): the cut-out cards (pieces drawn as their picture, the
     * slot's sign, a pictured house), the decals on the floor and the walls
     * (floor and wall pieces) and the window's glass and caster. A card
     * would read as a solid quad and leave a dark halo; a decal on a face
     * would lift it off that face.
     */
    hiddenFromAo(): THREE.Object3D[] {
        const hidden: THREE.Object3D[] = [];
        for (const { piece, mesh } of this.pieces.values()) if (piece.kind !== 'box') hidden.push(mesh);
        if (this.sign) hidden.push(this.sign.mesh);
        // The yard's house while it stands as its picture (the facade or a pictured house); a model that came is solid.
        const house = this.houseSlot?.placeholder;
        if (house) hidden.push(house);
        if (this.diorama) hidden.push(...this.diorama.hiddenFromAo);
        return hidden;
    }

    /**
     * What the room blends over the finished picture, tuned drawn straight:
     * the contact shadows, the garden's marks, the yard's veils and the
     * window's and the door's light. Under the post chain they sit it out and
     * are drawn after its output (`StagePostOptions.afterOutput`), so a blob
     * darkens and a shaft lights as much as they do at Low.
     */
    afterOutput(): THREE.Object3D[] {
        return [this.shadows.mesh, ...this.garden.group.children, ...this.veils, ...(this.diorama?.afterOutput ?? [])];
    }

    /**
     * The STANDING pieces — cards, turnarounds and boxes — by instance id:
     * what `Home3dPicker.pickPiece` raycasts before the floor. Decals lie on
     * the floor or the wall, where the cell pick already lands on them.
     */
    standingPieces(): ReadonlyMap<string, THREE.Mesh> {
        if (!this.standing) {
            this.standing = new Map();
            for (const { piece, mesh } of this.pieces.values()) {
                if (piece.kind === 'card' || piece.kind === 'turnaround' || piece.kind === 'box') this.standing.set(piece.instanceId, mesh);
            }
        }
        return this.standing;
    }

    /**
     * What of one piece is drawn this frame, by instance id, world space:
     * its card, box or model, whichever stand (`expandByVisibleObject`), as
     * `faceView` and `setRocks` left them. A seated leader is drawn over its
     * seat's (doc 77 §6). False, with `out` empty, for a piece not drawn.
     */
    pieceBounds(instanceId: string, out: THREE.Box3): boolean {
        out.makeEmpty();
        if (this.disposed) return false;
        for (const { piece, mesh } of this.pieces.values()) {
            if (piece.instanceId === instanceId && mesh.parent) expandByVisibleObject(out, mesh);
        }
        for (const visual of this.models.values()) {
            if (visual.spot.instanceId === instanceId && visual.holder?.parent) expandByVisibleObject(out, visual.holder);
        }
        return !out.isEmpty();
    }

    /**
     * The selection highlight: one piece, by instance id, or none. It
     * changes nothing the piece draws: the scene outlines what of it is
     * drawn (`pieceObjects`, `ObjectOutline`), so a modelled piece stays
     * its model (owner 2026-11-20: hovering one "switches to the 2d sprite
     * of that object which is very jarring"). A piece re-drawn (moved,
     * turned) under the same id keeps it.
     */
    setHighlight(instanceId: string | null): void {
        if (this.disposed) return;
        this.highlighted = instanceId;
    }

    /**
     * What is drawn of one piece now, by instance id: its model where one
     * stands, else its card, box or decal (with no picture shown, nothing).
     * What the scene's outline rings. Empty for a piece not drawn.
     */
    pieceObjects(instanceId: string): THREE.Object3D[] {
        if (this.disposed) return [];
        const models: THREE.Object3D[] = [];
        for (const visual of this.models.values()) {
            if (visual.spot.instanceId === instanceId && visual.holder?.parent && visual.holder.visible) models.push(visual.holder);
        }
        if (models.length) return models;
        const pictures: THREE.Object3D[] = [];
        for (const { piece, mesh } of this.pieces.values()) {
            if (piece.instanceId === instanceId && mesh.parent && mesh.visible && (mesh.material as THREE.Material).visible) pictures.push(mesh);
        }
        return pictures;
    }

    /** The yard's house as it stands now (its model, else its facade or card); null indoors or with none. */
    houseObject(): THREE.Object3D | null {
        const slot = this.houseSlot;
        const standing = slot?.model ?? slot?.placeholder;
        return !this.disposed && standing?.parent && standing.visible ? standing : null;
    }

    /** A friend-plot slot's sign, where this view stands one; null elsewhere. */
    signObject(): THREE.Object3D | null {
        const mesh = this.sign?.mesh;
        return !this.disposed && mesh?.parent && mesh.visible ? mesh : null;
    }

    /** The highlighted piece's id, if it is drawn — for a spec and the probe. */
    highlightedPiece(): string | null {
        const id = this.highlighted;
        if (id === null) return null;
        for (const { piece } of this.pieces.values()) if (piece.instanceId === id) return id;
        return null;
    }

    /**
     * Draw exactly these pieces, by instance id, see-through
     * (`HOME_3D.seeThrough.opacity`) and every other one opaque: the
     * occluders between the camera and the editor's cursor. A piece re-drawn
     * under the same id keeps its look.
     */
    setSeeThrough(instanceIds: ReadonlySet<string>): void {
        if (this.disposed) return;
        const changed = new Set<string>();
        for (const id of this.seeThrough) if (!instanceIds.has(id)) changed.add(id);
        for (const id of instanceIds) if (!this.seeThrough.has(id)) changed.add(id);
        if (changed.size === 0) return;
        this.seeThrough.clear();
        for (const id of instanceIds) this.seeThrough.add(id);
        for (const visual of this.pieces.values()) if (changed.has(visual.piece.instanceId)) this.fadePiece(visual);
        for (const id of changed) this.showModel(id);
    }

    /** The pieces drawn see-through now, in placement order — for a spec and the probe. */
    seenThrough(): string[] {
        return [...this.pieces.values()].map(({ piece }) => piece.instanceId).filter(id => this.seeThrough.has(id));
    }

    /** The instance ids drawn, in placement order — the e2e probe's view of the room. */
    instanceIds(): string[] {
        return [...this.pieces.values()].map(({ piece }) => piece.instanceId);
    }

    /**
     * Draw exactly `pieces` (step 3: the room changes while the view is up).
     * A piece already drawn where it stands is kept, texture and all; a
     * piece gone is freed; a new one is built. The shell — floor, walls —
     * is the scene's to rebuild when the room itself changes.
     */
    sync(pieces: readonly Home3dPiece[]): void {
        if (this.disposed) return;
        this.standing = null;
        const wanted = new Map(pieces.map(piece => [pieceKey(piece), piece]));
        for (const [key, visual] of this.pieces) {
            if (wanted.has(key)) continue;
            disposeObject(visual.mesh);
            this.pieces.delete(key);
            const card = this.cards.findIndex(entry => entry.mesh === visual.mesh);
            if (card >= 0) this.cards.splice(card, 1);
        }
        for (const [key, piece] of wanted) {
            if (!this.pieces.has(key)) {
                // A piece whose picture is never drawn (`pictureless`) loads none.
                this.pieces.set(key, this.addPiece(piece, home3dPictureless(piece) ? null : this.art.furniture(piece)));
                this.showModel(piece.instanceId);
            }
        }
        this.seatSurfaceModels();
        this.layShadows();
    }

    /**
     * Every standing piece's contact shadow, over its drawn footprint
     * (`contactBlobOver`, #4819): a piece drawn as its picture keeps the
     * picture's, reaching back from its contact line (on its host's top for
     * a piece on a table); a piece a model stands for lies on the model's own
     * (`home3dModelBlob`), under the middle of its visible base at its
     * holder's height, so a model centered on a deep footprint or set back
     * against a wall never stands behind its shadow (owner 2026-11-23: "some
     * plants / pot floats in the air it seems"). The yard's house and a
     * slot's sign stand on theirs too. Run whenever a piece, a model or the
     * house comes or goes.
     */
    private layShadows(): void {
        if (this.disposed) return;
        const stood = new Map<string, THREE.Object3D>();
        for (const visual of this.models.values()) if (visual.holder) stood.set(visual.spot.instanceId, visual.holder);
        const footprints = [...this.pieces.values()].flatMap(visual => {
            if (!visual.shadow) return [];
            const holder = stood.get(visual.piece.instanceId);
            const plants = holder && flowerFootprints(holder);
            if (plants) return plants;
            return [(holder ? home3dModelBlob(holder) : null) ?? visual.shadow];
        });
        const house = this.houseFootprint();
        if (house) footprints.push(house);
        const sign = this.sign;
        if (sign) footprints.push(contactFootprintFlat(sign.mesh.position.x, 0, sign.mesh.position.z, sign.w));
        this.shadows.set(footprints.map(footprint => contactBlobOver({ ...footprint, y: footprint.y + HOME_3D.floorLift.shadow })));
    }

    /**
     * The yard's house's footprint while it stands: its model's visible
     * bounds, or its facade's (or card's) line with the house reaching back
     * from it. Null indoors, with none, and while it is held for its model.
     */
    private houseFootprint(): ContactBlob | null {
        const slot = this.houseSlot;
        if (slot?.model?.parent) return contactFootprintOf(slot.model);
        return slot?.placeholder?.parent ? contactFootprintFlat(slot.at.x, 0, slot.at.z, slot.at.w, true) : null;
    }

    /**
     * The key light casts a shadow map now (or not): the blobs stay, at
     * `contactShadow.underShadowMap` of their darkness under one, so a piece
     * is grounded at every preset and a model is never shaded twice over.
     * Under one the left wall casts too, its window cut out, and the key
     * lights the window's patch itself (`Home3dDiorama.setShadowMapped`).
     */
    setShadowMapped(mapped: boolean): void {
        if (this.disposed) return;
        this.shadowMapped = mapped;
        this.shadows.setOpacity(HOME_3D.shadowAlpha * (mapped ? HOME_3D.contactShadow.underShadowMap : 1));
        this.diorama?.setShadowMapped(mapped);
    }

    /** The blobs' opacity now: for a spec and the probe. */
    get shadowOpacity(): number {
        return this.shadows.opacity;
    }

    /** Every contact shadow laid now, in placement order: for a spec and the probe. */
    shadowBlobs(): NonNullable<ReturnType<ContactShadows['blobAt']>>[] {
        return Array.from({ length: this.shadows.count }, (_, i) => this.shadows.blobAt(i)!);
    }

    /**
     * Stand exactly these models (owner 2026-11-04: furniture as real 3D
     * models where they exist). A spot already standing is kept; a spot
     * gone is taken down (its file is the library's, never freed here); a
     * new one is asked for, and its piece's picture is hidden once the
     * model is in (the mesh stays, hidden, for the pick). After the room's
     * first stand, a new slot (a piece put down, moved or turned) holds its
     * picture hidden until the answer, so it never shows its 2D picture
     * before its model (owner playtest 2026-11-21; `ModelVisual.held`).
     * Call it after `sync`, with the same room's spots.
     *
     * The model is the piece from then on: highlighted it is outlined, and
     * see-through it fades in place (`fadeModel`). The picture never comes
     * back for an editor's cue.
     *
     * The yard stands only its flower beds and its flat rows' models
     * (`home3dYardStandsModel`): a bed's stage, tint and pose are its model,
     * and a flat row never draws its picture (as in the camp), while the
     * yard's other pieces stay their pictures, as they always have here.
     */
    syncModels(spots: readonly Home3dModelSpot[], source: Home3dModelSource): void {
        if (this.disposed) return;
        const standing = this.shell.outdoors ? spots.filter(home3dYardStandsModel) : spots;
        const wanted = new Map(standing.map(spot => [home3dModelKey(spot), spot]));
        const held = this.modelsStood;
        this.modelsStood = true;
        for (const [key, visual] of this.models) {
            if (wanted.has(key)) continue;
            visual.holder?.removeFromParent();
            freeCopies(visual);
            cancelRetry(visual);
            this.models.delete(key);
            this.showModel(visual.spot.instanceId);
        }
        for (const [key, spot] of wanted) {
            if (this.models.has(key)) continue;
            const visual: ModelVisual = { spot, holder: null, model: null, copies: null, ask: 0, retries: 0, retry: null, held };
            this.models.set(key, visual);
            if (held) this.showModel(spot.instanceId);
            void this.askModel(key, visual, source);
        }
        this.seatSurfaceModels();
        this.layShadows();
    }

    /**
     * Every surface piece's model onto the top of the model it stands on
     * (a candle on its table), wherever that top came out once the host
     * was scaled to its footprint, and every picture lying on a top (a
     * diary, `Home3dFloorDecal.on`) onto its host's model the same way, or
     * back on its host's picture's top while none stands. Run whenever a
     * piece or a model lands or leaves.
     */
    private seatSurfaceModels(): void {
        const holderOf = (id: string): THREE.Group | null => {
            let under: THREE.Group | null = null;
            for (const other of this.models.values()) if (other.spot.instanceId === id && other.holder) under = other.holder;
            return under;
        };
        for (const visual of this.models.values()) {
            const host = visual.spot.on;
            if (host === undefined || !visual.holder) continue;
            const seat = home3dSeat(visual.spot, holderOf(host));
            visual.holder.position.set(seat.x, seat.y, seat.z);
        }
        for (const { piece, mesh } of this.pieces.values()) {
            if (piece.kind !== 'floor' || piece.on === undefined) continue;
            const under = holderOf(piece.on);
            const top = under && new THREE.Box3().setFromObject(under);
            // Lying on the top means all of it on the top: its cell's spot, moved in until no edge hangs past one.
            mesh.position.set(
                top ? home3dWithin(piece.x, top.min.x, top.max.x, piece.w / 2) : piece.x,
                top ? top.max.y + HOME_3D.floorLift.rug : piece.y,
                top ? home3dWithin(piece.z, top.min.z, top.max.z, piece.h / 2) : piece.z,
            );
        }
    }

    /**
     * Ask the source again for every model slot (the video preset's model
     * tier moved, `Home3dScene.setGraphics`). What stands keeps standing
     * until its replacement lands, and for good when the source hands back
     * nothing or the same file (a row with no file at the new tier).
     * Resolves once every ask has settled, so the caller can free the files
     * nothing stands as any more (`modelObjects`).
     */
    reloadModels(source: Home3dModelSource): Promise<void> {
        if (this.disposed) return Promise.resolve();
        const asks = [...this.models].map(([key, visual]) => this.askModel(key, visual, source));
        const house = this.houseSlot;
        if (house?.ask) asks.push(this.askHouse(house, source));
        return Promise.all(asks).then(() => undefined);
    }

    /** The library's models standing now: everything `PmdModelLibrary.releaseUnused` must keep. */
    modelObjects(): THREE.Object3D[] {
        const standing = [...this.models.values()].flatMap(visual => (visual.model ? [visual.model] : []));
        const house = this.houseSlot?.model;
        return house ? [...standing, house] : standing;
    }

    /**
     * One ask for a slot's model. Only the slot's latest ask stands, so an
     * answer from before a reload never replaces the reload's. A model that
     * comes in casts the key light's shadow and takes it (the shadow map
     * draws only where the preset has one, `Home3dScene.setGraphics`).
     */
    private askModel(key: string, visual: ModelVisual, source: Home3dModelSource): Promise<void> {
        cancelRetry(visual);
        const ask = ++visual.ask;
        const { spot } = visual;
        const answered = () => {
            if (this.disposed || this.models.get(key) !== visual) return;
            this.retryModel(key, visual, source);
            if (!visual.held) return;
            visual.held = false;
            this.showModel(spot.instanceId);
        };
        return source.load(spot.modelId).then(
            model => {
                if (!model || this.disposed || this.models.get(key) !== visual || visual.ask !== ask) {
                    if (visual.ask === ask) answered();
                    return;
                }
                // The same file again (an untiered row) changes nothing.
                const file: unknown = model.userData[MODEL_FILE];
                if (visual.model && file !== undefined && visual.model.userData[MODEL_FILE] === file) return;
                const holder = this.standSpot(model, spot);
                holder.traverse(node => {
                    node.castShadow = true;
                    node.receiveShadow = true;
                });
                visual.holder?.removeFromParent();
                freeCopies(visual);
                visual.holder = holder;
                visual.model = model;
                visual.held = false;
                this.group.add(holder);
                this.showModel(spot.instanceId);
                this.seatSurfaceModels();
                this.layShadows();
            },
            answered,
        );
    }

    /**
     * A slot whose latest ask gave no model, asked again after its next wait
     * in `BALANCE.home3dModelRetryMs` while the source says another ask may
     * land (`Home3dModelSource.retryable`), its picture standing meanwhile
     * (Discord 2026-12-06: a chair whose one request failed stayed its
     * picture until the page reloaded). Not while a model already stands
     * (a tier swap that missed keeps the one it has), once the waits are
     * spent, or for a slot that is gone.
     */
    private retryModel(key: string, visual: ModelVisual, source: Home3dModelSource): void {
        const waits = BALANCE.home3dModelRetryMs;
        if (visual.model || visual.retry !== null || visual.retries >= waits.length) return;
        if (!source.retryable?.(visual.spot.modelId)) return;
        visual.retry = setTimeout(() => {
            visual.retry = null;
            if (this.disposed || this.models.get(key) !== visual || visual.model) return;
            visual.retries++;
            void this.askModel(key, visual, source);
        }, waits[visual.retries]);
    }

    /**
     * The garden of `room` as of `day` (the garden's day, as the 2D room's
     * `flowerLook` reads it): every bed's soil (wet where it drank, with a
     * sparkle over it) and radiant ring on the floor (`Camp3dGardenMarks`),
     * and each bed's petal tint on its picture while its model is not in.
     * Call it after `sync`, with the same room; no day, nothing is wet.
     */
    syncGarden(room: RoomLayout, day: string | undefined, defs?: Home3dDefLookup): void {
        if (this.disposed) return;
        this.garden.draw(room, { x: 0, y: 0 }, home3dGardenGround(room), day, defs);
        const before = new Map(this.flowerTints);
        this.flowerTints.clear();
        this.stillFlowers.clear();
        for (const item of room.placed) {
            const look = flowerLook(item, day);
            if (look) this.flowerTints.set(item.instanceId, look.tint);
            if (look?.still) this.stillFlowers.add(item.instanceId);
        }
        for (const visual of this.pieces.values()) {
            const id = visual.piece.instanceId;
            if (before.get(id) !== this.flowerTints.get(id)) this.tintPiece(visual);
        }
    }

    /** The garden's marks standing now (soil, damp: the beds that drank today, radiant), for a spec and the probe. */
    gardenMarks(): { readonly soil: number; readonly damp: number; readonly radiant: number } {
        return { soil: this.garden.soilCount(), damp: this.garden.markCount(), radiant: this.garden.ringCount() };
    }


    /**
     * Stand a library clone as the editor's ghost of `spot`, exactly as this
     * room stands the placed piece (`askModel`): a bed dressed for its look
     * with the room's tinted petals, any other piece fitted to its
     * footprint. The cursor dresses the holder in its own see-through copies
     * (`Home3dCursor`); the room keeps nothing of it.
     */
    standGhostModel(model: THREE.Object3D, spot: Home3dModelSpot): THREE.Group {
        const holder = this.standSpot(model, spot);
        this.placeGhostModel(holder, spot);
        return holder;
    }

    /** A model on its spot: a bed dressed for its look, a wall row's hung on the face, any other fitted to its footprint. */
    private standSpot(model: THREE.Object3D, spot: Home3dModelSpot): THREE.Group {
        if (spot.flower) return home3dStandFlower(model, spot, spot.flower, this.petalsMaterial);
        return spot.wall ? home3dHangModel(model, spot, spot.wall) : home3dStandModel(model, spot);
    }

    /** Move the ghost's holder onto `spot`: on the floor (a wall row's on the face, `home3dSpotBase`), or a piece on a table onto its host model's top (`seatSurfaceModels`' seat). */
    placeGhostModel(holder: THREE.Object3D, spot: Home3dModelSpot): void {
        if (spot.on === undefined) {
            const at = home3dSpotBase(spot);
            holder.position.set(at.x, at.y, at.z);
            return;
        }
        let under: THREE.Group | null = null;
        for (const visual of this.models.values()) if (visual.spot.instanceId === spot.on && visual.holder) under = visual.holder;
        const seat = home3dSeat(spot, under);
        holder.position.set(seat.x, seat.y, seat.z);
    }

    /**
     * Every standing model's lowest point against what it rests on, world
     * units: the floor (0), or for a surface piece the top of its host's
     * model. A gap is a piece drawn floating (owner 2026-11-23: "some plants
     * / pot floats in the air"). For a spec and the probe.
     */
    modelSupports(): { readonly instanceId: string; readonly modelId: string; readonly base: number; readonly support: number; readonly host: string | null }[] {
        const out: { instanceId: string; modelId: string; base: number; support: number; host: string | null }[] = [];
        for (const visual of this.models.values()) {
            if (!visual.holder?.visible) continue;
            visual.holder.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(visual.holder, true);
            if (box.isEmpty()) continue;
            const host = visual.spot.on;
            let support = 0;
            if (host !== undefined) {
                for (const other of this.models.values()) {
                    if (other.spot.instanceId !== host || !other.holder) continue;
                    other.holder.updateMatrixWorld(true);
                    support = new THREE.Box3().setFromObject(other.holder, true).max.y;
                }
            }
            out.push({ instanceId: visual.spot.instanceId, modelId: visual.spot.modelId, base: box.min.y, support, host: host ?? null });
        }
        return out;
    }

    /** The instance ids drawn as a model now, in placement order: for a spec and the probe. */
    modelled(): string[] {
        return [...this.models.values()].filter(visual => visual.holder?.visible).map(visual => visual.spot.instanceId);
    }

    /**
     * The anisotropy the floor's and walls' pictures are sampled with: the
     * tier's, capped by the GPU (`HOME_3D.surfaces.anisotropy`). A change
     * re-uploads only those few small pictures.
     */
    setSurfaceAnisotropy(anisotropy: number): void {
        const next = Math.max(1, Math.floor(Number.isFinite(anisotropy) ? anisotropy : 1));
        if (this.disposed || next === this.surfaceAnisotropy) return;
        this.surfaceAnisotropy = next;
        for (const texture of this.repeats) crispSurfaceTexture(texture, next);
        this.decalSampling.setAnisotropy(next);
    }

    /** The surfaces' anisotropy now, and how many floor pieces' pictures are sampled at it: for a spec and the probe. */
    surfaceSampling(): { readonly anisotropy: number; readonly surfaces: number; readonly decals: number; readonly decalAnisotropy: number } {
        return { anisotropy: this.surfaceAnisotropy, surfaces: this.repeats.length, decals: this.decalSampling.size, decalAnisotropy: this.decalSampling.anisotropy };
    }

    /** How much daylight comes through the window, 0 (night) to 1, and how far the sun has set: the shaft, its patch and the glass. A yard has none. */
    setDaylight(day: number, sunset = 0): void {
        if (!this.disposed) this.diorama?.setDaylight(day, sunset);
    }

    /**
     * Turn every card and turnaround to face the VIEW PLANE: all of them at
     * the camera's yaw, as Paper Mario's flat props stand, about the vertical
     * axis only. Not towards the camera's position — that fanned the cards
     * out across a wide room, each at its own angle.
     */
    faceView(yaw: number): void {
        for (const { mesh } of this.cards) mesh.rotation.y = yaw;
        if (this.sign) this.sign.mesh.rotation.y = yaw;
    }

    /**
     * Rock these pieces this draw (a rung bell, `home3dRingRocks`): radians
     * clockwise on screen, by instance id, each about its own feet, and
     * every piece that rocked last draw and is not listed now back at rest.
     * A card or a turnaround turns in its own plane (it already faces the
     * view plane, `faceView`); a box and a piece's model turn about the
     * axis towards the lens on the plan, at the camera's `yaw`, through the
     * footprint's centre on the floor: either way the piece leans across
     * the screen, as the 2D sprite does about its origin. Call it after
     * `faceView`, every draw; floor and wall decals never rock.
     */
    setRocks(rocks: ReadonlyMap<string, number>, yaw: number): void {
        if (this.disposed || (rocks.size === 0 && this.rocking.size === 0)) return;
        this.rockAxis.set(Math.sin(yaw), 0, Math.cos(yaw));
        for (const id of this.rocking) if (!rocks.has(id)) this.rockPiece(id, 0);
        this.rocking.clear();
        for (const [id, angle] of rocks) {
            this.rockPiece(id, angle);
            this.rocking.add(id);
        }
    }

    /** The pieces rocking now, in placement order: for a spec and the probe. */
    rockingPieces(): string[] {
        return this.instanceIds().filter(id => this.rocking.has(id));
    }

    /**
     * The colour of the town's light, for what is still drawn unlit: the
     * slot's sign (a multiply, the way the 2D plot grades its actors) and
     * the authored house's paired facade. The pieces are lit, so the yard's
     * night reaches them through the scene's lights, which carry this tint,
     * and never a second time here. White leaves them be.
     */
    setLightTint(colour: number): void {
        this.lightTint.set(colour);
        this.lightHex = colour;
        for (const visual of this.pieces.values()) this.tintPiece(visual);
        this.tintSign();
        this.house?.setLight(colour, this.duskMix);
    }

    /**
     * How far into the dusk the town is (`LightingFrame.duskMix`): the
     * authored house's own night sheet fades in by it. Nothing else reads it.
     */
    setDuskMix(duskMix: number): void {
        this.duskMix = duskMix;
        this.house?.setLight(this.lightHex, duskMix);
    }

    /** The authored house's cell for this draw: its flicker, on the scene's clock. */
    stepHouse(nowMs: number, reducedMotion: boolean): void {
        if (!this.disposed) this.house?.step(nowMs, reducedMotion);
    }

    /**
     * Every animated strip's frame for this draw (Reduce Motion holds frame
     * one, as 2D does), and each used strip's run from the frame's effects
     * (an open diary).
     */
    stepStrips(nowMs: number, reducedMotion: boolean, effects?: readonly WalkEffectFrame[]): void {
        if (!this.disposed) this.strips.step(nowMs, reducedMotion, effects);
    }

    /** How many pieces play an animated strip — for a spec and the probe. */
    stripCount(): number {
        return this.strips.size;
    }

    /** What the authored house shows now, or null without one — for a spec and the probe. */
    houseLook(): Home3dHouseLook | null {
        return this.house?.look() ?? null;
    }

    /**
     * Ask for the yard house's model (doc 77 §3.2, B1), as the camp asks
     * for it (`Camp3dProps`): each of the yard's `houseModels` in turn,
     * the first that comes standing on the facade's door point, at its
     * registry scale, lit by the scene and casting the key light's shadow
     * like the room's other models. The facade (or the card) is held off
     * the yard meanwhile and stands back if none comes: never shown and then
     * swapped. Once per room; a tier change re-asks through `reloadModels`.
     */
    standHouse(source: Home3dModelSource): void {
        const slot = this.houseSlot;
        if (this.disposed || !slot?.ids.length || slot.ask) return;
        slot.placeholder?.removeFromParent();
        this.layShadows();
        void this.askHouse(slot, source);
    }

    /**
     * Draw the yard's house see-through (`HOME_3D.seeThrough.opacity`)
     * while `hides` says what of it stands this frame (its model, else its
     * facade or card while drawn) is in the way of the editor's cursor
     * (`Home3dOccluders.hides`), else opaque. Every material it wears is the
     * room's own, its cut scaled with its opacity as a piece's is
     * (`fadePiece`); the authored facade fades in its shader.
     */
    setHouseSeeThrough(hides: (house: THREE.Object3D) => boolean): void {
        const slot = this.houseSlot;
        const standing = slot?.model ?? slot?.placeholder;
        const faded = !this.disposed && !!standing?.parent && standing.visible && hides(standing);
        if (faded === this.houseFaded) return;
        this.houseFaded = faded;
        const opacity = faded ? HOME_3D.seeThrough.opacity : 1;
        for (const object of [slot?.model, slot?.placeholder]) object?.traverse(node => {
            if (isOutlineMesh(node)) return;
            for (const material of [(node as THREE.Mesh).material ?? []].flat()) {
                material.userData['cut'] ??= material.alphaTest;
                material.alphaTest = (material.userData['cut'] as number) * opacity;
                material.transparent = faded;
                material.opacity = opacity;
                material.depthWrite = !faded;
                material.needsUpdate = true;
                const uniform = (material as THREE.ShaderMaterial).uniforms?.['uOpacity'];
                if (uniform) uniform.value = opacity;
            }
        });
    }

    /**
     * One ask down the house's slots: the first model that comes stands. A
     * failed download is a miss like any other, so the next slot is asked.
     * Only the latest ask's answer stands; with no model, what stands stays
     * (the placeholder is stood back if nothing does).
     */
    private async askHouse(slot: HouseSlot, source: Home3dModelSource): Promise<void> {
        const ask = ++slot.ask;
        for (const id of slot.ids) {
            const model = await source.load(id).catch(() => null);
            if (this.disposed || this.houseSlot !== slot || slot.ask !== ask) return;
            if (!model) continue;
            // The same file again (an untiered row) changes nothing.
            const file: unknown = model.userData[MODEL_FILE];
            if (file !== undefined && slot.model?.userData[MODEL_FILE] === file) return;
            model.name = `home-3d-yard-house:${id}`;
            // Its front on the facade's door line, as the camp stands it (`houseModelSetbackWorld`):
            // the library has already scaled it.
            model.position.set(slot.at.x, 0, slot.at.z - (slot.setbacks[id] ?? 0));
            model.traverse(node => {
                node.castShadow = node.receiveShadow = true;
                const mesh = node as THREE.Mesh;
                if (mesh.isMesh) mesh.material = Array.isArray(mesh.material) ? mesh.material.map(m => m.clone()) : mesh.material.clone();
            });
            if (slot.model) freeHouseModel(slot.model);
            slot.model = model;
            this.group.add(model);
            // The model took the placeholder's place for good.
            if (slot.placeholder) disposeObject(slot.placeholder);
            slot.placeholder = this.house = null;
            // Its materials are fresh copies, opaque: the next frame's sight lines fade it if they must.
            this.houseFaded = false;
            this.layShadows();
            return;
        }
        if (slot.placeholder && !slot.model) this.group.add(slot.placeholder);
        this.layShadows();
    }

    /**
     * The top of a friend-plot slot's sign, world units, where the view
     * stands its words; null without one, and until its picture is drawn.
     */
    lotSignTop(): { readonly x: number; readonly y: number; readonly z: number } | null {
        const sign = this.shell.outdoors ? this.sign : null;
        if (!sign?.mesh.visible) return null;
        const { x, z } = sign.mesh.position;
        return { x, y: sign.h, z };
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.settleReady(false);
        if (this.supportDeadline !== null) clearTimeout(this.supportDeadline);
        this.supportDeadline = null;
        // A model's geometry and materials are its library's, shared by every placement; a faded one's copies are the room's.
        for (const visual of this.models.values()) {
            visual.holder?.removeFromParent();
            freeCopies(visual);
            cancelRetry(visual);
        }
        this.models.clear();
        // The house model's geometry is the library's; its placeholder, held or standing, is the room's.
        const house = this.houseSlot;
        if (house?.model) freeHouseModel(house.model);
        if (house?.placeholder) disposeObject(house.placeholder);
        this.houseSlot = null;
        // The tinted petals are the room's copies; the garden's marks share their geometry across redraws.
        for (const material of this.petals.values()) material.dispose();
        this.petals.clear();
        this.garden.dispose();
        this.strips.dispose();
        this.decalSampling.dispose();
        this.stillFlowers.clear();
        this.flowerTints.clear();
        this.diorama?.dispose();
        this.diorama = null;
        // The blobs first: their geometry, material and falloff are theirs to free, once.
        this.shadows.dispose();
        disposeObject(this.group);
        for (const texture of this.repeats) texture.dispose();
        this.repeats.length = 0;
        for (const texture of this.occlusion) texture.dispose();
        this.occlusion.length = 0;
        this.cards.length = 0;
        this.rocking.clear();
        this.pieces.clear();
        this.standing = null;
        this.house = null;
        this.sign = null;
    }

    /**
     * The yard's ground: generic grass under everything, the camp painting's
     * cut over it (one picture, never repeated — it IS the ground there), the
     * margin's four bands dimmed, and the structure as an upright facade,
     * its bottom edge on the door point, facing the open front like the
     * plot's sprite. Lambert where light should fall, like a room's floor —
     * except an authored house, whose own night palette must not be lit a
     * second time: that is one unlit paired facade (`Home3dHouseFacade`).
     */
    private buildYard(yard: Home3dYardArt | null): void {
        const { grid } = this.shell;
        const shell = yard?.shell ?? home3dYardShell({ w: grid.w, h: grid.h }, null, null);
        const grass = this.groundPlane('home-3d-yard-grass', shell.pane, 0, new THREE.MeshLambertMaterial({ color: BALANCE.homeYard.grass }));
        this.group.add(grass);
        if (shell.ground && yard?.ground) {
            const material = new THREE.MeshLambertMaterial({ color: BALANCE.homeYard.grass });
            this.group.add(this.groundPlane('home-3d-yard-ground', shell.ground, HOME_3D.yardDecalLift.ground, material));
            this.paint(material, yard.ground, 1, 1);
        }
        const supportLoads: Promise<boolean>[] = [];
        const supports = yard?.supports ?? [];
        if (supports.length) this.group.visible = false;
        // Validate the full native source before any clipped fragments can grant readiness.
        const native = new Map<string, Promise<ReturnType<typeof home3dBoxPixels> | null>>();
        const failSupport = () => {
            if (this.disposed || this.supportFailed) return;
            this.supportFailed = true;
            this.group.visible = false;
            this.settleReady(false);
            yard?.onSupportFailure?.();
        };
        if (supports.length) this.supportDeadline = setTimeout(failSupport, BALANCE.cutsceneBeatDeadlineMs);
        for (const tile of supports) {
            if (!native.has(tile.art.image)) native.set(tile.art.image, Promise.resolve().then(() =>
                this.textures.load({ ...tile.art, region: null })).then(texture => {
                if (this.disposed || this.supportFailed || tile.art.image !== GROUND_TIMBER.image) return null;
                const pixels = home3dBoxPixels(texture);
                return pixels.width === GROUND_TIMBER.repeat && pixels.height === GROUND_TIMBER.repeat &&
                    pixels.data.length === GROUND_TIMBER.repeat ** 2 * 4 &&
                    pixels.data.every((value, index) => index % 4 !== 3 || value === 255) ? pixels : null;
            }).catch(() => null));
            const rect = home3dYardShell(grid, { region: tile.at, at: tile.at }, null).ground!;
            const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
            const mesh = this.groundPlane('home-3d-yard-support', rect, (HOME_3D.yardDecalLift.ground + HOME_3D.yardDecalLift.veil) / 2, material);
            mesh.visible = false;
            this.group.add(mesh);
            supportLoads.push(native.get(tile.art.image)!.then(async valid => {
                const region = tile.art.region;
                if (!valid || this.disposed || this.supportFailed || !region ||
                    ![region.x, region.y, region.w, region.h].every(Number.isSafeInteger) ||
                    region.x < 0 || region.y < 0 || region.w <= 0 || region.h <= 0 ||
                    region.x + region.w > GROUND_TIMBER.repeat || region.y + region.h > GROUND_TIMBER.repeat ||
                    region.w !== tile.at.w || region.h !== tile.at.h) return false;
                const texture = await this.textures.load(tile.art);
                if (this.disposed || this.supportFailed) return false;
                const pixels = home3dBoxPixels(texture);
                if (pixels.width !== region.w || pixels.height !== region.h || pixels.data.length !== region.w * region.h * 4 ||
                    !pixels.data.every((value, index) => index % 4 !== 3 || value === 255)) return false;
                for (let y = 0; y < region.h; y++) for (let x = 0; x < region.w; x++) for (let channel = 0; channel < 4; channel++) {
                    if (pixels.data[(y * region.w + x) * 4 + channel] !==
                        valid.data[((region.y + y) * valid.width + region.x + x) * 4 + channel]) return false;
                }
                material.map = texture;
                material.needsUpdate = true;
                mesh.visible = true;
                return true;
            }).catch(() => false));
        }
        if (supportLoads.length) void Promise.all(supportLoads).then(results => {
            if (this.disposed || this.supportFailed) return;
            if (this.supportDeadline !== null) clearTimeout(this.supportDeadline);
            this.supportDeadline = null;
            if (!results.every(Boolean)) { failSupport(); return; }
            this.group.visible = true;
            this.settleReady(true);
        });
        const veil = BALANCE.homeYard.veil;
        for (const band of shell.bands) {
            const material = new THREE.MeshBasicMaterial({
                color: veil.colour,
                transparent: true,
                opacity: veil.alpha,
                depthWrite: false,
            });
            const veilMesh = this.groundPlane('home-3d-yard-veil', band, HOME_3D.yardDecalLift.veil, material);
            this.veils.push(veilMesh);
            this.group.add(veilMesh);
        }
        this.buildLotSign(shell, yard?.sign ?? null);
        const house = yard?.house ?? null;
        const models = yard?.houseModels ?? [];
        if (!shell.house || (!house && !models.length)) return;
        this.houseSlot = { ids: [...models], setbacks: yard?.houseSetbacks ?? {}, at: shell.house, placeholder: null, model: null, ask: 0 };
        if (!house) return;
        if (house.kind === 'house') {
            this.house = new Home3dHouseFacade(shell.house, house, this.textures, () => !this.disposed);
            this.house.setLight(this.lightHex, this.duskMix);
            this.group.add(this.house.mesh);
            this.houseSlot.placeholder = this.house.mesh;
        } else {
            const { x, z, w, h } = shell.house;
            const material = new THREE.MeshLambertMaterial({ color: 0xffffff, alphaTest: 0.5, side: THREE.DoubleSide });
            const geometry = new THREE.PlaneGeometry(w, h);
            geometry.translate(0, h / 2, 0);
            const facade = new THREE.Mesh(geometry, material);
            facade.name = 'home-3d-yard-house';
            facade.position.set(x, 0, z);
            facade.visible = false;
            this.group.add(facade);
            this.houseSlot.placeholder = facade;
            void this.textures.load(house).then(
                texture => {
                    if (this.disposed) return;
                    material.map = texture;
                    material.needsUpdate = true;
                    facade.visible = true;
                },
                () => undefined,
            );
        }
    }

    /**
     * A slot's sign: one card, its bottom edge on its point, turned to the
     * view plane with the pieces and graded by the town's light as they are.
     * Invisible until its picture is in; the wood's colour if it never comes.
     */
    private buildLotSign(shell: Home3dYardShell, art: Home3dImageArt | null): void {
        if (!shell.sign || !art) return;
        const { x, z, w, h } = shell.sign;
        const material = new THREE.MeshBasicMaterial({ color: 0xffffff, alphaTest: PIECE_ALPHA_TEST, side: THREE.DoubleSide });
        const geometry = new THREE.PlaneGeometry(w, h);
        geometry.translate(0, h / 2, 0);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = 'home-3d-lot-sign';
        mesh.position.set(x, 0, z);
        mesh.visible = false;
        this.group.add(mesh);
        const sign = { mesh, material, w, h, base: 0xffffff };
        this.sign = sign;
        this.tintSign();
        void this.textures.load(art).then(
            texture => {
                if (this.disposed) return;
                material.map = texture;
                material.needsUpdate = true;
                mesh.visible = true;
            },
            () => {
                if (this.disposed) return;
                sign.base = LOT_SIGN_TINT;
                this.tintSign();
                mesh.visible = true;
            },
        );
    }

    private tintSign(): void {
        if (this.sign) this.sign.material.color.set(this.sign.base).multiply(this.lightTint);
    }

    private groundPlane(name: string, rect: Home3dGroundRect, lift: number, material: THREE.Material): THREE.Mesh {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(rect.w, rect.d), material);
        mesh.name = name;
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(rect.x, lift, rect.z);
        return mesh;
    }

    /**
     * One piece's picture or its model: the model wherever one has loaded,
     * see-through in place while the piece is (`fadeModel`), else the
     * picture, but never the picture of a `pictureless` floor or wall piece
     * (it stands as its model or nothing, #4720). Neither the highlight nor the
     * see-through ever trades a model for its picture. The picture's
     * material is what hides, so its mesh still takes a pick.
     */
    private showModel(instanceId: string): void {
        let modelled = false;
        for (const visual of this.models.values()) {
            if (visual.spot.instanceId !== instanceId) continue;
            // A slot still asking holds the picture back, as a standing model does.
            modelled ||= visual.held;
            if (!visual.holder) continue;
            modelled = true;
            visual.holder.visible = true;
            this.fadeModel(visual, this.seeThrough.has(instanceId));
        }
        for (const visual of this.pieces.values()) {
            if (visual.piece.instanceId !== instanceId) continue;
            (visual.mesh.material as THREE.Material).visible = !modelled && !home3dPictureless(visual.piece);
        }
    }

    /**
     * A model see-through (`HOME_3D.seeThrough.opacity`) or opaque, in the
     * room's own copies of its materials (made the first time it fades),
     * its cut scaled with its opacity as a picture's is (`fadePiece`). An
     * outline's ring is left alone.
     */
    private fadeModel(visual: ModelVisual, faded: boolean): void {
        const holder = visual.holder;
        if (!holder || (!faded && !visual.copies)) return;
        if (!visual.copies) {
            const copies: THREE.Material[] = [];
            holder.traverse(node => {
                const mesh = node as THREE.Mesh;
                if (!mesh.isMesh || isOutlineMesh(mesh)) return;
                const copy = (material: THREE.Material) => {
                    const own = material.clone();
                    own.userData['cut'] = material.alphaTest;
                    own.userData['opaque'] = { transparent: material.transparent, depthWrite: material.depthWrite, opacity: material.opacity };
                    copies.push(own);
                    return own;
                };
                mesh.material = Array.isArray(mesh.material) ? mesh.material.map(copy) : copy(mesh.material);
            });
            visual.copies = copies;
        }
        const share = faded ? HOME_3D.seeThrough.opacity : 1;
        for (const material of visual.copies) {
            const opaque = material.userData['opaque'] as { transparent: boolean; depthWrite: boolean; opacity: number };
            const opacity = opaque.opacity * share;
            if (material.opacity === opacity && material.transparent === (opaque.transparent || faded)) continue;
            material.opacity = opacity;
            material.alphaTest = (material.userData['cut'] as number) * share;
            material.transparent = opaque.transparent || faded;
            material.depthWrite = opaque.depthWrite && !faded;
            material.needsUpdate = true;
        }
    }

    /** One piece's rock, radians clockwise on screen: its card, box and model, whichever are drawn. */
    private rockPiece(instanceId: string, angle: number): void {
        for (const { piece, mesh } of this.pieces.values()) {
            if (piece.instanceId !== instanceId) continue;
            // A card's local z is the view axis once `faceView` turned it.
            if (piece.kind === 'card' || piece.kind === 'turnaround') mesh.rotation.z = -angle || 0;
            else if (piece.kind === 'box') mesh.quaternion.setFromAxisAngle(this.rockAxis, -angle || 0);
        }
        for (const visual of this.models.values()) {
            if (visual.spot.instanceId === instanceId) visual.holder?.quaternion.setFromAxisAngle(this.rockAxis, -angle || 0);
        }
    }

    /** Its colour under white light; the scene's lights do the rest. */
    private tintPiece(visual: PieceVisual): void {
        const material = visual.mesh.material as THREE.MeshLambertMaterial;
        // A flower bed's picture wears its petal tint, as the 2D bed's strip does.
        const base = visual.hasArt && !visual.mesh.userData['artFailed'] ? this.flowerTints.get(visual.piece.instanceId) ?? 0xffffff : visual.piece.tint;
        material.color.set(base);
    }

    /**
     * See-through or opaque. The cut is kept where it was: `alphaTest` is
     * compared with the texel's alpha TIMES the opacity, so it scales with
     * the opacity, or a faded piece would be cut away whole.
     */
    private fadePiece(visual: PieceVisual): void {
        const material = visual.mesh.material as THREE.MeshLambertMaterial;
        const faded = this.seeThrough.has(visual.piece.instanceId);
        const opacity = faded ? HOME_3D.seeThrough.opacity : 1;
        if (material.opacity === opacity && material.transparent === faded) return;
        material.transparent = faded;
        material.opacity = opacity;
        material.alphaTest = PIECE_ALPHA_TEST * opacity;
        material.depthWrite = !faded;
        material.needsUpdate = true;
    }

    private buildFloor(surface: Home3dSurfaceArt): void {
        const { floor } = this.shell;
        const occlusion = home3dOcclusionTexture(home3dFloorOcclusion(this.shell));
        // Read on uv channel 1, which the floor and every floor piece on it carry: one map for both.
        occlusion.channel = 1;
        const material = this.surfaceMaterial(HOME_3D.fallback.floor, occlusion);
        const geometry = new THREE.PlaneGeometry(floor.w, floor.d);
        geometry.setAttribute('uv1', geometry.getAttribute('uv').clone());
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = 'home-3d-floor';
        // The models' shadows fall on it where the preset draws a shadow map.
        mesh.receiveShadow = true;
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(floor.x, 0, floor.z);
        this.group.add(mesh);
        this.paintSurface(material, surface, 'floor', floor.cells.w, floor.cells.h);
        // A rug on it reads the same map where it lies (the plane's u from the left, v from the front).
        const left = floor.x - floor.w / 2;
        const front = floor.z + floor.d / 2;
        this.decalGround = { occlusion: { map: occlusion, uvAt: (x, z) => [(x - left) / floor.w, (front - z) / floor.d] } };
    }

    private buildWalls(surface: Home3dSurfaceArt, trim: number): void {
        const { floor, wallZ, faceHeight } = this.shell;
        const thickness = HOME_3D.wallThickness;
        const plain = new THREE.MeshLambertMaterial({ color: trim });
        const backOcclusion = home3dOcclusionTexture(home3dWallOcclusion(this.shell, 'back'));
        // Read on uv channel 1, which the back wall and every panel on it carry: one map for both.
        backOcclusion.channel = 1;
        const face = this.surfaceMaterial(HOME_3D.fallback.wall, backOcclusion);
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
        back.geometry.setAttribute('uv1', back.geometry.getAttribute('uv').clone());
        // Walls take the models' shadows and never cast one: the full-height
        // left wall stands on the key light's side.
        back.receiveShadow = true;
        back.position.set(floor.x, faceHeight / 2, wallZ - thickness / 2);
        this.group.add(back);
        this.paintSurface(face, surface, 'back', floor.cells.w, surface.repeatY);
        // A panel on it reads the same map where it hangs (the face's u from the left, v from the floor).
        const backLeft = floor.x - floor.w / 2;
        this.panelWall = { build: home3dPanelGeometry, occlusion: { map: backOcclusion, uvAt: (x, y) => [(x - backLeft) / floor.w, y / faceHeight] } };

        // The left wall stands full height, papered like the back, its face
        // (+x) towards the room; the right stays low and the front open: the
        // cutaway of the diorama reference (owner 2026-11-04).
        const depth = floor.d + thickness;
        const leftFace = this.surfaceMaterial(HOME_3D.fallback.wall, home3dOcclusionTexture(home3dWallOcclusion(this.shell, 'left')));
        const leftGeometry = new THREE.BoxGeometry(thickness, faceHeight, depth);
        // Two draw calls, not six: the face (+x, the box's first group) and the rest, contiguous.
        leftGeometry.clearGroups();
        leftGeometry.addGroup(0, 6, 0);
        leftGeometry.addGroup(6, Infinity, 1);
        const leftWall = new THREE.Mesh(leftGeometry, [leftFace, plain]);
        leftWall.name = 'home-3d-left-wall';
        leftWall.receiveShadow = true;
        const wallX = floor.x - floor.w / 2;
        leftWall.position.set(wallX - thickness / 2, faceHeight / 2, floor.z - thickness / 2);
        this.group.add(leftWall);
        // The face runs on inside the back wall's thickness, out of sight: the
        // woven picture spans the room's depth alone, so its texels stay square.
        this.paintSurface(leftFace, surface, 'left', floor.cells.h, surface.repeatY, depth / floor.d);

        const side = HOME_3D.sideWallThickness;
        const height = HOME_3D.sideWallHeight;
        const wall = new THREE.Mesh(new THREE.BoxGeometry(side, height, depth), plain);
        wall.name = 'home-3d-side-wall';
        wall.position.set(floor.x + floor.w / 2 + side / 2, height / 2, floor.z - thickness / 2);
        this.group.add(wall);

        this.diorama = buildHome3dDiorama(this.shell, wallX, faceHeight, this.art.backDoor, trim);
        this.diorama.setShadowMapped(this.shadowMapped);
        this.group.add(this.diorama.group);
    }

    /**
     * A floor or wall face's material: lit, sampled crisp, and shaded by its
     * occlusion map, which this room owns. Its flat colour until the picture.
     */
    private surfaceMaterial(colour: number, occlusion: THREE.Texture): THREE.MeshLambertMaterial {
        this.occlusion.push(occlusion);
        return crispSurfaceSampling(new THREE.MeshLambertMaterial({ color: colour, aoMap: occlusion }));
    }

    /**
     * Paper a floor or wall face: woven from its atlas when the surface
     * names a weave (`Home3dWeaveArt`, `cols` x `rows` tiles mapped ONCE
     * across the face, no repeat), else its one picture repeated, which is
     * also the fallback when the weave fails. `uSpan` is how much of the
     * face's u the woven picture's width covers past its end (the left
     * face's stretch inside the back wall), clamped there.
     */
    private paintSurface(
        material: THREE.MeshLambertMaterial,
        surface: Home3dSurfaceArt,
        face: Home3dWeaveFace,
        cols: number,
        rows: number,
        uSpan = 1,
    ): void {
        const weave = surface.weave;
        const albedo = surface.albedo ?? 1;
        if (!weave) {
            this.paint(material, surface.art, cols, rows, albedo);
            return;
        }
        const art: Home3dWeaveArt = { kind: 'weave', ...weave, face, cols, rows };
        void this.textures.load(art).then(
            texture => {
                if (this.disposed) return;
                const once = texture.clone();
                once.wrapS = THREE.ClampToEdgeWrapping;
                once.wrapT = THREE.ClampToEdgeWrapping;
                once.repeat.set(uSpan, 1);
                this.mapSurface(material, once, albedo);
            },
            () => {
                if (!this.disposed) this.paint(material, surface.art, cols, rows, albedo);
            },
        );
    }

    /**
     * Map a surface picture, repeated, onto a material once it arrives; flat
     * colour until then. The copy is linear, mipmapped and anisotropic
     * (`crispSurfaceTexture`), the material's crisp sampler keeping its
     * texels square close up.
     */
    private paint(material: THREE.MeshLambertMaterial, art: Home3dArt | null, repeatX: number, repeatY: number, albedo = 1): void {
        if (!art) return;
        void this.textures.load(art).then(
            texture => {
                if (this.disposed) return;
                const repeat = texture.clone();
                repeat.wrapS = THREE.RepeatWrapping;
                repeat.wrapT = THREE.RepeatWrapping;
                repeat.repeat.set(repeatX, repeatY);
                this.mapSurface(material, repeat, albedo);
            },
            () => undefined,
        );
    }

    /** Hand a surface its own copy of a picture, sampled crisp (`crispSurfaceTexture`), at its `albedo`; this room frees it. */
    private mapSurface(material: THREE.MeshLambertMaterial, texture: THREE.Texture, albedo: number): void {
        crispSurfaceTexture(texture, this.surfaceAnisotropy);
        this.repeats.push(texture);
        material.map = texture;
        material.color.setScalar(albedo);
        material.needsUpdate = true;
    }

    private addPiece(piece: Home3dPiece, art: Home3dImageArt | null): PieceVisual {
        const mesh = home3dPieceMesh(piece, art, this.textures, () => !this.disposed && mesh.parent !== null, {
            lit: true,
            strips: this.strips,
            stripHeld: () => this.stillFlowers.has(piece.instanceId),
            ground: this.decalGround,
            sampling: this.decalSampling,
            wall: this.panelWall,
        });
        let shadow: ContactBlob | null = null;
        if (piece.kind === 'card' || piece.kind === 'turnaround') {
            liftCardNormals(mesh.geometry);
            // Lit as a round model beside it is, and sampled crisp, so the cut edge holds still as the card turns.
            standingCard(mesh.material as THREE.MeshLambertMaterial);
            this.cards.push({ piece, mesh });
        }
        if ((piece.kind === 'card' || piece.kind === 'turnaround' || piece.kind === 'box') && piece.shadow) {
            // Turned about the floor's normal by its heading (doc 73); on its host's top for a piece on a table.
            const { x, y = 0, z, w, d, yaw } = piece.shadow;
            shadow = { x, y, z, w, d, ...(yaw === undefined ? {} : { yaw }) };
        }
        this.group.add(mesh);
        const visual = { piece, mesh, shadow, hasArt: art !== null };
        this.tintPiece(visual);
        this.fadePiece(visual);
        return visual;
    }
}
