import type { Signal } from '@angular/core';

import type { GraphicsSettingsService } from '../../../../core/services/graphics/graphics-settings.service';
import type { SceneService } from '../../../../core/services/scene/scene.service';
import type { GraphicsChoicePreset } from '../../../../shared/lib/graphics/graphics-settings';
import type { RoomLayout } from '../../../../shared/lib/home-layout/placement';
import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import { LookSwitches, pinnedTownLight, type LookTarget, type PinnedTime } from '../../../../shared/lib/three/look-switches';
import { PhaserLoopPark } from '../../../../shared/lib/three/phaser-park';
import type { Home3dActorClearance, Home3dScene } from './home-3d-scene';

export { pinnedTownLight };

/**
 * The room's probe, `__pmdTestApi.home3d`, whole (`installRoomProbe`; until
 * 2026-11-25 only its `look` and the pinned hour of `setTimeOfDay`, the rest
 * moved here to pay for the pieces' contact shadows, #4819). The view
 * reaches this module through a dynamic import, only where the test API is
 * on, so it is a chunk of its own that no player fetches
 * (`home-3d-chunk.spec.ts`), and neither the view nor the scene carries an
 * accessor for it: the members it reads are read here by name.
 */

/**
 * What the probe reads off `Home3dViewComponent`, by name, as the view
 * declares it (most of it private there). Declared here rather than taken
 * from the view's type, so the probe imports nothing of the view, which
 * reaches it by its dynamic import (`check-import-cycles.mjs` counts type
 * imports); the view hands itself over as this (`installProbe`).
 */
export interface RoomProbeView {
    readonly room: Signal<RoomLayout | null>;
    readonly scene: Home3dScene | null;
    readonly interrupted: Signal<boolean>;
    canvasRect(): DOMRect | null;
    readonly graphics: Pick<GraphicsSettingsService, 'setMode'>;
    pinnedLight: LightingFrame | null;
    readonly scenes: Pick<SceneService, 'getCurrentScene'>;
}

/** Install `__pmdTestApi.home3d` over `view`: what the live renderer drew, and where a cell is on screen, for the e2e seam. Returns the call that takes it down. */
export function installRoomProbe(view: RoomProbeView): () => void {
    const api = (window as unknown as { __pmdTestApi?: Record<string, unknown> }).__pmdTestApi;
    if (!api) return () => undefined;
    const benchPark = new PhaserLoopPark();
    const probe = {
        state: () => {
            const room = view['room']();
            return {
                frames: view['scene']?.frameCount() ?? 0,
                quality: view['scene']?.currentQuality ?? null,
                graphics: view['scene']?.graphicsState() ?? null,
                interrupted: view['interrupted'](),
                roomId: room?.id ?? null,
                /** The room's size in cells, or null with none: where its door is (`roomDoor`). */
                size: room ? { w: room.w, h: room.h } : null,
                placed: room?.placed.length ?? 0,
                camera: view['scene']?.cameraState() ?? null,
                lighting: view['scene']?.lighting() ?? null,
                modelled: view['scene']?.modelled() ?? [],
                ...(view['scene']?.counts() ?? { furniture: 0, cards: 0, boxes: 0, floorDecals: 0, wallDecals: 0, residents: 0, residentsShown: 0 }),
                ...(view['scene']?.drawn() ?? { instanceIds: [], cursorCrossed: false, ghost: false, ghostKind: null, highlighted: null, seeThrough: [] }),
            };
        },
        /**
         * Every drawn Pokémon against the room's walls, world units
         * (`roomActorClearance`): its body's reach, its depth, the
         * walls' faces, and `clear` when no part of it is inside a wall
         * (owner 2026-11-21). Null outdoors or with no scene.
         */
        walkerClearance: () => roomActorClearance(view['scene']),
        /**
         * Every standing model's lowest point against what it rests on,
         * world units (`Home3dRoom.modelSupports`): the floor, or its
         * host's top. A gap is a floating piece (owner 2026-11-23).
         */
        modelSupports: () => {
            const scene = view['scene'];
            return !scene || scene['disposed'] ? [] : scene['room'].modelSupports();
        },
        /** Where cell (x, y)'s centre is on screen, client px — so a spec clicks the room as a player does. */
        cellToClient: (x: number, y: number) => {
            const rect = view['canvasRect']();
            return rect && view['scene'] ? view['scene'].cellToClient(rect, { x, y }) : null;
        },
        /** Pin one preset (or 'auto', the software row under SwiftShader), as Settings → Video does: the flat-piece probe's sweep. */
        setPreset: (preset: GraphicsChoicePreset | 'auto') => view['graphics'].setMode(preset),
        /**
         * Pin the room's `outdoorLight` to one of the camp's rows ('day',
         * 'golden', 'night': the town's day, evening and night keyframes,
         * `pinnedTownLight`, in the look probe's own module) or to the
         * town's 'dusk', or null to follow the town's clock again, as
         * `camp3d.setTimeOfDay` pins the camp's.
         */
        setTimeOfDay: (time: PinnedTime | null) => {
            view['pinnedLight'] = time && pinnedTownLight(time);
            view['scene']?.relight();
        },
        /** doc 79's look switches over this room (`home-3d-probe.ts`, a dynamic import no player fetches); null with no scene. */
        look: async () => roomLook(view['scene']),
        /** Compare headless stepping with a sleeping loop; always restore it after the sample. */
        bench: async (ms = 500, phaserParked = false) => {
            if (phaserParked) benchPark.park(view['scenes'].getCurrentScene()?.game);
            try {
                return await (view['scene']?.bench(ms) ?? Promise.resolve(null));
            } finally {
                benchPark.wake();
            }
        },
    };
    api['home3d'] = probe;
    return () => {
        benchPark.wake();
        if (api['home3d'] === probe) delete api['home3d'];
    };
}

/**
 * Every actor's drawn body and the room's walls, world units, for
 * `walkerClearance` (owner 2026-11-21): where each is drawn, how far its
 * body reaches across, the z its depth stands on and whether it sorts
 * upright (`PmdBillboard.reach`), and the faces of the side walls and the
 * back wall. Null with no scene or no walls (the yard).
 */
function roomActorClearance(scene: Home3dScene | null): Home3dActorClearance | null {
    if (!scene) return null;
    const { floor, outdoors, wallZ } = scene['room'].shell;
    if (outdoors) return null;
    const actors: Home3dActorClearance['actors'] = [];
    scene['actors'].each((actor, billboard) => {
        if (billboard.mesh.visible) actors.push({ id: actor.id, x: scene['drawnX'].get(actor.id) ?? actor.anchor.x, z: actor.anchor.z, ...billboard.reach(scene['camera']) });
    });
    return { walls: { left: floor.x - floor.w / 2, right: floor.x + floor.w / 2, back: wallZ }, actors };
}

export interface RoomLook {
    /** The stage's renderer and scene, the post chain's AO pass while it draws, the actors and the placed pieces. */
    readonly target: LookTarget;
    readonly LookSwitches: typeof LookSwitches;
}

export function roomLook(scene: Home3dScene | null): RoomLook | null {
    if (!scene) return null;
    const stage = scene['stage'];
    const target: LookTarget = {
        renderer: stage.renderer,
        scene: stage.scene,
        post: () => {
            const post = scene['post'];
            if (!post || !scene['postActive']) return null;
            return {
                ambientOcclusion: scene['graphics'].ambientOcclusion,
                setAmbientOcclusion: (on: boolean) => post.setEffects({ ambientOcclusion: on, bloom: scene['graphics'].bloom }),
            };
        },
        // The room's fill is a hemisphere since #4819's room ticket: no flat ambient left to swap.
        ambient: null,
        sprites: () => scene['actors'].billboards().map(entry => entry.billboard.mesh),
        pieceObjects: instanceId => (scene['disposed'] ? [] : scene['room'].pieceObjects(instanceId)),
    };
    return { target, LookSwitches };
}
