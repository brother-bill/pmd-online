import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';

import { isOutdoorRoom } from '../../../shared/lib/home-draw/yard-ground';
import { FullViewHost } from '../../../core/services/full-view/full-view-host';
import { VIEW_3D_DEADLINE_TIMER, VIEW_3D_MOUNT_DEADLINE_MS, View3dMountDeadline, type View3dFailure } from './view-3d-fallback';
import { HOME_3D_DEVICE } from './home-3d-capability';
import { Home3dOverlayService } from './home-3d-overlay.service';
import { HomeEditorStore } from './home-editor.store';
import { HomeRendererPreferenceService, type HomeRenderer } from './home-renderer-preference.service';
import { View3dHandoverService } from './view-3d-handover.service';
import { View2dOnlyService } from './view-2d-only.service';

/**
 * Non-modal room renderer. The scene still owns every movement and verb.
 *
 * **The last resort** (owner 2026-11-19: "if base building doesn't work, we
 * at least want the room to load for players to go to the hub"). Any way
 * the room's 3D can fail — its chunk, its renderer, its context, its build,
 * its frame loop, a mount that never finishes (`HOME_3D_WALK.mountDeadlineMs`),
 * in walk mode or in the docked editor — ends in `fail()`: the view closes,
 * Phaser draws the 2D room again, and one notice says so (`interrupted`).
 * The room's 3D then stays down for the rest of the SESSION (`held`): no
 * door, no editor, no new visit asks for it again, so a device that cannot
 * draw it is never sent round a loop of failing mounts. Only the player
 * (`to3d`, or the editor's "3D view") or a reload tries again.
 *
 * **2D-only** (owner 2026-12-21, `View2dOnlyService.room`): while the
 * device cannot draw 3D or the room's 3D failed, the 2D room is the default
 * room with nothing placed, nothing is customizable, and each visit to the
 * house puts the notice up once (`interrupted`), with "Report a bug".
 */
@Injectable({ providedIn: 'root' })
export class Home3dWalkService extends FullViewHost {
    private readonly editor = inject(HomeEditorStore);
    private readonly overlay = inject(Home3dOverlayService);
    private readonly preference = inject(HomeRendererPreferenceService);
    private readonly device = inject(HOME_3D_DEVICE);
    private readonly handover = inject(View3dHandoverService);
    private readonly inside = signal(false);
    /** The yard's Decorate walked in: walk mode stays down until the editor has had its turn (`holdForEditor`). */
    private readonly editorFirst = signal(false);
    private readonly capable = signal(false);
    private readonly modes = inject(View2dOnlyService);
    /** Kept on `View2dOnlyService`, so the editor store reads 2D-only mode without importing this service. */
    private readonly _held = this.modes.roomHeld;
    /**
     * The room's 3D failed this session: walk mode and the editor's 3D stay
     * down until the player tries again or the page reloads.
     */
    readonly held = this._held.asReadonly();
    /**
     * The 2D-only notice is up (`View2dOnlyNoticeComponent`): put up by a
     * failure (`fail`), or once per visit to the house by `enterRoom` in
     * 2D-only mode, until dismissed or the room is left.
     */
    readonly interrupted = signal(false);
    /** This visit to the house has had its chance to put the notice up; the way out (`leaveRoom(true)`) clears it. */
    private noticed = false;
    /** A view that never reports itself ready in time is a failure too. */
    private readonly deadline = new View3dMountDeadline(
        inject(VIEW_3D_MOUNT_DEADLINE_MS), () => this.fail('timeout'), inject(VIEW_3D_DEADLINE_TIMER));
    /** The renderer carried in through the door for this visit, or null to follow the preference. */
    private readonly visitRenderer = signal<HomeRenderer | null>(null);
    /** Carried by a door that has not reached `enterRoom` yet. */
    private pendingCarry: HomeRenderer | null = null;

    constructor() {
        super();
        inject(DestroyRef).onDestroy(() => this.deadline.disarm());
        // The two surfaces the room's 3D comes up in, for a Decorate swap's
        // hold (`View3dHandoverService`): walk mode, and the docked editor's
        // view, whose failure is the room's too (`Home3dOverlayComponent.failed`).
        this.handover.addHost(this);
        this.handover.addHost({
            isOpen: () => this.overlay.isOpen(),
            whenDrawn: () => this.overlay.whenDrawn(),
            fail: reason => {
                this.fail(reason);
                void this.overlay.close();
            },
        });
        effect(() => {
            const show = this.shows();
            untracked(() => {
                if (show && !this.isOpen()) {
                    void this.open();
                    this.deadline.arm();
                } else if (!show && this.isOpen()) {
                    // Decorate pressed in walk mode: the docked editor's view
                    // comes up in its place, so this picture is held until it
                    // has drawn, never the 2D room (owner playtest 2026-11-29).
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

    /** The mounted view drew and took its input (`Home3dViewComponent.ready`): the mount deadline is met. */
    viewReady(): void {
        this.deadline.disarm();
    }

    /**
     * The renderer this visit shows: a choice carried in through the door
     * (`carryThroughDoor`), else 3D.
     * The editor opens in this view too (`HomeEditorComponent`), so walk
     * mode and Decorate never disagree about which one the room is in.
     */
    readonly renderer = computed(() => this.visitRenderer() ?? this.preference.renderer());

    /**
     * Would walk mode be up for the room as it stands — the effect's rule,
     * read now. The room scene asks it straight after `enterRoom`, before
     * the effect has run, to know whether the door's curtain should wait
     * for a first 3D frame (`whenDrawn`).
     */
    willShow(): boolean {
        return untracked(() => this.shows());
    }

    /**
     * The door is about to hand the walker from a view drawn in `renderer`
     * to this room: carry it across. Applied at the next `enterRoom`, kept
     * for the visit (a door between rooms included), and dropped on the way
     * out (`leaveRoom(true)`) or by `to3d`. Nothing is stored.
     */
    carryThroughDoor(renderer: HomeRenderer): void {
        this.pendingCarry = renderer;
    }

    /** A walker stands in a room walk mode could draw, with nothing else up. */
    private standing(): boolean {
        // The room the scene is drawing, not the editor's: for a visitor
        // that is the host's room, never their own (doc 58 §1.6). The yard
        // stays 2D; a friend-plot slot's view is yard-shaped, and is the one
        // outdoor room walk mode draws (read-only, doc 22 §6.4). A tent is a
        // room (tier 0, `tentRoom()`): it walks in 3D like a cabin.
        const room = this.overlay.sceneRoom();
        const indoorsOrLot = !!room && (!isOutdoorRoom(room) || this.overlay.sceneLot() !== null);
        return indoorsOrLot && this.inside() && this.capable() && this.overlay.enabled()
            && !this.editor.open() && !this.overlay.isOpen() && !this.editorFirst();
    }

    private shows(): boolean {
        return this.standing() && this.renderer() === '3d' && !this._held();
    }

    /**
     * The yard's Decorate walked the player in to open the editor on the
     * Yard (`PlotScene.decorateIfWalkedIn`): the room's walk mode would only
     * be built behind the curtain to be taken down again as the editor
     * opens, and its close used to lift the curtain onto the 2D yard pane.
     * So it stays down until the returned call: the scene makes it once the
     * editor has opened (it is down for the editor anyway) or did not.
     */
    holdForEditor(): () => void {
        this.editorFirst.set(true);
        return () => this.editorFirst.set(false);
    }

    /** Called after the room has published its frame; never for the yard (a slot's view is not the yard). */
    enterRoom(): void {
        if (this.pendingCarry !== null) {
            this.visitRenderer.set(this.pendingCarry);
            this.pendingCarry = null;
        }
        this.capable.set(this.device() === null);
        this.inside.set(true);
        if (!this.noticed && untracked(this.modes.room)) this.interrupted.set(true);
        this.noticed = true;
    }

    /**
     * Await disposal and loop restoration before handing off the room scene.
     * `endVisit` is the way OUT of the house: the choice carried in through
     * the door goes with it. A door between rooms keeps it. The notice goes
     * with the room; a failure's hold (`held`) does not.
     */
    leaveRoom(endVisit = false): Promise<void> {
        this.editorFirst.set(false);
        if (endVisit) {
            this.visitRenderer.set(null);
            this.pendingCarry = null;
            this.noticed = false;
        }
        this.inside.set(false);
        this.interrupted.set(false);
        return this.close();
    }

    /**
     * The room is in 2D though this device could draw it in 3D: its 3D
     * failed. What puts the dock's "3D view" on screen, so nobody is left in
     * 2D without a way out of it (owner 2026-12-21).
     */
    readonly offered = computed(() =>
        this.standing() && !this.shows() && !this.isOpen());

    /** J / L3 in the room, the dock's "3D view" and the notice's button: try 3D again. */
    to3d(): void {
        if (!untracked(this.offered)) return;
        this.visitRenderer.set(null);
        this.preference.setRenderer('3d');
        this.recover();
    }

    /**
     * The player asked for the room's 3D themselves (the editor's "3D
     * view"): a failure's hold is lifted and the notice goes.
     */
    retry(): void {
        this.recover();
    }

    /**
     * The room's 3D failed (`View3dFailure`): the view closes and Phaser
     * draws the 2D room, which is 2D-only now (the default room, nothing
     * customizable: `View2dOnlyService.room`), one notice says so, and the room stays 2D for the
     * session until the player tries again (`to3d`). A second report of the same failure (the view's
     * own, after the deadline's) changes nothing.
     */
    fail(reason: View3dFailure): void {
        if (!untracked(this._held)) {
            console.warn(`[Home3D] 3D view failed (${reason}); the room stays 2D this session`);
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

    /** The notice's button: the notice goes, the room stays 2D, nothing is stored. */
    dismissInterruption(): void {
        this.interrupted.set(false);
    }

    private recover(): void {
        this._held.set(false);
        this.interrupted.set(false);
    }
}
