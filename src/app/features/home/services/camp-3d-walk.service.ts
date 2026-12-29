import { DestroyRef, Injectable, InjectionToken, computed, effect, inject, signal, untracked } from '@angular/core';

import { CAMP_3D_TERRAINS, isCamp3dTerrain } from '../../../shared/config/camp-3d-pilot.config';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import { onPhaserSimulated } from '../../../shared/lib/rendering/phaser-park';
import { FullViewHost } from '../../../core/services/full-view/full-view-host';
import { CampRendererPreferenceService } from './camp-renderer-preference.service';
import { VIEW_3D_DEADLINE_TIMER, VIEW_3D_MOUNT_DEADLINE_MS, View3dMountDeadline, type View3dFailure } from './view-3d-fallback';
import { HOME_3D_DEVICE } from './home-3d-capability';
import { Home3dOverlayService } from './home-3d-overlay.service';
import { HomeEditorStore } from './home-editor.store';
import { View3dHandoverService } from './view-3d-handover.service';
import { View2dOnlyService } from './view-2d-only.service';
import type { PlotFacts, PlotFrame, PlotPoint, PlotSceneSource, PlotTap } from './plot-scene-source';
import type { WalkShadeFrame } from './walk-frame';
import type { CampCameraFraming } from '../lib/decorate-return';
import type { CampStage } from '../view-3d/rooms/yard-camp-stage';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';

/**
 * The camp's frame vocabulary lives in `plot-scene-source.ts`, a types-only
 * file the overlay can import too (its `attachYardCamp`) without joining
 * this service's import cycle; these names stay so no importer changes.
 */
export type {
    PlotPoint,
    PlotTap,
    PlotExitFact,
    PlotFacts,
    PlotGardenFrame,
    PlotFrame,
    PlotSceneSource,
} from './plot-scene-source';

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
 * no 3D again this session until the player tries again (`to3d`) or a reload.
 *
 * **2D-only** (owner 2026-12-21, `View2dOnlyService.camp`): while the
 * device cannot draw 3D or the camp's 3D failed, the 2D camp is the one
 * default camp, nothing on it is customizable, and each visit's attach puts
 * the notice up once (`interrupted`), with "Report a bug". The simple camp a
 * player chose (`View2dOnlyService.simple`) is the same camp with no notice.
 */
@Injectable({ providedIn: 'root' })
export class Camp3dWalkService extends FullViewHost {
    private readonly editor = inject(HomeEditorStore);
    private readonly overlay = inject(Home3dOverlayService);
    private readonly preference = inject(CampRendererPreferenceService);
    private readonly device = inject(HOME_3D_DEVICE);
    private readonly pilot = inject(CAMP_3D_PILOT_TERRAINS);
    private readonly ui = inject(UiSettingsService);
    private readonly handover = inject(View3dHandoverService);
    private readonly source = signal<PlotSceneSource | null>(null);
    /** The camera's cover as the plot was left (`leavePlot`), until the view is gone or a source attaches: see `partingFrame`. */
    private parting: { readonly shade: WalkShadeFrame } | null = null;
    /** The device's answer, asked once per attach (the check makes a trial WebGL context). */
    private readonly capable = signal(false);
    private readonly modes = inject(View2dOnlyService);
    /** Kept on `View2dOnlyService`, so the editor store reads 2D-only mode without importing this service. */
    private readonly _held = this.modes.campHeld;
    /** The camp's 3D failed this session: it stays 2D until the player tries it again (`to3d`) or the page reloads. */
    readonly held = this._held.asReadonly();
    /**
     * The 2D-only notice is up (`View2dOnlyNoticeComponent`): put up by a
     * failure (`fail`), or once per visit by an attach in 2D-only mode,
     * until dismissed or the plot is left.
     */
    readonly interrupted = signal(false);
    /** This visit's attach has had its chance to put the notice up; `leavePlot` clears it. */
    private noticed = false;
    private readonly _coming = signal(false);
    /**
     * The plot is on its way in and will be shown in 3D: the host fetches
     * the view's code beside the 2D camp's own files, not after them.
     */
    readonly coming = this._coming.asReadonly();
    private readonly _hudFocus = signal(false);
    /**
     * The 2D-only notice's buttons hold the keyboard and the pad
     * (`View3dFallbackNoticeComponent`, F6 / the right stick up): the walker stands
     * still and the town menu stays shut until focus goes back to the walk.
     * The plot scene reads it in `isUiCaptured` and `hubMenuAllowed`.
     */
    readonly hudFocus = this._hudFocus.asReadonly();
    /** The notice's half of `hudFocus`: on while its focus mode holds its buttons. */
    setHudFocus(held: boolean): void {
        this._hudFocus.set(held);
    }
    /** A view that never reports itself ready in time is a failure too. */
    private readonly deadline = new View3dMountDeadline(
        inject(VIEW_3D_MOUNT_DEADLINE_MS), () => this.fail('timeout'), inject(VIEW_3D_DEADLINE_TIMER));
    /** The mounted walk view's camera, as it last drew (`reportCamera`); null with none. */
    private camera: WalkCamera | null = null;
    private readonly _stage = signal<CampStage | null>(null);
    /** The mounted walk view's scene, for the yard of the packs' pieces (`YardPiecesService`); null with none. */
    readonly stage = this._stage.asReadonly();
    private readonly _resting = signal(false);
    /** The player is indoors: the mounted view draws nothing, and gives up what it can have again at once (`Camp3dScene.rest`). */
    readonly resting = this._resting.asReadonly();
    /** The framing the next walk view mounts on (`resumeFraming`), once. */
    private resumeAt: CampCameraFraming | null = null;
    /** What the mounted view's first frame waits for before it counts as drawn (`holdFirstFrame`). */
    private firstFrameHold: Promise<void> | null = null;

    /**
     * Could the camp be shown in 3D right now — a pilot camp attached, a
     * device that can draw it, the switch on and the editor closed? While
     * the 2D camp is up, what puts the dock's "3D view" button on screen
     * (`Camp3dWalkHostComponent`).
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
        // The camp's walk mode is a surface a Decorate swap hands over to (`View3dHandoverService`).
        this.handover.addHost(this);
        effect(() => {
            const show = this.shows();
            untracked(() => {
                if (show && !this.isOpen()) {
                    void this.open();
                    this._coming.set(false);
                    this.deadline.arm();
                } else if (!show && this.isOpen()) {
                    // Decorate on a lot walked in the camp's view: the docked
                    // editor's camp comes up in its place, behind a held
                    // picture rather than the 2D lot (owner playtest 2026-11-29).
                    if (this.editor.open()) this.handover.begin();
                    void this.close();
                }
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
     * door's curtain stays down, `whenDrawn`) until `required` has settled
     * and `until` has too, or `maxMs` has passed, whichever is first. The
     * camp holds it on its yard's models within the limit (owner 2026-11-05:
     * no 2D house before the 3D one) and on its house's model with no limit
     * of its own (`Camp3dProps.houseSettled`: the model library bounds the
     * ask, and the curtain's own time limit lifts it at the latest). Past the
     * limit with the house still held the curtain lifted onto a camp with
     * no house in it, and the house popped in after (Build Site Images run
     * 45897801567, under load).
     */
    holdFirstFrame(until: Promise<unknown>, maxMs: number, required: Promise<unknown> = Promise.resolve()): void {
        const limited = new Promise<void>(resolve => {
            const timer = setTimeout(resolve, Math.max(0, maxMs));
            void until.then(() => undefined, () => undefined).then(() => {
                clearTimeout(timer);
                resolve();
            });
        });
        this.firstFrameHold = Promise.all([limited, required.then(() => undefined, () => undefined)]).then(() => undefined);
    }

    /**
     * Would the camp be up in 3D as it stands — the effect's rule, read now.
     * The plot asks it straight after attaching, before the effect has run,
     * to know whether the door's curtain should wait for a first 3D frame.
     */
    willShow(): boolean {
        return untracked(() => this.shows());
    }

    /**
     * The player went in at a door, under a curtain. The returned function
     * brings the camp back: it answers once the camp is drawn again, at once
     * where no 3D view is up, and after `maxMs` at the latest.
     */
    rest(): (maxMs: number) => Promise<void> {
        this._resting.set(true);
        return async maxMs => {
            if (!untracked(this._resting)) return;
            this._resting.set(false);
            if (!untracked(this.isOpen)) return;
            // The view takes it up at the first of these frames, and has drawn by the last.
            const drawn = (async () => { for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame); })();
            await Promise.race([drawn, new Promise(done => setTimeout(done, maxMs))]);
        };
    }

    private shows(): boolean {
        return this.offered() && this.preference.renderer() === '3d' && !this._held() && !this.modes.simple();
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
        this.parting = null;
        this.source.set(source);
        // 2D-only mode says so once a visit: a restage onto the default camp
        // after a failure (`leavePlot`, then this) says it again.
        // The effect opens the view, or it does not come after all.
        if (!untracked(() => this.shows())) this._coming.set(false);
        if (!this.noticed && untracked(this.modes.campForced)) this.interrupted.set(true);
        this.noticed = true;
        return () => {
            if (this.source() === source) this.source.set(null);
        };
    }

    /** The outdoor plot starts to load: `coming`, where the camp opens in 3D here. */
    announce(): void {
        this._coming.set(untracked(() => this.overlay.enabled() && this.preference.renderer() === '3d' && !this.modes.camp()));
    }

    /**
     * Before any scene transition off the plot: the source goes, and this
     * resolves once the mounted view has disposed and Phaser is awake —
     * awaited as `Home3dWalkService.leaveRoom` is. The camera's cover at
     * that moment is kept for the view's last draws (`partingFrame`).
     */
    leavePlot(): Promise<void> {
        // A second leave with the source already gone (the shutdown after a
        // restart's own `leavePlot`) keeps the first one's cover.
        const source = untracked(this.source);
        if (source) {
            const shade = source.shade?.() ?? null;
            this.parting = shade ? { shade } : null;
        }
        this.source.set(null);
        this._coming.set(false);
        this.resumeAt = null;
        this._resting.set(false);
        this.interrupted.set(false);
        this.noticed = false;
        // Once the leaving view is gone nobody draws under that cover: the
        // next view (the docked editor's yard, whose source draws no frame)
        // must not mount under it.
        const left = this.parting;
        return this.close().then(() => {
            if (this.parting === left) this.parting = null;
        });
    }

    /**
     * Is a source other than `mine` attached now? A plot scene shutting down
     * after the next scene (a room, the camp again) already
     * attached its own must leave that one standing, not `leavePlot` it.
     */
    holdsOther(mine: PlotSceneSource | undefined): boolean {
        const now = untracked(this.source);
        return !!now && now !== mine;
    }

    /** J / L3 outdoors, the dock's "3D view" and the notice's button: 3D again, after it failed or from the simple camp the player chose. */
    to3d(): void {
        if (!untracked(this.offered) || untracked(this.isOpen)) return;
        this.recover();
        if (untracked(this.modes.simple)) this.modes.choose(false);
        this.preference.setRenderer('3d');
    }

    /**
     * The camp's 3D failed (`View3dFailure`): the view closes and Phaser
     * draws the 2D camp, which is 2D-only now (the default camp, nothing
     * customizable: `View2dOnlyService.camp`), one notice says so, and the camp stays 2D for the
     * session until the player tries again (`to3d`). A second report of the
     * same failure changes nothing.
     */
    fail(reason: View3dFailure): void {
        if (!untracked(this._held)) {
            console.warn(`[Camp3D] 3D view failed (${reason}); the camp stays 2D this session`);
            this._held.set(true);
            this.interrupted.set(true);
            this.noticed = true;
            // Nothing is customizable in 2D-only mode: an editor open over
            // the view that failed (the docked editor's) closes with it.
            if (untracked(this.editor.open)) this.editor.close();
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
     * The mounted walk view, after each drawn frame: its camera
     * (`StageSetCamera`), whose azimuth the walker's keys turn by
     * (`inputYaw`) and whose framing the yard's Decorate keeps (`framing`).
     * A view's first report is where a framing `resumeFraming` left takes
     * effect, once. Null on its way out.
     */
    reportCamera(camera: WalkCamera | null, stage: CampStage | null = null): void {
        this._stage.set(stage);
        if (camera && camera !== this.camera) {
            const resume = this.takeResumeFraming();
            if (resume) this.resumeOn(camera, resume);
        }
        this.camera = camera;
    }

    /**
     * Put `camera` on `framing` at once: its own turns and zoom, snapped as
     * reduced motion snaps them, then its motion setting back. Under the
     * arrival's curtain, so the first frame the player sees is already there.
     */
    private resumeOn(camera: WalkCamera, framing: CampCameraFraming): void {
        camera.setReducedMotion(true);
        camera.turnTo(framing.az);
        camera.zoomTo(framing.dist);
        camera.step(0, null);
        camera.setReducedMotion(this.ui.reduceMotion());
    }

    /** The open view's camera framing now (its goal's azimuth and distance), or null while the camp is not drawn in 3D. */
    framing(): CampCameraFraming | null {
        const camera = this.camera;
        if (!camera || !untracked(this.isOpen)) return null;
        const framing = { az: camera.goal.az, dist: camera.goal.dist };
        return Number.isFinite(framing.az) && Number.isFinite(framing.dist) ? framing : null;
    }

    /**
     * The next walk view mounts on this framing rather than the camera's
     * start (the camp the yard's Decorate left, `decorate-return.ts`).
     * Taken once by that view (`reportCamera`), and dropped with the
     * plot (`leavePlot`) if no view mounts before then.
     */
    resumeFraming(framing: CampCameraFraming | null): void {
        this.resumeAt = framing;
    }

    /** The framing a walk view mounting now takes up, once; null for the camera's start. */
    private takeResumeFraming(): CampCameraFraming | null {
        const framing = this.resumeAt;
        this.resumeAt = null;
        return framing;
    }

    /**
     * What the plot turns its walker's keys and stick by
     * (`HubWorldPlayer.inputYaw`, doc 77 §6, W1): the camera's azimuth while
     * the camp's 3D view is open, and 0 whenever it is down, so 2D walks
     * grid-aligned.
     */
    inputYaw(): number {
        const az = this.camera?.azimuth;
        return untracked(this.isOpen) && az !== undefined && Number.isFinite(az) ? az : 0;
    }

    /**
     * A tap or a click on the open view's canvas, at what it landed on (null:
     * nothing the walk can use): the attached plot stands a sitter up or
     * walks there (`PlotSceneSource.tap`). Nothing without a source.
     */
    tap(at: PlotTap | null = null): void {
        untracked(this.source)?.tap?.(at);
    }

    /**
     * Whether a click at what the pointer is over (`PlotTap`, null: off the
     * ground) would walk up to something and use it: the attached plot's
     * answer (`PlotSceneSource.pointsAt`), false without one. The view's
     * pointing hand.
     */
    pointsAt(at: PlotTap | null): boolean {
        return untracked(this.source)?.pointsAt?.(at) ?? false;
    }

    /** The right button held over the open view, at a ground point: the attached plot faces it (`PlotSceneSource.face`). */
    face(at: PlotPoint): void {
        untracked(this.source)?.face?.(at);
    }

    /** The camp's facts, or null with no outdoor plot attached. */
    plotFacts(): PlotFacts | null {
        return this.source()?.facts() ?? null;
    }

    /** The camp as it stands this frame, or null with no plot (or no walker) up. */
    /**
     * What the view lays over its canvas once `plotFrame()` is null: the
     * camera's fade or flash as the plot was left, or null when it covered
     * nothing then (the view then holds its last shade, `applyFrame`), and
     * null again once the view that was left has unmounted.
     *
     * The road home in 3D, frame by frame: the camp view mirrors the fade
     * up to 0.97; in the next Phaser step the fade reaches 1 and emits
     * FADE_OUT_COMPLETE, whose handler (`DistrictScene.depart` →
     * `PlotScene.departTo`) calls `leavePlot` before the view draws again.
     * Without this the view held 0.97 until it unmounted, a camp at 3%
     * where the 2D camera showed black (camp-3d-default.spec.ts, operator
     * run on main, 2026-11-22). With it, the view's next draw lays 1.
     */
    partingFrame(): { readonly shade: WalkShadeFrame } | null {
        return this.parting;
    }

    plotFrame(): PlotFrame | null {
        return this.source()?.frame() ?? null;
    }

    private recover(): void {
        this._held.set(false);
        this.interrupted.set(false);
    }
}

/**
 * What the walk service reads and resumes of a walk view's camera: the
 * `StageSetCamera` surface it uses, written out rather than imported, since
 * `shared/lib/three` is only ever reached from the lazy 3D chunks
 * (`lakeside-chunk.spec.ts`).
 */
export interface WalkCamera {
    readonly azimuth: number;
    readonly goal: { readonly az: number; readonly dist: number };
    turnTo(azimuth: number): void;
    zoomTo(dist: number): void;
    step(dtSec: number, follow: null): unknown;
    setReducedMotion(on: boolean): void;
}

/** Run `then` after `count` animation frames (at once where there is no `requestAnimationFrame`). */
function afterFrames(count: number, then: () => void): void {
    if (typeof requestAnimationFrame !== 'function' || count <= 0) {
        then();
        return;
    }
    requestAnimationFrame(() => afterFrames(count - 1, then));
}
