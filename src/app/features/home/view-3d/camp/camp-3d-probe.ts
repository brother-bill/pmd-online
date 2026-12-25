import type { ElementRef, Signal } from '@angular/core';
import * as THREE from 'three';

import type { GraphicsAutoRun } from '../../../../core/services/graphics/graphics-auto-run';
import type { GraphicsSettingsService, GraphicsStepDown } from '../../../../core/services/graphics/graphics-settings.service';
import type { SceneService } from '../../../../core/services/scene/scene.service';
import type { Camp3dWalkService, PlotFacts } from '../../services/camp-3d-walk.service';
import type { HomeEditorStore } from '../../services/home-editor.store';
import type { HomePieceToolbarService } from '../../services/home-piece-toolbar.service';
import { qualityOfPreset, type GraphicsChoicePreset, type GraphicsQuality } from '../../../../shared/lib/graphics/graphics-settings';
import { LookSwitches, type LookTarget } from '../../../../shared/lib/three/look-switches';
import { PhaserLoopPark } from '../../../../shared/lib/three/phaser-park';
import type { Home3dActorReach } from '../home/home-3d-actors';
import type { Camp3dScene, Camp3dWalkerClearance } from './camp-3d-scene';
import type { CampTimeBlend, CampTimeOfDay } from './camp-time-of-day';

/**
 * The camp's probe, `__pmdTestApi.camp3d`, whole (`installCampProbe`; until
 * 2026-11-25 only its `look` and `walkerClearance`, the rest moved here to
 * pay for the pieces' contact shadows, #4819). The view reaches this module
 * through a dynamic import, only where the test API is on, so it is a chunk
 * of its own that no player fetches (`camp-3d-chunk.spec.ts`: the camp's
 * chunk had 13 B left under its cap on 2026-11-24). Neither the view nor the
 * scene carries an accessor for it; the members it reads are read here by
 * name.
 */

/**
 * What the probe reads off `Camp3dViewComponent`, by name, as the view
 * declares it (most of it private there). Declared here rather than taken
 * from the view's type, so the probe imports nothing of the view, which
 * reaches it by its dynamic import (`check-import-cycles.mjs` counts type
 * imports); the view hands itself over as this (`installProbe`), and the
 * view's own specs drive every member through the probe.
 */
export interface CampProbeView {
    readonly scene: Camp3dScene | null;
    readonly graphics: GraphicsSettingsService;
    readonly walk: Pick<Camp3dWalkService, 'inputYaw'>;
    readonly promptChip: Signal<{ text: string } | null>;
    readonly facts: PlotFacts | null;
    readonly editing: Signal<boolean>;
    readonly editor: Pick<HomeEditorStore, 'cursor'>;
    readonly pointedPiece: Signal<string | null>;
    readonly nameChip: Signal<{ text: string } | null>;
    readonly toolbar: Pick<HomePieceToolbarService, 'anchor'>;
    readonly interrupted: boolean;
    readonly autoRun: Pick<GraphicsAutoRun, 'stop' | 'begin'>;
    onAutoStepDown(step: GraphicsStepDown): void;
    readonly canvas: Signal<ElementRef<HTMLCanvasElement>>;
    canvasRect(): DOMRect;
    readonly scenes: Pick<SceneService, 'getCurrentScene'>;
    pinnedTime: CampTimeOfDay | null;
    timeOfDay(): CampTimeBlend;
}

/**
 * Install `__pmdTestApi.camp3d` over `view`: what the live renderer drew,
 * the camera's stop, and a bench, for the e2e seam and the PR's numbers. The
 * bench is doc 58 §1.7's: fps, buffer px, draw calls, live textures and the
 * window's peak JS heap, taken with Phaser stepping headless beside the
 * camp (as the walk runs) or, with `phaserParked`, asleep; the result says
 * which, and at what quality, so a pasted row stands on its own.
 * `e2e/probes/camp-3d-bench.spec.ts` takes it at the phone profile. Returns
 * the call that takes it down.
 */
export function installCampProbe(view: CampProbeView): () => void {
    const api = (window as unknown as { __pmdTestApi?: Record<string, unknown> }).__pmdTestApi;
    if (!api) return () => undefined;
    const benchPark = new PhaserLoopPark();
    const probe = {
        state: () => ({
            frames: view['scene']?.frameCount() ?? 0,
            quality: qualityOfPreset(view['graphics'].preset()),
            graphics: {
                mode: view['graphics'].mode(),
                preset: view['graphics'].preset(),
                settings: view['scene']?.currentGraphics ?? null,
                limits: view['scene']?.currentLimits ?? null,
            },
            models: view['scene']?.modelStats() ?? null,
            /** The GPU string Auto read (SwiftShader under CI's `--disable-gpu`). */
            gpu: view['scene']?.gpuRenderer() ?? null,
            interrupted: view['interrupted'],
            terrain: view['facts']?.terrainId ?? null,
            timeOfDay: view['scene']?.timeOfDay ?? null,
            /** How much of each row the light is: the town clock's blend, or a pin's row whole. */
            timeBlend: view['scene']?.timeBlend ?? null,
            camera: view['scene']?.cameraState() ?? null,
            /** The heading the player asked for, radians. */
            heading: view['scene']?.stageCamera.goal.az ?? null,
            /**
             * What the plot turns its walker's keys by (`Camp3dWalkService.inputYaw`,
             * doc 77 §6, W1): the azimuth the last drawn frame reported, so a walk
             * that wants grid-aligned keys waits for 0 here, not for `heading`.
             */
            inputYaw: view['walk'].inputYaw(),
            dist: view['scene']?.stageCamera.goal.dist ?? null,
            /** World units per plot px (the camp's ground field), so a spec reads `walkerClearance` positions in plot px. */
            worldPerPx: view['scene']?.['field']?.worldPerPx ?? null,
            prompt: view['promptChip']()?.text ?? null,
            counts: view['scene']?.counts() ?? null,
            /**
             * The facts the camp was built from (`PlotFacts`): its yard and
             * the grid's top-left among them, so a spec can hold a grown
             * yard's pieces to where they stood (#4606). One key: the
             * chunk is capped (`camp-3d-chunk.spec.ts`).
             */
            facts: view['facts'],
            /** The road sign's foot, lifted half a cell, in CSS px on the canvas; null off screen or with no sign. */
            signOnCanvas: signOnCanvas(view),
            /** True in editor mode (doc 77 §2.2): the docked editor's yard over the camp. */
            editing: view['editing'](),
            /**
             * Editing, what the editor layer draws (`Camp3dScene.editorDrawn`:
             * the cursor, its verdict, the ghost, the highlight and the
             * see-through), the store's cursor cell, the piece a pointer
             * points at, the name chip's words and where the piece
             * toolbar stands (client px, null with no bar); null walking.
             */
            editor: view['editing']()
                ? {
                    drawn: view['scene']?.editorDrawn() ?? null,
                    cursor: view['editor'].cursor(),
                    pointed: view['pointedPiece'](),
                    name: view['nameChip']()?.text ?? null,
                    toolbar: view['toolbar'].anchor(),
                }
                : null,
        }),
        /**
         * Editing, where yard cell (x, y)'s centre is on screen, client px
         * (`Camp3dScene.cellToClient`), so a spec clicks the yard as a
         * player does; null walking, with no camp, or off the yard.
         */
        cellToClient: (x: number, y: number) => {
            const scene = view['scene'];
            if (!view['editing']() || !scene) return null;
            return scene.cellToClient(view['canvas']().nativeElement.getBoundingClientRect(), { x, y });
        },
        /**
         * Walking, where plot px (x, y) on the ground is on screen, client
         * px (`Camp3dScene.plotToCanvas`), so a spec clicks the camp to walk
         * there as a player does; null editing, with no camp, or off the lens.
         */
        plotToClient: (x: number, y: number) => {
            const scene = view['scene'];
            if (view['editing']() || !scene) return null;
            const rect = view['canvasRect']();
            // Projected straight onto the client box, so the full view's zoom is already in it.
            const at = scene.plotToCanvas(x, y, 0, rect.width, rect.height);
            return at ? { x: rect.left + at.x, y: rect.top + at.y } : null;
        },
        /**
         * Every drawn Pokémon against the house, world units
         * (`campWalkerClearance`): the house's box, each body's feet, reach
         * and depth, and `clear` when no part of it is inside the house
         * (owner 2026-11-21). Null with no scene. Answered at once again
         * (2026-11-25): it was a promise while it waited on this chunk, which
         * `walker-wall-clearance.spec.ts` reads synchronously in a
         * `waitForFunction`, so that wait never ended.
         */
        walkerClearance: () => campWalkerClearance(view['scene']),
        /** Compare headless stepping with a sleeping loop; always restore it after the sample. */
        bench: async (ms = 500, phaserParked = false) => {
            if (phaserParked) benchPark.park(view['scenes'].getCurrentScene()?.game);
            try {
                const bench = await (view['scene']?.bench(ms) ?? Promise.resolve(null));
                const preset = view['graphics'].preset();
                return bench && { ...bench, phaser: phaserParked ? 'parked' : 'headless', preset, quality: qualityOfPreset(preset) };
            } finally {
                benchPark.wake();
            }
        },
        /**
         * Hold the camp's drawing to `fps` frames a second, or lift the
         * hold with 0 (`Camp3dScene.pace`); false with no camp drawing.
         * Auto judges none of a paced view's frames: its run stops
         * here and begins again from the lifted pace, as on a fresh
         * view, so a probe's rate is never taken for the device's.
         */
        pace: (fps: number): boolean => {
            const scene = view['scene'];
            if (!scene || view['interrupted']) return false;
            const wasPaced = scene.paced;
            scene.pace(fps);
            if (scene.paced) view['autoRun'].stop();
            else if (wasPaced) view['autoRun'].begin(scene.gpuRenderer());
            return true;
        },
        /**
         * Pin a quality (or 'auto') as Settings → Video would: Full is the
         * High preset, Light the Low one. The phone probe benches both in one boot.
         */
        setQuality: (mode: GraphicsQuality | 'auto') => view['graphics'].setMode(mode === 'auto' ? 'auto' : mode === 'light' ? 'low' : 'high'),
        /**
         * Auto's step down to `preset`, told as on a device's first (the
         * view's own `onAutoStepDown`): the screen notice's e2e forces it
         * rather than waiting out a slow GPU's watch (owner 2026-11-30).
         */
        stepDown: (preset: GraphicsStepDown['preset']) => view['onAutoStepDown']({ preset, tell: true }),
        /** Pin one preset (or 'auto', the software row under SwiftShader), as Settings → Video does: the flat-piece probe's sweep. */
        setPreset: (preset: GraphicsChoicePreset | 'auto') => view['graphics'].setMode(preset),
        /** doc 79's look switches over this camp (`camp-3d-probe.ts`, a dynamic import no player fetches); null with no scene. */
        look: async () => campLook(view['scene']),
        /** Pin the camp's light ('day', 'golden', 'night'), or null to follow the town's clock again. */
        setTimeOfDay: (time: CampTimeOfDay | null) => {
            view['pinnedTime'] = time;
            view['scene']?.setTimeOfDay(view['timeOfDay']());
        },
    };
    api['camp3d'] = probe;
    return () => {
        benchPark.wake();
        if (api['camp3d'] === probe) delete api['camp3d'];
    };
}

/** The road sign's foot, lifted half a cell, in CSS px on the view's canvas; null off screen, with no sign or no scene. */
function signOnCanvas(view: CampProbeView): { x: number; y: number } | null {
    const sign = view['facts']?.sign;
    const canvas = view['canvas']().nativeElement;
    const scene = view['scene'];
    if (!sign || !canvas || !scene) return null;
    const rect = canvas.getBoundingClientRect();
    return scene.plotToCanvas(sign.x, sign.y, 0.5, rect.width, rect.height);
}

/**
 * Every drawn Pokémon and the house's standing box, world units (owner
 * 2026-11-21): each one's feet and its body's reach (`PmdBillboard.reach`).
 * Null with no scene.
 */
export function campWalkerClearance(scene: Camp3dScene | null): Camp3dWalkerClearance | null {
    if (!scene) return null;
    const object = scene['props'].houseObject();
    const box = object ? new THREE.Box3().setFromObject(object) : null;
    const actors: Home3dActorReach[] = [];
    scene['actors'].each((actor, billboard) => {
        if (billboard.mesh.visible) actors.push({ id: actor.id, x: actor.anchor.x, z: actor.anchor.z, ...billboard.reach(scene['camera']) });
    });
    return { house: box && !box.isEmpty() ? { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z } : null, actors };
}

/** Doc 79's look switches over a camp: the target the switches act on, and their class. */
export interface CampLook {
    /** The renderer, the scene, the post chain's AO pass while it draws, the actors and the yard's pieces. */
    readonly target: LookTarget;
    readonly LookSwitches: typeof LookSwitches;
}

export function campLook(scene: Camp3dScene | null): CampLook | null {
    if (!scene) return null;
    const target: LookTarget = {
        renderer: scene['renderer'],
        scene: scene['scene'],
        post: () => {
            const post = scene['post'];
            if (!post || !scene['postActive']) return null;
            return {
                ambientOcclusion: scene['graphics'].ambientOcclusion,
                setAmbientOcclusion: (on: boolean) => post.setEffects({ ambientOcclusion: on, bloom: scene['graphics'].bloom }),
            };
        },
        ambient: null,
        sprites: () => scene['actors'].billboards().map(entry => entry.billboard.mesh),
        pieceObjects: instanceId => scene['props'].pieceObjects(instanceId),
    };
    return { target, LookSwitches };
}
