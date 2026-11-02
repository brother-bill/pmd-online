import * as THREE from 'three';

import { HOME_3D, type Home3dQuality } from '../../shared/config/home-3d.config';
import type { Home3dRoomFrame } from '../../core/services/home/home-3d-overlay.service';
import { home3dActors, type Home3dActor } from './home-3d-actors';
import { getPMDSpriteInfo } from '../../shared/lib/pokemon-data';
import type { Cell, RoomLayout } from '../../shared/lib/home/placement';
import { placeOrbitCamera } from '../../shared/lib/three/orbit-placement';
import { PmdAssetTextures } from '../../shared/lib/three/pmd-asset-textures';
import { PmdBillboard } from '../../shared/lib/three/pmd-billboard';
import type { OrbitPose } from '../../shared/lib/three/pmd-orbit-camera';
import { PmdSpriteSheets } from '../../shared/lib/three/pmd-sprite-sheets';
import type { ThreeQualityBench } from '../../shared/lib/three/three-quality.service';
import type { Home3dArt } from './home-3d-art';
import { Home3dCursor, type Home3dCursorState } from './home-3d-cursor';
import { home3dPieces, home3dPiecesOn, home3dShell } from './home-3d-layout';
import type { Home3dHouseLook } from './home-3d-house';
import { Home3dPicker, type Home3dPick, type Home3dViewRect } from './home-3d-pick';
import { Home3dRoom, type Home3dRoomArt, type Home3dRoomCounts } from './home-3d-room';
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
}

/** A resident to stand in the room: who, which coat, which cell. */
export interface Home3dSceneResident {
    readonly species: string;
    readonly shiny: boolean;
    readonly x: number;
    readonly y: number;
}

/** What a bench saw: the shared Auto verdict's input, plus what the probe prints. */
export interface Home3dBench extends ThreeQualityBench {
    readonly bufferPx: { readonly width: number; readonly height: number };
    readonly drawCalls: number;
}

/**
 * The home's 3D renderer (ticket #1583) — the lake's lifecycle (docs 44, 48):
 * one `WebGLRenderer` on the view's own canvas, a RAF loop while it is up,
 * and `dispose()` that frees every geometry, material and texture and then
 * `forceContextLoss()`es, so a phone that opens it ten times does not keep
 * ten contexts.
 *
 * Step 3 edits through it without it writing anything: the view hands it
 * the editor's room whenever the room changes (`showRoom`) and the
 * editor's cursor whenever that moves (`setCursor`), and asks it which
 * cell a pointer is over (`pick`). The answer goes to `HomeEditorStore`.
 */
export class Home3dScene {
    private readonly renderer: THREE.WebGLRenderer;
    private readonly scene = new THREE.Scene();
    private readonly camera = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, 1, HOME_3D.cameraNear, HOME_3D.cameraFar);
    private readonly viewport = new THREE.Vector2(1, 1);
    private readonly pivot = new THREE.Vector3();
    private readonly tint = new THREE.Color(0xffffff);
    private readonly ambient = new THREE.AmbientLight();
    private readonly key = new THREE.DirectionalLight();
    /** When the yard last read the clock; -Infinity forces a read. */
    private lightSampledAt = Number.NEGATIVE_INFINITY;
    private readonly textures: PmdAssetTextures;
    private readonly sprites: PmdSpriteSheets;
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
    /** A loaded billboard joins the scene once, when its sheet lands; `dispose` takes it out. */
    private readonly actors = new Home3dActorBillboards(billboard => this.scene.add(billboard.mesh));
    /** Scratch for an actor's feet: `setAnchor` copies it. */
    private readonly anchor = new THREE.Vector3();
    /** This draw's animation clock, for `drawActor`. */
    private actorClock = 0;
    private cssHeight = 1;
    /** The share of the canvas's width, on the right, the room is framed clear of (`setFrameInset`). */
    private inset = 0;
    private raf = 0;
    private lastMs = 0;
    private frames = 0;
    /** Auto and probes each own a window, removed on completion or disposal. */
    private readonly benches = new Map<ReturnType<typeof setTimeout>, {
        frames: number;
        readonly resolve: (bench: Home3dBench | null) => void;
    }>();
    private quality: Home3dQuality = 'full';
    private reducedMotion: boolean;
    private lastSize: [number, number, number] | null = null;
    private disposed = false;

    constructor(
        private readonly canvas: HTMLCanvasElement,
        layout: RoomLayout,
        private readonly options: Home3dSceneOptions,
        /** Changes when the room's shell must be rebuilt rather than its pieces synced (`showRoom`). */
        surfaceKey = '',
    ) {
        this.reducedMotion = options.reducedMotion ?? false;
        this.textures = new PmdAssetTextures(options.resolveAssetUrl);
        this.sprites = new PmdSpriteSheets({ resolveUrl: options.resolveAssetUrl });
        this.renderer = this.createRenderer(canvas);
        // The context exists from here: a throw while the room is built
        // would leave the view no scene to dispose, so free it before rethrowing.
        let room: Home3dRoom | null = null;
        try {
            this.renderer.outputColorSpace = THREE.SRGBColorSpace;
            this.scene.background = new THREE.Color(HOME_3D.fallback.background);

            const { keyPosition } = HOME_3D.lighting;
            this.key.position.set(keyPosition.x, keyPosition.y, keyPosition.z);
            this.scene.add(this.ambient, this.key);

            this.layout = layout;
            this.surfaceKey = surfaceKey;
            room = this.buildRoom(layout, options.art);
            this.room = room;
            this.light(0);
            this.cursor = this.buildCursor(layout);
        } catch (error) {
            this.disposed = true;
            room?.dispose();
            this.sprites.dispose();
            this.textures.dispose();
            this.renderer.dispose();
            this.renderer.renderLists.dispose();
            this.renderer.forceContextLoss();
            this.scene.clear();
            throw error;
        }

        canvas.addEventListener('webglcontextlost', this.contextLost, false);
    }

    /** The GPU boundary; headless tests keep the real room, frame loop and camera. */
    protected createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
        return new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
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

    start(): void {
        if (this.raf || this.disposed) return;
        this.lastMs = performance.now();
        this.raf = requestAnimationFrame(this.frame);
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
            this.room.sync(home3dPieces(layout));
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

    /** What the lights are now, for the probe: which world, and the colour on the pieces. */
    lighting(): { readonly outdoors: boolean; readonly ambient: number; readonly key: number; readonly tint: number } {
        return {
            outdoors: this.room.shell.outdoors,
            ambient: this.ambient.color.getHex(),
            key: this.key.color.getHex(),
            tint: this.tint.getHex(),
        };
    }

    /**
     * Light the room: warm from inside in a room, and in the YARD the town's
     * light for this instant — a white sun and sky through the town tint, the
     * sun going out with the night, and the same tint on the unlit cards and
     * residents (the 2D plot's actor grade). Re-read at most once a
     * `outdoorSampleMs`: the sky moves over minutes, not frames.
     */
    private light(nowMs: number): void {
        const { indoor, outdoor, outdoorSampleMs } = HOME_3D.lighting;
        if (!this.room.shell.outdoors) {
            if (this.lightSampledAt !== Number.POSITIVE_INFINITY) {
                this.ambient.color.set(indoor.ambient.colour);
                this.ambient.intensity = indoor.ambient.intensity;
                this.key.color.set(indoor.key.colour);
                this.key.intensity = indoor.key.intensity;
                this.tint.set(0xffffff);
                this.room.setLightTint(0xffffff);
                // Indoors never changes; mark it done until the room does.
                this.lightSampledAt = Number.POSITIVE_INFINITY;
            }
            return;
        }
        if (nowMs - this.lightSampledAt < outdoorSampleMs) return;
        this.lightSampledAt = nowMs;
        const frame = this.options.outdoorLight?.() ?? { tint: 0xffffff, nightStrength: 0, duskMix: 0 };
        this.ambient.color.set(outdoor.ambient.colour).multiply(new THREE.Color(frame.tint));
        this.ambient.intensity = outdoor.ambient.intensity;
        this.key.color.set(outdoor.key.colour).multiply(new THREE.Color(frame.tint));
        this.key.intensity = outdoor.key.intensity * (1 - Math.max(0, Math.min(1, frame.nightStrength)));
        this.tint.set(frame.tint);
        this.room.setLightTint(frame.tint);
        this.room.setDuskMix(frame.duskMix);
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

    /** The floor or wall cell under a client point on the canvas at `rect` — the first raycaster (`Home3dPicker`). */
    pick(rect: Home3dViewRect, clientX: number, clientY: number): Cell | null {
        if (this.disposed) return null;
        return this.picker.pick(this.camera, this.layout, rect, clientX, clientY);
    }

    /** The standing piece under a client point, at its anchor cell; else `pick`'s cell, with no piece. */
    pickPiece(rect: Home3dViewRect, clientX: number, clientY: number): Home3dPick | null {
        if (this.disposed) return null;
        return this.picker.pickPiece(this.camera, this.layout, rect, clientX, clientY, this.room.standingPieces());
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
        if (this.disposed || width <= 0 || height <= 0) return;
        const devicePixelRatio = Number.isFinite(dpr) ? Math.max(1, dpr) : 1;
        this.cssHeight = Math.max(1, height / devicePixelRatio);
        this.lastSize = [width, height, devicePixelRatio];
        const maxRatio = this.quality === 'light' ? HOME_3D.light.maxDevicePixelRatio : HOME_3D.maxDevicePixelRatio;
        this.renderer.setPixelRatio(Math.min(maxRatio, devicePixelRatio));
        this.renderer.setSize(Math.max(1, width / devicePixelRatio), Math.max(1, height / devicePixelRatio), false);
        this.camera.aspect = width / Math.max(1, height);
        this.project(width, height);
        this.renderer.getDrawingBufferSize(this.viewport);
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
        if (this.lastSize) this.project(this.lastSize[0], this.lastSize[1]);
    }

    /** Light: one pixel per CSS pixel and no contact shadows. The room itself is the same. */
    setQuality(quality: Home3dQuality): void {
        if (this.disposed || quality === this.quality) return;
        this.quality = quality;
        this.room.setShadowsVisible(quality === 'full' || HOME_3D.light.showShadows);
        if (this.lastSize) this.resize(...this.lastSize);
    }

    get currentQuality(): Home3dQuality {
        return this.quality;
    }

    setReducedMotion(on: boolean): void {
        this.reducedMotion = on;
    }

    frameCount(): number {
        return this.frames;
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
    bench(ms: number): Promise<Home3dBench | null> {
        if (this.disposed) return Promise.resolve(null);
        const from = performance.now();
        return new Promise(resolve => {
            const sample = { frames: 0, resolve };
            const timer = setTimeout(() => {
                this.benches.delete(timer);
                const wallMs = performance.now() - from;
                const buffer = this.renderer.getDrawingBufferSize(new THREE.Vector2());
                resolve({
                    frames: sample.frames,
                    fps: wallMs > 0 ? Math.round((sample.frames * 10_000) / wallMs) / 10 : 0,
                    bufferPx: { width: buffer.x, height: buffer.y },
                    drawCalls: this.renderer.info.render.calls,
                });
            }, Math.max(0, ms));
            this.benches.set(timer, sample);
        });
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        for (const [timer, sample] of this.benches) {
            clearTimeout(timer);
            sample.resolve(null);
        }
        this.benches.clear();
        this.canvas.removeEventListener('webglcontextlost', this.contextLost);
        this.actors.dispose();
        this.cursor.dispose();
        this.room.dispose();
        this.sprites.dispose();
        this.textures.dispose();
        this.renderer.dispose();
        this.renderer.renderLists.dispose();
        this.renderer.forceContextLoss();
        this.scene.clear();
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
        const room = new Home3dRoom(shell, home3dPieces(layout), art, { load: next => this.loadArt(next) });
        this.scene.add(room.group);
        return room;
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
        this.scene.add(cursor.group);
        return cursor;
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
        billboard.update(clock, {
            camera: this.camera,
            viewportPx: this.viewport,
            tint: this.tint,
            worldPerTexel: HOME_3D.worldPerTexel,
        });
    };

    /**
     * One animation frame. The next one is asked for only after this one
     * drew, and a throw is handed to `onFrameError` rather than escaping:
     * an uncaught throw here used to end the loop in silence, with Phaser
     * still headless and hidden behind a frozen room.
     */
    private readonly frame = (nowMs: number): void => {
        if (this.disposed) return;
        this.raf = 0;
        try {
            this.draw(nowMs);
        } catch (error) {
            this.options.onFrameError(error);
            return;
        }
        if (!this.disposed) this.raf = requestAnimationFrame(this.frame);
    };

    private draw(nowMs: number): void {
        const frameMs = Math.max(0, nowMs - this.lastMs);
        const dt = Math.min(0.1, frameMs / 1000);
        this.lastMs = nowMs;
        for (const sample of this.benches.values()) sample.frames += 1;
        // The room frame, once: the camera follows its walker, the view
        // places its prompt from it, and its actors are drawn from it.
        const roomFrame = this.options.frame?.() ?? null;
        const pose = this.options.camera.step(dt, roomFrame);
        this.pivot.x = this.options.camera.targetX?.() ?? this.room.shell.centre.x;
        placeOrbitCamera(this.camera, this.pivot, pose);
        this.light(nowMs);
        // The authored house's flicker cell; reduced motion holds its first phase.
        this.room.stepHouse(nowMs, this.reducedMotion);
        // Cards face the view plane, at the camera's yaw (doc 56 §4).
        this.room.faceView(pose.az);
        // One CSS px at the cursor's distance, so its lines keep their width at any zoom.
        const distance = this.camera.position.distanceTo(this.cursorAt);
        const worldPerPx = (2 * distance * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)) / this.cssHeight;
        this.cursor.frame(worldPerPx, pose.az);
        this.seeThrough();
        this.options.framed?.(roomFrame);
        this.actors.sync(home3dActors(this.layout, roomFrame), this.mountActor, nowMs);
        // Reduced motion holds every actor on its first frame.
        this.actorClock = this.reducedMotion ? 0 : nowMs;
        this.actors.each(this.drawActor);
        this.renderer.render(this.scene, this.camera);
        this.frames += 1;
    }

    private readonly contextLost = (event: Event): void => {
        event.preventDefault();
        this.options.onContextLost();
    };
}

/** One actor's slot: the latest frame of it, its billboard once loaded, and the sync that last saw it. */
interface ActorEntry<A extends Home3dActor> {
    actor: A;
    billboard?: PmdBillboard;
    seen: number;
}

/**
 * Async loads belong to an id's current entry; departed actors can never
 * reappear. A billboard is handed to `attach` once, when its load lands (the
 * scene adds its mesh then, not every frame); `dispose` takes it out again.
 * A failed load drops its entry, so a later sync asks again — after
 * `retryMs`, so a sheet that cannot load is not fetched every frame.
 * `A` is the actor a view keys on: the room's, or the camp's, which adds
 * the height of the ground under its feet.
 */
export class Home3dActorBillboards<A extends Home3dActor = Home3dActor> {
    private readonly entries = new Map<string, ActorEntry<A>>();
    /** When each failed id may be asked for again (`sync`'s clock). */
    private readonly retryAt = new Map<string, number>();
    private generation = 0;
    private disposed = false;

    constructor(
        private readonly attach: (billboard: PmdBillboard) => void = () => undefined,
        private readonly retryMs: number = HOME_3D.actorRetryMs,
    ) {}

    sync(actors: readonly A[], load: (actor: A) => Promise<PmdBillboard>, nowMs = 0): void {
        if (this.disposed) return;
        const generation = ++this.generation;
        for (const actor of actors) {
            const previous = this.entries.get(actor.id);
            if (previous && previous.actor.species === actor.species &&
                previous.actor.variant.shiny === actor.variant.shiny &&
                previous.actor.variant.mega === actor.variant.mega &&
                previous.actor.variant.variantId === actor.variant.variantId) {
                previous.actor = actor;
                previous.seen = generation;
                continue;
            }
            if (!previous && nowMs < (this.retryAt.get(actor.id) ?? -Infinity)) continue;
            previous?.billboard?.dispose();
            this.retryAt.delete(actor.id);
            const entry: ActorEntry<A> = { actor, seen: generation };
            this.entries.set(actor.id, entry);
            void load(actor).then(billboard => {
                if (this.disposed || this.entries.get(actor.id) !== entry) {
                    billboard.dispose();
                    return;
                }
                entry.billboard = billboard;
                this.attach(billboard);
            }).catch(() => {
                // A missing sheet leaves this actor absent, as in the 2D
                // room, until a later sync asks for it again.
                if (this.disposed || this.entries.get(actor.id) !== entry) return;
                this.entries.delete(actor.id);
                this.retryAt.set(actor.id, nowMs + this.retryMs);
            });
        }
        for (const [id, entry] of this.entries) {
            if (entry.seen === generation) continue;
            entry.billboard?.dispose();
            this.entries.delete(id);
        }
    }

    ids(): string[] { return [...this.entries.keys()]; }

    billboards(): { id: string; actor: A; billboard: PmdBillboard }[] {
        return [...this.entries].flatMap(([id, entry]) => entry.billboard ? [{ id, actor: entry.actor, billboard: entry.billboard }] : []);
    }

    /** Every loaded actor, without building a list: the draw loop's walk. */
    each(visit: (actor: A, billboard: PmdBillboard) => void): void {
        for (const entry of this.entries.values()) if (entry.billboard) visit(entry.actor, entry.billboard);
    }

    dispose(): void {
        this.disposed = true;
        for (const entry of this.entries.values()) entry.billboard?.dispose();
        this.entries.clear();
        this.retryAt.clear();
    }
}
