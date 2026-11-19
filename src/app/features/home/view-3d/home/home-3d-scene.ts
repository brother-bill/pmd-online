import * as THREE from 'three';

import { HOME_3D, type Home3dQuality } from '../../../../shared/config/home-3d.config';
import { ambientAtHour, homeStyleAmbient, type HomeStyleId } from '../../../../shared/config/home/home-style.config';
import {
    AMBIENCE_PARTICLE,
    AMBIENCE_SCALE,
    LIGHT_TINT,
    type RoomAmbience,
    type RoomLight,
    type RoomLightTint,
} from '../../../../shared/config/room-effects.config';
import { furnitureLightStrength } from '../../lib/furniture-light-3d';
import { clamp01 } from '../../../../shared/lib/util/clamp';
import { resolveRoomEffects } from '../../lib/room-effects';
import type { Home3dRoomFrame } from '../../services/home-3d-overlay.service';
import { home3dActors, type Home3dActor } from './home-3d-actors';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import type { Cell, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import type { PlacementMode } from '../../../../shared/lib/home-snapshot/placement-pose';
import { collectLights } from '../../../../shared/lib/three/card-lighting';
import { placeOrbitCamera } from '../../../../shared/lib/three/orbit-placement';
import { PmdActorBillboards } from '../../../../shared/lib/three/pmd-actor-billboards';
import { PmdAssetTextures } from '../../../../shared/lib/three/pmd-asset-textures';
import { PmdBillboard } from '../../../../shared/lib/three/pmd-billboard';
import { PmdModelLibrary, type PmdModelLibraryDeps } from '../../../../shared/lib/three/pmd-model-library';
import type { OrbitPose } from '../../../../shared/lib/three/pmd-orbit-camera';
import { PmdSpriteSheets } from '../../../../shared/lib/three/pmd-sprite-sheets';
import { ParticleFlipbook, particleSheetPath, type ParticleFlipbookSheet } from '../../../../shared/lib/three/particle-flipbook';
import { createStageRenderer, ThreeStage, type ThreeStageBench } from '../../../../shared/lib/three/three-stage';
import type { Home3dArt } from './home-3d-art';
import { Home3dCursor, type Home3dCursorState } from './home-3d-cursor';
import { Home3dDigOutline, home3dAmbienceSpots, home3dRingRocks } from './home-3d-effects';
import { Home3dLamps, home3dLampSources, type Home3dLampMode, type Home3dLampState } from './home-3d-lamps';
import { HOME_3D_WORLD_PER_PX, home3dPieces, home3dPiecesOn, home3dShell } from './home-3d-layout';
import type { Home3dHouseLook } from './home-3d-house';
import { Home3dPicker, type Home3dPick, type Home3dViewRect } from './home-3d-pick';
import { home3dModelSpots } from './home-3d-models';
import { Home3dRoom, type Home3dModelSource, type Home3dRoomArt, type Home3dRoomCounts } from './home-3d-room';
import { Home3dOccluders } from './home-3d-see-through';

const NONE: ReadonlySet<string> = new Set();

export interface Home3dSceneOptions {
    readonly resolveAssetUrl: (relative: string) => string;
    /**
     * The pose for this frame (`Home3dStageCamera.step`, plus the view's pad
     * poll), given the room frame this draw reads (`frame`) — read ONCE a
     * tick and shared, never rebuilt by the camera.
     */
    readonly camera: {
        step(dtSec: number, frame: Home3dRoomFrame | null): Readonly<OrbitPose>;
        /** The follow's damped, clamped x pivot, read AFTER step; null keeps the room centred. */
        targetX?(): number | null;
    };
    readonly onContextLost: () => void;
    /**
     * A frame threw. The loop has already stopped (no next frame is asked
     * for), so the owner reports it and takes the same way out as a lost
     * context; called once.
     */
    readonly onFrameError: (error: unknown) => void;
    readonly reducedMotion?: boolean;
    readonly art: Home3dRoomArt;
    /** The live room (walker, ghosts, residents, prompt): asked for once per drawn frame. */
    readonly frame?: () => Home3dRoomFrame | null;
    /** The frame this draw read, once the camera stands where it will render from. */
    readonly framed?: (frame: Home3dRoomFrame | null) => void;
    /**
     * The town lighting's tint for now (`LightingFrame.tint`), how far into
     * the night it is, and how far into the dusk (`duskMix`, which fades in
     * an authored house's own night sheet) — read while the YARD is on
     * screen, which is lit like the town outside rather than like a room
     * (owner playtest 2026-10-07). Absent: the yard is lit at noon.
     */
    readonly outdoorLight?: () => { readonly tint: number; readonly nightStrength: number; readonly duskMix: number };
    /**
     * The structure the room is in (`HOME_STYLES`): its ambient is the
     * room's light where no set, rug or swatch names one, as in 2D
     * (`PlotScene.applyRoomLight`). Absent: the house.
     */
    readonly style?: HomeStyleId;
    /**
     * The video preset's model tier is `phone` (Low, Medium and the software
     * row): lamps lay a glow on the floor rather than cast a point light, as
     * on the `light` quality. Read once, as the model tier is.
     */
    readonly phoneTier?: boolean;
    /**
     * The room's furniture models (owner 2026-11-04): the library's deps
     * but its URLs and its renderer, which are the scene's. Absent, no
     * piece is asked for as a model and every one stays its picture.
     */
    readonly models?: Omit<PmdModelLibraryDeps, 'resolveUrl' | 'textureSupport'>;
    /**
     * The 2D particle manifest's row for a short key, resolved as the 2D
     * room resolves it (`ParticleLoaderService.sheet`), or null: the room's
     * ambience plays that sheet. Absent, or null for the key (a sheet the
     * manifest lacks, `snow` today), the room has no ambience and no error.
     */
    readonly particleSheet?: (shortKey: string) => ParticleFlipbookSheet | null;
}

/** What the room's effects draw now: for a spec and the probe. */
export interface Home3dEffectsState {
    /** The pieces a ring is rocking, by instance id. */
    readonly rocking: readonly string[];
    /** Is the dig-up target's outline drawn? */
    readonly dig: boolean;
    /** The ambience playing: its manifest key and how many emitters drew last frame; null with none. */
    readonly ambience: { readonly key: string; readonly emitters: number } | null;
}

/** The residents' tint: none, the room's lights grade them as they grade the cards. */
const WHITE = new THREE.Color(0xffffff);

/** The clock's answer when there is none: noon, white. */
const NOON = { tint: 0xffffff, nightStrength: 0, duskMix: 0 } as const;

/** The placeholder a model load hands back when there is no model: never drawn. */
const NO_MODEL = new THREE.Object3D();

/** A resident to stand in the room: who, which coat, which cell. */
export interface Home3dSceneResident {
    readonly species: string;
    readonly shiny: boolean;
    readonly x: number;
    readonly y: number;
}

/**
 * The home's 3D renderer (ticket #1583), on a `ThreeStage`: the stage owns
 * the `WebGLRenderer`, the RAF loop, the bench and the context, and
 * `dispose()` frees every geometry, material and texture before it.
 *
 * Step 3 edits through it without it writing anything: the view hands it
 * the editor's room whenever the room changes (`showRoom`) and the
 * editor's cursor whenever that moves (`setCursor`), and asks it which
 * cell a pointer is over (`pick`). The answer goes to `HomeEditorStore`.
 */
export class Home3dScene {
    private readonly stage: ThreeStage<Home3dQuality>;
    private readonly camera = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, 1, HOME_3D.cameraNear, HOME_3D.cameraFar);
    private readonly pivot = new THREE.Vector3();
    private readonly tint = new THREE.Color(0xffffff);
    private readonly ambient = new THREE.AmbientLight();
    private readonly key = new THREE.DirectionalLight();
    /** The pieces that give light, and the point lights or glow they give it with. */
    private readonly lamps = new Home3dLamps();
    /** The room's own light, from what is in it (`resolveRoomEffects`): a set's, a rug's or a swatch's, else none. */
    private roomLight: RoomLight | undefined;
    private readonly mood = new THREE.Color();
    private readonly rim = new THREE.Color(HOME_3D.lighting.moon.rimColour);
    /** When the yard last read the clock; -Infinity forces a read. */
    private lightSampledAt = Number.NEGATIVE_INFINITY;
    private readonly textures: PmdAssetTextures;
    private readonly sprites: PmdSpriteSheets;
    private readonly models: PmdModelLibrary | null = null;
    /** The room's pictures and models still on their way, for `whenSettled`. */
    private readonly loading = new Set<Promise<unknown>>();
    private readonly modelSource: Home3dModelSource = {
        load: id => this.track(this.models ? this.models.load(id, NO_MODEL) : Promise.resolve(NO_MODEL))
            .then(model => (model === NO_MODEL ? null : model)),
    };
    private room: Home3dRoom;
    private layout: RoomLayout;
    private surfaceKey: string;
    private cursor: Home3dCursor;
    private readonly picker = new Home3dPicker();
    private readonly cursorAt = new THREE.Vector3();
    /** The editor's cursor as last set, for the see-through. */
    private cursorState: Home3dCursorState | null = null;
    /** What stands on the cursor's cells: its subject, never see-through. */
    private subjects: ReadonlySet<string> = NONE;
    private readonly occluders = new Home3dOccluders();
    /** This frame's occluders: scratch, handed to the room. */
    private readonly occluding = new Set<string>();
    private readonly projected = new THREE.Vector3();
    /** The selection highlight's piece, carried into a rebuilt room. */
    private highlight: string | null = null;
    /**
     * A loaded billboard joins the scene once, when its sheet lands;
     * `dispose` takes it out. Each stands on a soft contact shadow on the
     * floor, the whole room's residents one draw.
     */
    private readonly actors = new PmdActorBillboards<Home3dActor>(billboard => this.stage.scene.add(billboard.mesh), {
        contactShadows: { name: 'home-3d-actor-shadows', feet: actor => actor.anchor, ground: () => 0, lift: HOME_3D.floorLift.shadow },
    });
    /** The lights this draw lights the residents with (`collectLights`), as it lights the cards and the models. */
    private readonly lights: THREE.Light[] = [];
    /** Scratch for an actor's feet: `setAnchor` copies it. */
    private readonly anchor = new THREE.Vector3();
    /** This draw's animation clock, for `drawActor`. */
    private actorClock = 0;
    private cssHeight = 1;
    /** The share of the canvas's width, on the right, the room is framed clear of (`setFrameInset`). */
    private inset = 0;
    private reducedMotion: boolean;
    /** This draw's rung pieces (`home3dRingRocks`): scratch, handed to the room. */
    private readonly rocks = new Map<string, number>();
    /** The dig-up carry's target, on the floor under the actors. */
    private readonly digOutline = new Home3dDigOutline();
    /**
     * The room's ambience (doc 31 §2.2): which sheet over which room
     * (`key`), and its flipbook once the sheet's picture is in. Null with
     * none: no ambience named, no sheet for it, or Reduce Motion.
     */
    private ambience: { readonly key: string; readonly sheet: string; flipbook: ParticleFlipbook | null } | null = null;
    private disposed = false;
    /** The GPU's anisotropy cap, read once from the renderer (1 where it gives none, as a headless spec's). */
    private maxAnisotropy = 1;

    constructor(
        canvas: HTMLCanvasElement,
        layout: RoomLayout,
        private readonly options: Home3dSceneOptions,
        /** Changes when the room's shell must be rebuilt rather than its pieces synced (`showRoom`). */
        surfaceKey = '',
    ) {
        this.reducedMotion = options.reducedMotion ?? false;
        this.textures = new PmdAssetTextures(options.resolveAssetUrl);
        this.sprites = new PmdSpriteSheets({ resolveUrl: options.resolveAssetUrl });
        this.stage = new ThreeStage<Home3dQuality>(canvas, {
            camera: this.camera,
            draw: (dt, nowMs) => this.draw(dt, nowMs),
            onFrameError: error => options.onFrameError(error),
            onContextLost: () => options.onContextLost(),
            maxDevicePixelRatio: { full: HOME_3D.maxDevicePixelRatio, light: HOME_3D.light.maxDevicePixelRatio },
            quality: 'full',
            createRenderer: next => this.createRenderer(next),
        });
        // The context exists from here: a throw while the room is built
        // would leave the view no scene to dispose, so free it before rethrowing.
        let room: Home3dRoom | null = null;
        try {
            if (options.models) {
                this.models = new PmdModelLibrary({
                    ...options.models,
                    textureSupport: this.stage.renderer,
                    resolveUrl: options.resolveAssetUrl,
                });
            }
            this.stage.scene.background = new THREE.Color(HOME_3D.fallback.background);

            const { keyPosition } = HOME_3D.lighting;
            this.key.position.set(keyPosition.x, keyPosition.y, keyPosition.z);
            this.stage.scene.add(this.ambient, this.key, this.lamps.group, this.digOutline.mesh);
            const actorShadows = this.actors.shadowGroup;
            if (actorShadows) this.stage.scene.add(actorShadows);
            this.lamps.setMode(this.lampMode(this.stage.quality));

            const capabilities = (this.stage.renderer as Partial<Pick<THREE.WebGLRenderer, 'capabilities'>>).capabilities;
            this.maxAnisotropy = Math.max(1, capabilities ? capabilities.getMaxAnisotropy() : 1);
            this.layout = layout;
            this.surfaceKey = surfaceKey;
            room = this.buildRoom(layout, options.art);
            this.room = room;
            this.light(0);
            this.cursor = this.buildCursor(layout);
        } catch (error) {
            this.disposed = true;
            room?.dispose();
            this.lamps.dispose();
            this.models?.dispose();
            this.sprites.dispose();
            this.textures.dispose();
            this.stage.dispose();
            throw error;
        }
    }

    /** The GPU boundary; headless tests keep the real room, frame loop and camera. */
    protected createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
        return createStageRenderer(canvas);
    }

    /** Retired rooms settle false; only the current room may finish the current visit. */
    isReady(): boolean { return !this.disposed && this.room.isReady; }

    async whenReady(): Promise<boolean> {
        while (!this.disposed) {
            const room = this.room;
            const success = await room.ready;
            if (this.disposed) return false;
            if (room === this.room) return success;
        }
        return false;
    }

    /**
     * Resolves once every picture and model the room has asked for so far
     * has landed or failed, or after `maxMs`: the first frame worth showing
     * (`Home3dViewComponent` holds the door's cover until then). Pictures
     * asked for while waiting are waited for too.
     */
    async whenSettled(maxMs: number): Promise<void> {
        const deadline = new Promise<void>(resolve => setTimeout(resolve, maxMs));
        const drained = (async () => {
            while (!this.disposed && this.loading.size > 0) await Promise.allSettled([...this.loading]);
        })();
        await Promise.race([drained, deadline]);
    }

    /** The instance ids drawn as a 3D model now: the probe's view of the furniture. */
    modelled(): string[] {
        return this.disposed ? [] : this.room.modelled();
    }

    start(): void {
        if (this.disposed) return;
        this.stage.start();
    }

    /**
     * The editor's room, again: after a placement, a pick-up, an undo, a
     * new swatch or a switch of room. Pieces are synced in place; a
     * different shell (another room, another size, other surfaces —
     * `surfaceKey`) is rebuilt, and the camera's pivot moves with it.
     */
    showRoom(layout: RoomLayout, art: Home3dRoomArt, surfaceKey: string): void {
        if (this.disposed) return;
        const sameShell =
            surfaceKey === this.surfaceKey &&
            layout.id === this.layout.id &&
            layout.w === this.layout.w &&
            layout.h === this.layout.h;
        this.layout = layout;
        this.subjects = this.subjectsOf(this.cursorState);
        if (sameShell) {
            const pieces = home3dPieces(layout);
            this.room.sync(pieces);
            this.room.syncModels(home3dModelSpots(layout), this.modelSource);
            this.lamps.setSources(home3dLampSources(pieces));
            // A rug, a swatch or a set that names an ambience changes it at once.
            this.syncAmbience();
            // A rug or a set that names a light changes the room's at once.
            const light = this.roomLightOf(layout, this.room.shell.outdoors);
            if (light !== this.roomLight) {
                this.roomLight = light;
                this.lightSampledAt = Number.NEGATIVE_INFINITY;
            }
            return;
        }
        this.surfaceKey = surfaceKey;
        this.room.dispose();
        this.room = this.buildRoom(layout, art);
        this.room.setHighlight(this.highlight);
        this.cursor.dispose();
        this.cursor = this.buildCursor(layout);
        this.lightSampledAt = Number.NEGATIVE_INFINITY;
        this.light(performance.now());
    }

    /**
     * What the lights are now, for the probe: which world, the colour on the
     * residents, the room's own light (`LIGHT_TINT`'s name, or null for the
     * style's), and the lamps.
     */
    lighting(): {
        readonly outdoors: boolean;
        readonly ambient: number;
        readonly key: number;
        readonly tint: number;
        readonly roomLight: RoomLight | null;
        readonly lamps: Home3dLampState;
    } {
        return {
            outdoors: this.room.shell.outdoors,
            ambient: this.ambient.color.getHex(),
            key: this.key.color.getHex(),
            tint: this.tint.getHex(),
            roomLight: this.roomLight ?? null,
            lamps: this.lamps.state(),
        };
    }

    /**
     * The room's light now, as the 2D room lays it (`PlotScene.applyRoomLight`):
     * the room-effects light when one wins (a choice, never biased by the
     * hour), else the structure's ambient leaned toward the hour outside.
     */
    private roomTint(frame: { readonly tint: number; readonly nightStrength: number; readonly duskMix: number }): RoomLightTint {
        if (this.roomLight) return LIGHT_TINT[this.roomLight];
        return ambientAtHour(homeStyleAmbient(this.options.style ?? 'house'), frame);
    }

    /**
     * Light the room. In a ROOM: its own light — `indoor`'s warm ambient
     * and key leaned toward the room's tint (`roomTint`, by its alpha times
     * `moodMix`), so a set, a rug or the structure warms or cools the room as
     * it does in 2D, the residents graded by that tint as the 2D overlay
     * grades them, the window's shaft turning from sun to moon, and the key
     * (from the window's side) taking a cool moonlit rim at night. In the
     * YARD: the town's light for this instant — a white sun and sky through
     * the town tint, the sun going out with the night, and the same tint on
     * the residents and the unlit sign (the 2D plot's actor grade). Either
     * way the lamps come up as the day goes. Re-read at most once a
     * `outdoorSampleMs`: the sky moves over minutes, not frames.
     */
    private light(nowMs: number): void {
        const { indoor, outdoor, outdoorSampleMs, moodMix, moon } = HOME_3D.lighting;
        if (nowMs - this.lightSampledAt < outdoorSampleMs) return;
        this.lightSampledAt = nowMs;
        const frame = this.options.outdoorLight?.() ?? NOON;
        const day = 1 - clamp01(frame.nightStrength);
        this.lamps.setStrength(furnitureLightStrength(day));
        if (!this.room.shell.outdoors) {
            const tint = this.roomTint(frame);
            this.mood.set(tint.colour);
            const lean = clamp01(tint.alpha * moodMix);
            this.ambient.color.set(indoor.ambient.colour).lerp(this.mood, lean);
            this.ambient.intensity = indoor.ambient.intensity;
            this.key.color.set(indoor.key.colour).lerp(this.mood, lean).lerp(this.rim, moon.rimMix * (1 - day));
            this.key.intensity = indoor.key.intensity;
            // The residents, as the 2D overlay lays the tint over them.
            this.tint.set(0xffffff).lerp(this.mood, clamp01(tint.alpha));
            this.room.setLightTint(0xffffff);
            this.room.setDaylight(day);
            return;
        }
        this.mood.set(frame.tint);
        this.ambient.color.set(outdoor.ambient.colour).multiply(this.mood);
        this.ambient.intensity = outdoor.ambient.intensity;
        this.key.color.set(outdoor.key.colour).multiply(this.mood);
        this.key.intensity = outdoor.key.intensity * day;
        this.tint.set(frame.tint);
        this.room.setLightTint(frame.tint);
        this.room.setDuskMix(frame.duskMix);
    }

    /** The room's effects light; the yard is lit by the town, never by a rug or a set. */
    private roomLightOf(layout: RoomLayout, outdoors: boolean): RoomLight | undefined {
        return outdoors ? undefined : resolveRoomEffects(layout).light;
    }

    /** Point lights on `full`; a glow on the floor on `light` and the phone tier. */
    private lampMode(quality: Home3dQuality): Home3dLampMode {
        return quality === 'light' || this.options.phoneTier ? 'glow' : 'lights';
    }

    /**
     * The editor's cursor and the piece in hand, or null for none. While
     * there is one, every frame draws the standing pieces in its way
     * see-through (`HOME_3D.seeThrough`); with none — walk mode, the editor
     * closed — every piece is opaque again at once.
     */
    setCursor(state: Home3dCursorState | null): void {
        if (this.disposed) return;
        this.cursor.set(state);
        this.cursorState = state;
        this.subjects = this.subjectsOf(state);
        if (!state) this.room.setSeeThrough(NONE);
        if (state) {
            const { rect } = state;
            const midU = (rect.u0 + rect.u1) / 2;
            const midV = (rect.v0 + rect.v1) / 2;
            if (rect.surface === 'floor') this.cursorAt.set(midU, 0, midV);
            else this.cursorAt.set(midU, midV, this.room.shell.wallZ);
        }
    }

    /**
     * The floor or wall cell under a client point on the canvas at `rect` — the first raycaster (`Home3dPicker`) —
     * snapped to its cell or, under `free` placement (doc 73 §6), a float cell.
     */
    pick(rect: Home3dViewRect, clientX: number, clientY: number, mode: PlacementMode = 'snap'): Cell | null {
        if (this.disposed) return null;
        return this.picker.pick(this.camera, this.layout, rect, clientX, clientY, mode);
    }

    /** The standing piece under a client point, at its anchor cell; else `pick`'s cell, with no piece. */
    pickPiece(rect: Home3dViewRect, clientX: number, clientY: number, mode: PlacementMode = 'snap'): Home3dPick | null {
        if (this.disposed) return null;
        return this.picker.pickPiece(this.camera, this.layout, rect, clientX, clientY, this.room.standingPieces(), mode);
    }

    /** The selection highlight: one piece, by instance id, or none (`Home3dRoom.setHighlight`). */
    setHighlight(instanceId: string | null): void {
        if (this.disposed) return;
        this.highlight = instanceId;
        this.room.setHighlight(instanceId);
    }

    /**
     * Where a world point is drawn on a `width` x `height` CSS px canvas,
     * from the top left — through the camera as it stands this frame, view
     * offset and all. Null when the point is behind the lens.
     */
    toCanvas(point: THREE.Vector3Like, width: number, height: number): { x: number; y: number } | null {
        if (this.disposed) return null;
        const ndc = this.projected.set(point.x, point.y, point.z).project(this.camera);
        if (!Number.isFinite(ndc.x) || !Number.isFinite(ndc.y) || ndc.z < -1 || ndc.z > 1) return null;
        return { x: ((ndc.x + 1) / 2) * width, y: ((1 - ndc.y) / 2) * height };
    }

    /** Where a cell's centre is on screen, client px — for the e2e seam's real click. */
    cellToClient(rect: Home3dViewRect, cell: Cell): { x: number; y: number } {
        return this.picker.project(this.camera, this.layout, rect, cell);
    }

    /** The instance ids the room draws now, whether the cursor crosses a refusal out, and which piece is lit. */
    drawn(): {
        readonly instanceIds: readonly string[];
        readonly cursorCrossed: boolean;
        readonly ghost: boolean;
        readonly highlighted: string | null;
        readonly seeThrough: readonly string[];
    } {
        return {
            instanceIds: this.room.instanceIds(),
            cursorCrossed: this.cursor.crossed,
            ghost: this.cursor.ghostMesh !== null,
            highlighted: this.room.highlightedPiece(),
            seeThrough: this.room.seenThrough(),
        };
    }

    /** What the yard's authored house shows now (cell, night share), or null without one — for a spec and the probe. */
    houseLook(): Home3dHouseLook | null {
        return this.disposed ? null : this.room.houseLook();
    }

    /**
     * The top of a friend-plot slot's sign (doc 22 §6.4), world units, where
     * the view stands its words over it; null without one, or until drawn.
     */
    lotSignTop(): { readonly x: number; readonly y: number; readonly z: number } | null {
        return this.disposed ? null : this.room.lotSignTop();
    }

    /** `width`/`height` in device pixels; the density cap is the quality's. */
    resize(width: number, height: number, dpr: number): void {
        const size = this.disposed ? null : this.stage.resize(width, height, dpr);
        if (!size) return;
        this.cssHeight = size.cssHeight;
        this.camera.aspect = width / Math.max(1, height);
        this.project(width, height);
    }

    /**
     * Frame the room clear of the right-hand `fraction` of the canvas (the
     * docked palette's): the lens's centre moves to the middle of what is
     * left, so the pivot — the room, or the follow — is drawn there. The
     * picture still fills the canvas; the pick and the probe's projection
     * read the same matrix, so a click lands where it is drawn.
     */
    setFrameInset(fraction: number): void {
        const inset = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
        if (this.disposed || inset === this.inset) return;
        this.inset = inset;
        const size = this.stage.size;
        if (size) this.project(size.width, size.height);
    }

    /**
     * Light: one pixel per CSS pixel, and the lamps glow rather than cast.
     * The room itself is the same, its contact shadows included: one draw
     * at every tier. Its floor and walls are mipmapped on both tiers; Light
     * samples them with less anisotropy (`HOME_3D.surfaces.anisotropy`).
     */
    setQuality(quality: Home3dQuality): void {
        if (this.disposed || quality === this.stage.quality) return;
        this.stage.setQuality(quality);
        // The pool hides on Light (one recompile, here) and the glow takes over.
        this.lamps.setMode(this.lampMode(quality));
        this.room.setSurfaceAnisotropy(this.surfaceAnisotropy());
    }

    /** The floor's and walls' anisotropy on this tier, within the GPU's cap (`HOME_3D.surfaces.anisotropy`). */
    private surfaceAnisotropy(): number {
        return Math.min(this.maxAnisotropy, HOME_3D.surfaces.anisotropy[this.stage.quality]);
    }

    get currentQuality(): Home3dQuality {
        return this.stage.quality;
    }

    setReducedMotion(on: boolean): void {
        this.reducedMotion = on;
        // Reduce Motion turns the ambience off, as 2D does, rather than freezing it.
        this.syncAmbience();
    }

    /** The ring's rock, the dig outline and the ambience, as drawn now. */
    effects(): Home3dEffectsState {
        const ambience = this.ambience;
        return {
            rocking: this.disposed ? [] : this.room.rockingPieces(),
            dig: this.digOutline.mesh.visible,
            ambience: ambience ? { key: ambience.sheet, emitters: ambience.flipbook?.playing ?? 0 } : null,
        };
    }

    frameCount(): number {
        return this.stage.frameCount();
    }

    /** The GPU behind the stage, for Auto's first guess. */
    gpuRenderer(): string {
        return this.stage.gpuRenderer();
    }

    counts(): Home3dRoomCounts & { readonly residents: number; readonly residentsShown: number } {
        return { ...this.room.counts(), residents: this.actors.ids().filter(id => id.startsWith('roster:')).length, residentsShown: this.actors.billboards().filter(entry => entry.id.startsWith('roster:')).length };
    }

    /** Where the lens is, and which way the cards face: the probe's view of the camera. */
    cameraState(): { readonly x: number; readonly y: number; readonly z: number } {
        const { x, y, z } = this.camera.position;
        return { x, y, z };
    }

    /** Frame times against wall time, for Auto's verdict and the probe. Renderer-only. */
    bench(ms: number): Promise<ThreeStageBench | null> {
        return this.stage.bench(ms);
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.actors.dispose();
        this.cursor.dispose();
        this.clearAmbience();
        this.digOutline.dispose();
        this.room.dispose();
        this.lamps.dispose();
        this.models?.dispose();
        this.sprites.dispose();
        this.textures.dispose();
        this.stage.dispose();
    }

    /** The projection: the camera's aspect, shifted left by half the inset. */
    private project(width: number, height: number): void {
        if (this.inset > 0) this.camera.setViewOffset(width, height, (width * this.inset) / 2, 0, width, height);
        else this.camera.clearViewOffset();
        this.camera.updateProjectionMatrix();
    }

    private buildRoom(layout: RoomLayout, art: Home3dRoomArt): Home3dRoom {
        const shell = home3dShell(layout);
        this.pivot.set(shell.centre.x, shell.centre.y, shell.centre.z);
        const pieces = home3dPieces(layout);
        const room = new Home3dRoom(shell, pieces, art, { load: next => this.track(this.loadArt(next)) });
        room.setSurfaceAnisotropy(this.surfaceAnisotropy());
        room.syncModels(home3dModelSpots(layout), this.modelSource);
        this.lamps.setSources(home3dLampSources(pieces));
        this.roomLight = this.roomLightOf(layout, shell.outdoors);
        this.stage.scene.add(room.group);
        this.syncAmbience();
        return room;
    }

    /**
     * Play the room's ambience, as the 2D room does (`PlotScene.applyRoomAmbience`):
     * the sheet its rows name (`resolveRoomEffects(...).ambience`,
     * `AMBIENCE_PARTICLE`), at `AMBIENCE_SCALE`, looping over the 2D room's
     * own emitter cells, all of it one draw (`ParticleFlipbook`). Idempotent:
     * the same sheet over the same room keeps playing. Off under Reduce
     * Motion; nothing, and no error, when the manifest has no such sheet or
     * its picture never arrives.
     */
    private syncAmbience(): void {
        if (this.disposed) return;
        const layout = this.layout;
        const ambience = this.reducedMotion ? undefined : resolveRoomEffects(layout).ambience;
        const sheet = ambience ? this.options.particleSheet?.(AMBIENCE_PARTICLE[ambience]) ?? null : null;
        const key = ambience && sheet ? `${sheet.key}@${layout.w}x${layout.h}` : null;
        if (key === (this.ambience?.key ?? null)) return;
        this.clearAmbience();
        if (!ambience || !sheet || !key) return;
        const playing: { readonly key: string; readonly sheet: string; flipbook: ParticleFlipbook | null } = { key, sheet: sheet.key, flipbook: null };
        this.ambience = playing;
        void this.textures.image(particleSheetPath(sheet)).then(
            texture => {
                if (this.disposed || this.ambience !== playing) return;
                playing.flipbook = this.ambienceFlipbook(sheet, texture, ambience, layout);
                this.stage.scene.add(playing.flipbook.mesh);
            },
            () => undefined,
        );
    }

    private ambienceFlipbook(sheet: ParticleFlipbookSheet, texture: THREE.Texture, ambience: RoomAmbience, layout: RoomLayout): ParticleFlipbook {
        const flipbook = new ParticleFlipbook(sheet, texture, {
            name: 'home-3d-ambience',
            worldPerPx: HOME_3D_WORLD_PER_PX * AMBIENCE_SCALE[ambience],
            loop: true,
            opacity: HOME_3D.effects.ambienceOpacity,
        });
        flipbook.setSpots(home3dAmbienceSpots(layout));
        return flipbook;
    }

    private clearAmbience(): void {
        this.ambience?.flipbook?.dispose();
        this.ambience = null;
    }

    /** The pieces standing on the cursor's cells, and the one it snapped to. */
    private subjectsOf(state: Home3dCursorState | null): ReadonlySet<string> {
        if (!state?.cells) return state?.target ? new Set([state.target]) : NONE;
        const on = home3dPiecesOn(this.layout, state.cells);
        if (state.target) on.add(state.target);
        return on;
    }

    /** This frame's see-through: whatever stands between the lens and the cursor, once the camera and the cards are placed. */
    private seeThrough(): void {
        const state = this.cursorState;
        if (!state) return;
        const standing = this.room.standingPieces();
        const target = state.target ? standing.get(state.target) : undefined;
        this.occluders.find(this.camera, state.rect, this.room.shell.wallZ, standing, this.subjects, [this.cursor.ghostMesh, target], this.occluding);
        this.room.setSeeThrough(this.occluding);
    }

    private buildCursor(layout: RoomLayout): Home3dCursor {
        const cursor = new Home3dCursor(layout, { load: art => this.loadArt(art) });
        this.stage.scene.add(cursor.group);
        return cursor;
    }

    /** Count a load towards `whenSettled` until it lands or fails. */
    private track<T>(load: Promise<T>): Promise<T> {
        this.loading.add(load);
        const done = () => { this.loading.delete(load); };
        load.then(done, done);
        return load;
    }

    private loadArt(art: Home3dArt): Promise<THREE.Texture> {
        if (art.kind === 'atlas') return this.textures.atlasFrame(art.base, art.frame);
        return art.region ? this.textures.imageRegion(art.image, art.region) : this.textures.image(art.image);
    }

    private readonly mountActor = async (actor: Home3dActor): Promise<PmdBillboard> => {
        const sheet = await this.sprites.load(getPMDSpriteInfo(actor.species).spriteId, actor.animations, actor.variant);
        return new PmdBillboard(sheet, { facing: actor.facing, animation: actor.animation });
    };

    /** One mounted actor, this draw: stand it, face it, animate it. */
    private readonly drawActor = (actor: Home3dActor, billboard: PmdBillboard): void => {
        const clock = this.actorClock;
        billboard.setAnchor(this.anchor.set(actor.anchor.x, 0, actor.anchor.z));
        billboard.facing = actor.facing;
        if (billboard.animationName !== actor.animation) billboard.play(actor.animation, clock);
        // Lit as a standing card is, by the room's own lights (its mood, the
        // key, a lamp's point light): the tint is theirs, never a second grade.
        billboard.update(clock, {
            camera: this.camera,
            viewportPx: this.stage.viewport,
            tint: WHITE,
            worldPerTexel: HOME_3D.worldPerTexel,
            lights: this.lights,
        });
    };

    /** One frame's placing, before the stage renders it. */
    private draw(dt: number, nowMs: number): void {
        // The room frame, once: the camera follows its walker, the view
        // places its prompt from it, and its actors are drawn from it.
        const roomFrame = this.options.frame?.() ?? null;
        const pose = this.options.camera.step(dt, roomFrame);
        this.pivot.x = this.options.camera.targetX?.() ?? this.room.shell.centre.x;
        placeOrbitCamera(this.camera, this.pivot, pose);
        this.light(nowMs);
        // The authored house's flicker cell; reduced motion holds its first phase.
        this.room.stepHouse(nowMs, this.reducedMotion);
        // The lamps nearest the pivot take the lights; reduced motion holds a flame steady.
        this.lamps.step(nowMs, this.reducedMotion, this.pivot);
        // Cards face the view plane, at the camera's yaw (doc 56 §4).
        this.room.faceView(pose.az);
        // A rung bell rocks about its feet across the screen (no rock under Reduce Motion).
        this.room.setRocks(home3dRingRocks(roomFrame?.effects, nowMs, this.reducedMotion, this.rocks), pose.az);
        // The dig-up carry's target, on the floor.
        this.digOutline.set(this.layout, roomFrame?.dig);
        // The ambience's frames, tinted by the room's light as 2D's overlay tints them.
        const flipbook = this.ambience?.flipbook;
        if (flipbook) {
            flipbook.setTint(this.tint);
            flipbook.step(nowMs);
        }
        // One CSS px at the cursor's distance, so its lines keep their width at any zoom.
        const distance = this.camera.position.distanceTo(this.cursorAt);
        const worldPerPx = (2 * distance * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)) / this.cssHeight;
        this.cursor.frame(worldPerPx, pose.az);
        this.seeThrough();
        this.options.framed?.(roomFrame);
        this.actors.sync(home3dActors(this.layout, roomFrame), this.mountActor, nowMs);
        // Reduced motion holds every actor on its first frame.
        this.actorClock = this.reducedMotion ? 0 : nowMs;
        collectLights(this.stage.scene, this.lights);
        this.actors.each(this.drawActor);
        this.actors.drawShadows(this.camera);
    }
}
