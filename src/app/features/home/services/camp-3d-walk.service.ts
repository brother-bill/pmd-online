import { DestroyRef, Injectable, InjectionToken, computed, effect, inject, signal, untracked } from '@angular/core';

import { CAMP_3D_TERRAINS, isCamp3dTerrain } from '../../../shared/config/camp-3d-pilot.config';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import type { Cell, PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { onPhaserSimulated } from '../../../shared/lib/rendering/phaser-park';
import { FullViewHost } from '../../../core/services/full-view/full-view-host';
import { CampRendererPreferenceService } from './camp-renderer-preference.service';
import { VIEW_3D_DEADLINE_TIMER, VIEW_3D_MOUNT_DEADLINE_MS, View3dMountDeadline, type View3dFailure } from './view-3d-fallback';
import { HOME_3D_DEVICE } from './home-3d-capability';
import { Home3dOverlayService } from './home-3d-overlay.service';
import type { Home3dYardHouse } from './home-3d-overlay.service';
import { HomeEditorStore } from './home-editor.store';
import type {
    WalkChatLine,
    WalkDigFrame,
    WalkEffectFrame,
    WalkEmoteFrame,
    WalkKeyedActorFrame,
    WalkLeaderFrame,
    WalkPickupFrame,
    WalkPromptFrame,
    WalkShadeFrame,
    WalkStageActorFrame,
} from './walk-frame';

/** A point in plot-world px: the camp painting's own pixels. */
export interface PlotPoint {
    readonly x: number;
    readonly y: number;
}

/**
 * A way off the camp (owner playtest 2026-11-13), in plot-world px: the
 * trigger the 2D walker leaves by, the road patch leading into it and the
 * way it points — the plot's `ExitSign`s (`district-exit-signs.ts`), so the
 * 3D view draws exactly what the 2D map draws and fires on.
 */
export interface PlotExitFact {
    readonly dir: 'left' | 'right' | 'up' | 'down';
    readonly trigger: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
    readonly path: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

/**
 * A friend-plot slot's sign on the camp (doc 22 §6.4; doc 76 P4): where
 * the 2D road stands it, in plot-world px (`friendPlotSigns`), and the
 * words painted over it (`PlotScene.plotSignLabel`: "For sale", or the
 * holder's team). `label` is null while the 2D sign is not standing: the
 * road not read yet, or a camp that shows no slots.
 */
export interface PlotLotSignFact extends PlotPoint {
    readonly slot: number;
    readonly label: string | null;
}

/** A slot sign standing on the 2D camp this frame, with the words it reads now (`PlotFrame.lotSigns`). */
export interface PlotLotSignFrame {
    readonly slot: number;
    readonly label: string;
}

/**
 * What only the outdoor plot SCENE knows about the camp on screen, read once
 * when the 3D view opens (ticket #3303, step 2). Every position is
 * plot-world px — the painting's pixels, never cell space — and height is
 * the renderer's to apply (B3D-3/9), never written here.
 *
 *  - `painting`: the camp's below-player art — its texture key in the game,
 *    its CDN-relative path (null for a camp with no painting), and the
 *    map's size in px.
 *  - `yardOrigin`: top-left of the yard grid (`base-ground.ts`); `yard` is
 *    the yard room with its placed pieces, or null without one.
 *  - `house`: the structure standing on its door (`home3dYardHouse`), its
 *    door in plot-world px. Null when its sheet has not landed.
 *  - `sign`: the road sign's point, or null on a map that authors none.
 *  - `dressing`: the camp's own pieces that stand (`camp-dressing.config.ts`,
 *    the Forest's campfire), on the yard's grid like `yard.placed`; the
 *    view draws them with the yard's builders. Absent or empty: none.
 *  - `exits`: the ways off the camp (`PlotExitFact`): a dirt trail down
 *    each road patch and a marker on each trigger. Absent or empty: none
 *    (a friend plot's lot view has no road of its own).
 *  - `lotSigns`: every friend-plot slot the camp's map carries a point for
 *    (`PlotLotSignFact`), with its words as the facts were read. Which of
 *    them stand, and what they say, follows the frame (`PlotFrame.lotSigns`).
 *    Absent or empty: none (a friend plot's lot view).
 *
 * A LOCAL rendering contract: none of this is saved or sent, and it is
 * static for a staging — nothing in it ticks.
 */
export interface PlotFacts {
    readonly terrainId: TerrainId;
    readonly painting: {
        readonly key: string;
        readonly image: string | null;
        readonly w: number;
        readonly h: number;
    };
    readonly yardOrigin: PlotPoint;
    readonly yard: RoomLayout | null;
    readonly house: Home3dYardHouse | null;
    readonly sign: PlotPoint | null;
    readonly dressing?: readonly PlacedItem[];
    readonly exits?: readonly PlotExitFact[];
    readonly lotSigns?: readonly PlotLotSignFact[];
}

/**
 * The yard's garden as the 2D camp has it this frame (F3 Garden panel,
 * owner request 2026-11-04). `PlotFacts.yard` is read once per staging, so
 * a bed planted, watered or grown under an open 3D view needs this to show:
 *
 *  - `yard`: the yard room as the scene holds it. Compared by IDENTITY — the
 *    editor store replaces the room object on every write and keeps it
 *    otherwise — so a new object is a changed yard, and nothing is copied.
 *  - `day`: the garden's day (a flower watered on it wears the damp look).
 */
export interface PlotGardenFrame {
    readonly yard: RoomLayout | null;
    readonly day: string | null;
}

/**
 * What the outdoor plot is showing RIGHT NOW (ticket #3303, step 2), read by
 * the camp's 3D view once per animation frame — `Home3dRoomFrame`'s twin
 * for the camp. Plot-world px throughout, the painting's own pixels.
 *
 *  - `leader`: our walker; `sitting` the yard's seat verb, `running` the
 *    sprint while moving.
 *  - `ghosts`: the party-mates on THIS plot, filtered exactly as the plot's
 *    own ghosts are (`roomPeers`), each in its town coat.
 *  - `residents`: any residents the plot draws (none today; the room's).
 *  - `prompt`: the walk-up prompt, or null whenever the 2D prompt is hidden.
 *  - `chat`: the lines floating over the walker and the ghosts.
 *  - `pickups`: the ground pickups the 2D camp has drawn (step 6), each
 *    with its material, gone the frame after it is taken.
 *  - `stageActors`: a story's cast on the plot's `CutsceneStage`, empty
 *    with no story playing (B3D-12).
 *  - `camera`: Phaser's main camera — its centre, and whether it follows
 *    the walker or a cutscene has panned it away (B3D-12).
 *  - `garden`: the yard room and the garden's day, so the view can restage
 *    the yard when either changes (`PlotGardenFrame`).
 *  - `effects`: the one-shot effects playing (a bell's ring, a watering),
 *    each listed for its lifetime under a rising id (`WalkEffectFrame`);
 *    absent while none plays.
 *  - `dig`: the dig-up carry's target outline while 2D shows it, else absent.
 *  - `lotSigns`: the friend-plot slot signs standing on the 2D camp, each
 *    with the words it reads now (a slot sold, its holder renamed); absent
 *    from a source that has none, where the facts' words stand.
 *  - `emotes`: a story's emotion glyphs up over a body (`WalkEmoteFrame`),
 *    absent while none shows.
 *  - `shade`: the main camera's fade or flash (`WalkShadeFrame`): sleep's
 *    fade to black, a story's fade to white. Absent while it covers nothing.
 *
 * A body's `anim` (`WalkActorFrame`) is what its 2D sprite plays beyond its
 * walk and rest: an emote's Dance on the walker or a ghost.
 */
export interface PlotFrame {
    readonly terrainId: TerrainId;
    readonly leader: WalkLeaderFrame;
    readonly ghosts: readonly WalkKeyedActorFrame[];
    readonly residents: readonly WalkKeyedActorFrame[];
    readonly prompt: WalkPromptFrame | null;
    readonly chat: readonly WalkChatLine[];
    readonly pickups: readonly WalkPickupFrame[];
    readonly stageActors: readonly WalkStageActorFrame[];
    readonly camera: PlotPoint & { readonly following: boolean };
    /** The yard's garden this frame (`PlotGardenFrame`); absent from a source that has none. */
    readonly garden?: PlotGardenFrame;
    /** The one-shot effects playing this frame; absent while none plays. */
    readonly effects?: readonly WalkEffectFrame[];
    /** The dig-up carry's target outline; absent while 2D shows none. */
    readonly dig?: WalkDigFrame;
    /** The slot signs standing this frame and their words; absent from a source that has none. */
    readonly lotSigns?: readonly PlotLotSignFrame[];
    /** A story's emotion glyphs up this frame; absent while none shows. */
    readonly emotes?: readonly WalkEmoteFrame[];
    /** The main camera's fade or flash; absent while it covers nothing. */
    readonly shade?: WalkShadeFrame;
}

/**
 * What the outdoor plot registers (`attachSource`): the facts read once
 * when the view opens, and the frame read every animation frame. `frame()`
 * is null while the scene has no walker to report.
 */
export interface PlotSceneSource {
    facts(): PlotFacts;
    frame(): PlotFrame | null;
    /**
     * A one-finger tap or a click on the 3D canvas (doc 77 §6, W2), which
     * hides the Phaser canvas and so its pointer: the scene's own
     * pointerdown, run for it. The camp has no cell to pass, so null; the
     * room's view passes the cell under the tap (`Home3dSceneSource.tap`).
     */
    tap?(cell: Cell | null): void;
}

/**
 * The camps in the pilot, as the service and the scene read them. A token
 * over `CAMP_3D_TERRAINS` (Forest), so a spec can put a camp in or out of
 * the pilot without mocking the config module.
 */
export const CAMP_3D_PILOT_TERRAINS = new InjectionToken<readonly TerrainId[]>('CAMP_3D_PILOT_TERRAINS', {
    providedIn: 'root',
    factory: () => CAMP_3D_TERRAINS,
});

/**
 * Non-modal camp renderer (ticket #3303): `Home3dWalkService`'s shape for
 * the outdoor plot. The scene still owns every movement and verb; this
 * decides only whether the 3D view is up.
 *
 * It shows when ALL of these hold: a source is attached (the plot is
 * standing on a camp), the camp is in the pilot, the device can draw it
 * (`HOME_3D_DEVICE`), the 3D switch is on (`Home3dOverlayService.enabled`),
 * the camp preference is 3D, the editor is closed, and the camp's 3D has not
 * failed this session (`held`).
 *
 * **The last resort** (owner 2026-11-19), as for the room
 * (`Home3dWalkService`): any failure — the chunk, the renderer, the context,
 * the heightmap, the build, a frame, a mount past
 * `HOME_3D_WALK.mountDeadlineMs` — is `fail()`: the 2D camp, one notice, and
 * no 3D again this session until the player's own toggle or a reload.
 * Nothing is stored.
 */
@Injectable({ providedIn: 'root' })
export class Camp3dWalkService extends FullViewHost {
    private readonly editor = inject(HomeEditorStore);
    private readonly overlay = inject(Home3dOverlayService);
    private readonly preference = inject(CampRendererPreferenceService);
    private readonly device = inject(HOME_3D_DEVICE);
    private readonly pilot = inject(CAMP_3D_PILOT_TERRAINS);
    private readonly source = signal<PlotSceneSource | null>(null);
    /** The device's answer, asked once per attach (the check makes a trial WebGL context). */
    private readonly capable = signal(false);
    private readonly _held = signal(false);
    /** The camp's 3D failed this session: it stays 2D until the player toggles or the page reloads. */
    readonly held = this._held.asReadonly();
    /** The one fallback notice is up (`fail`), until dismissed or the plot is left. */
    readonly interrupted = signal(false);
    /** A view that never reports itself ready in time is a failure too. */
    private readonly deadline = new View3dMountDeadline(
        inject(VIEW_3D_MOUNT_DEADLINE_MS), () => this.fail('timeout'), inject(VIEW_3D_DEADLINE_TIMER));
    /** The open view's camera azimuth, radians, as it last drew (`reportCameraYaw`). */
    private cameraYaw = 0;
    /** What the mounted view's first frame waits for before it counts as drawn (`holdFirstFrame`). */
    private firstFrameHold: Promise<void> | null = null;

    /**
     * Could the camp be shown in 3D right now — a pilot camp attached, a
     * device that can draw it, the switch on and the editor closed? What
     * the toggle checks, and while the 2D camp is up, what puts the dock's
     * "3D view (preview)" button on screen (`Camp3dWalkOfferComponent`).
     */
    readonly offered = computed(() => {
        const source = this.source();
        return !!source && this.pilots(source.facts().terrainId) && this.capable()
            && this.overlay.enabled() && !this.editor.open();
    });

    constructor() {
        super();
        // The camp view hands Phaser's drawing over (`PhaserLoopPark.simulate`)
        // the moment before its loop starts: two animation frames later its
        // first frame is on the canvas, and a door's curtain may lift
        // (`whenDrawn`). The listener set is module state, so it goes with
        // this service's injector: in the app that is never, but a destroyed
        // TestBed's service left open used to answer every later spec's
        // `simulate` with stray animation frames (reset-game.spec, 2026-11-07).
        const stopListening = onPhaserSimulated(() => {
            if (!this.isOpen()) return;
            const hold = this.firstFrameHold ?? Promise.resolve();
            this.firstFrameHold = null;
            void hold.then(() => afterFrames(2, () => this.reportDrawn()));
        });
        inject(DestroyRef).onDestroy(() => {
            stopListening();
            this.deadline.disarm();
        });
        effect(() => {
            const show = this.shows();
            untracked(() => {
                if (show && !this.isOpen()) {
                    void this.open();
                    this.deadline.arm();
                } else if (!show && this.isOpen()) void this.close();
            });
        });
    }

    override close(): Promise<void> {
        this.deadline.disarm();
        return super.close();
    }

    /** The mounted view built the camp and took its input (`Camp3dViewComponent.ready`): the mount deadline is met. */
    viewReady(): void {
        this.deadline.disarm();
    }

    /**
     * The view about to start its loop: its first frame is not "drawn" (the
     * door's curtain stays down, `whenDrawn`) until `until` settles, or
     * `maxMs` has passed. The camp holds it on its house's and yard's models
     * (owner 2026-11-05: no 2D house before the 3D one), so the curtain lifts
     * onto the camp with its house standing.
     */
    holdFirstFrame(until: Promise<unknown>, maxMs: number): void {
        this.firstFrameHold = new Promise<void>(resolve => {
            const timer = setTimeout(resolve, Math.max(0, maxMs));
            void until.then(() => undefined, () => undefined).then(() => {
                clearTimeout(timer);
                resolve();
            });
        });
    }

    /**
     * Would the camp be up in 3D as it stands — the effect's rule, read now.
     * The plot asks it straight after attaching, before the effect has run,
     * to know whether the door's curtain should wait for a first 3D frame.
     */
    willShow(): boolean {
        return untracked(() => this.shows());
    }

    private shows(): boolean {
        return this.offered() && this.preference.renderer() === '3d' && !this._held();
    }

    /** Is this camp in the pilot? The scene asks before attaching, so the two agree. */
    pilots(terrain: TerrainId): boolean {
        return isCamp3dTerrain(terrain, this.pilot);
    }

    /**
     * The outdoor plot reports what it is drawing once it stands on a pilot
     * camp; the returned function reports it gone. A new attach replaces the
     * old source and asks the device again; an old source detaching after
     * its replacement detaches nothing. A failure's hold (`held`) stays.
     */
    attachSource(source: PlotSceneSource): () => void {
        this.capable.set(this.device() === null);
        this.source.set(source);
        return () => {
            if (this.source() === source) this.source.set(null);
        };
    }

    /**
     * Before any scene transition off the plot: the source goes, and this
     * resolves once the mounted view has disposed and Phaser is awake —
     * awaited as `Home3dWalkService.leaveRoom` is.
     */
    leavePlot(): Promise<void> {
        this.source.set(null);
        this.interrupted.set(false);
        return this.close();
    }

    /**
     * Is a source other than `mine` attached now? A plot scene shutting down
     * after the next scene (a room, a slot's view, the camp again) already
     * attached its own must leave that one standing, not `leavePlot` it.
     */
    holdsOther(mine: PlotSceneSource | undefined): boolean {
        const now = untracked(this.source);
        return !!now && now !== mine;
    }

    /** J / L3 outdoors: to the OTHER view than the one on screen, stored. After a failure that is 3D, tried again. */
    toggle(): void {
        if (!untracked(this.offered)) return;
        const showing3d = this.preference.renderer() === '3d' && !untracked(this._held);
        this.recover();
        this.preference.setRenderer(showing3d ? '2d' : '3d');
    }

    /** The dock's "3D view (preview)": an explicit choice, so it is stored, and it lifts a failure's hold. */
    to3d(): void {
        if (!untracked(this.offered)) return;
        this.recover();
        this.preference.setRenderer('3d');
    }

    /** The walk chip's "2D view": an explicit choice, so it is stored. */
    to2d(): void {
        this.preference.setRenderer('2d');
        this.recover();
        void this.close();
    }

    /**
     * The camp's 3D failed (`View3dFailure`): the view closes and Phaser
     * draws the 2D camp, one notice says so, and the camp stays 2D for the
     * session until the player toggles (`held`). Nothing is stored (doc 56
     * §4): a backgrounded phone tab is not a choice. A second report of the
     * same failure changes nothing.
     */
    fail(reason: View3dFailure): void {
        if (!untracked(this._held)) {
            console.warn(`[Camp3D] 3D view failed (${reason}); the camp stays 2D this session`);
            this._held.set(true);
            this.interrupted.set(true);
        }
        void this.close();
    }

    /** The view's `lostContext`: a lost context, a failed mount, a throwing build or frame. */
    contextLost(): void {
        this.fail('context-lost');
    }

    /** The notice's button: the notice goes, the camp stays 2D, nothing is stored. */
    dismissInterruption(): void {
        this.interrupted.set(false);
    }

    /**
     * The mounted view, after each drawn frame: its camera's azimuth
     * (`StageSetCamera.azimuth`, radians). It reports 0 on its way out.
     */
    reportCameraYaw(az: number): void {
        this.cameraYaw = Number.isFinite(az) ? az : 0;
    }

    /**
     * What the plot turns its walker's keys and stick by
     * (`HubWorldPlayer.inputYaw`, doc 77 §6, W1): the camera's azimuth while
     * the camp's 3D view is open, and 0 whenever it is down, so 2D walks
     * grid-aligned.
     */
    inputYaw(): number {
        return untracked(this.isOpen) ? this.cameraYaw : 0;
    }

    /**
     * A tap or a click on the open view's canvas: the attached plot's
     * pointerdown (`PlotSceneSource.tap`), with no cell. Nothing without a
     * source.
     */
    tap(): void {
        untracked(this.source)?.tap?.(null);
    }

    /** The camp's facts, or null with no outdoor plot attached. */
    plotFacts(): PlotFacts | null {
        return this.source()?.facts() ?? null;
    }

    /** The camp as it stands this frame, or null with no plot (or no walker) up. */
    plotFrame(): PlotFrame | null {
        return this.source()?.frame() ?? null;
    }

    private recover(): void {
        this._held.set(false);
        this.interrupted.set(false);
    }
}

/** Run `then` after `count` animation frames (at once where there is no `requestAnimationFrame`). */
function afterFrames(count: number, then: () => void): void {
    if (typeof requestAnimationFrame !== 'function' || count <= 0) {
        then();
        return;
    }
    requestAnimationFrame(() => afterFrames(count - 1, then));
}
