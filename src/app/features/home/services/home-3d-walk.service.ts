import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';

import { isOutdoorRoom } from '../../../shared/lib/home-draw/yard-ground';
import { FullViewHost } from '../../../core/services/full-view/full-view-host';
import { VIEW_3D_DEADLINE_TIMER, VIEW_3D_MOUNT_DEADLINE_MS, View3dMountDeadline, type View3dFailure } from './view-3d-fallback';
import { HOME_3D_DEVICE } from './home-3d-capability';
import { Home3dOverlayService } from './home-3d-overlay.service';
import { HomeEditorStore } from './home-editor.store';
import { HomeRendererPreferenceService, type HomeRenderer } from './home-renderer-preference.service';
import { View3dHandoverService } from './view-3d-handover.service';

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
 * draw it is never sent round a loop of failing mounts. Only the player's
 * own toggle (J / L3, the editor's "3D view") or a reload tries again.
 * Nothing is stored: a failure is not a choice.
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
    private readonly _held = signal(false);
    /**
     * The room's 3D failed this session: walk mode and the editor's 3D stay
     * down until the player toggles or the page reloads.
     */
    readonly held = this._held.asReadonly();
    /** The one fallback notice is up (`fail`), until dismissed or the room is left. */
    readonly interrupted = signal(false);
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
     * (`carryThroughDoor`), else the stored preference (3D by default). A
     * player walking the camp in 3D walks into the room in 3D, whatever an
     * older press stored for the room (owner 2026-11-04: "it switches from
     * 3d to 2d"); a press of the toggle in here is a new choice, and wins.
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
     * out (`leaveRoom(true)`) or by the toggle. Nothing is stored.
     */
    carryThroughDoor(renderer: HomeRenderer): void {
        this.pendingCarry = renderer;
    }

    private shows(): boolean {
        // The room the scene is drawing, not the editor's: for a visitor
        // that is the host's room, never their own (doc 58 §1.6). The yard
        // stays 2D; a friend-plot slot's view is yard-shaped, and is the one
        // outdoor room walk mode draws (read-only, doc 22 §6.4). A tent is a
        // room (tier 0, `tentRoom()`): it walks in 3D like a cabin.
        const room = this.overlay.sceneRoom();
        const indoorsOrLot = !!room && (!isOutdoorRoom(room) || this.overlay.sceneLot() !== null);
        return indoorsOrLot && this.inside() && this.capable() && this.overlay.enabled()
            && this.renderer() === '3d' && !this.editor.open()
            && !this.overlay.isOpen() && !this._held() && !this.editorFirst();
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
        }
        this.inside.set(false);
        this.interrupted.set(false);
        return this.close();
    }

    /** J / L3 in the room: to the OTHER view than the one on screen, stored. After a failure that is 3D, tried again. */
    toggle(): void {
        if (!this.inside() || !this.capable() || !this.overlay.enabled() || this.editor.open()) return;
        const showing3d = this.renderer() === '3d' && !this._held();
        this.recover();
        this.visitRenderer.set(null);
        this.preference.setRenderer(showing3d ? '2d' : '3d');
    }

    /**
     * The player asked for the room's 3D themselves (the editor's "3D
     * view"): a failure's hold is lifted and the notice goes.
     */
    retry(): void {
        this.recover();
    }

    /**
     * The editor's own toggle stored a choice (its "3D view", or the docked
     * surface's "2D view"): like J here, a press in the room is a new
     * choice and wins over the one carried in through the door, so walk
     * mode after the editor and the next editor both follow it.
     */
    chose(): void {
        this.visitRenderer.set(null);
    }

    /** The walk chip's "2D view": an explicit choice, so it is stored. */
    to2d(): void {
        this.visitRenderer.set(null);
        this.preference.setRenderer('2d');
        this.recover();
        void this.close();
    }

    /**
     * The room's 3D failed (`View3dFailure`): the view closes and Phaser
     * draws the 2D room, one notice says so, and the room stays 2D for the
     * session until the player toggles (`held`). Nothing is stored (doc 56
     * section 4): a backgrounded phone tab or a stale deploy is not a
     * choice, and storing 2D here turned walk mode and the 3D editor off on
     * that device for good. A second report of the same failure (the view's
     * own, after the deadline's) changes nothing.
     */
    fail(reason: View3dFailure): void {
        if (!untracked(this._held)) {
            console.warn(`[Home3D] 3D view failed (${reason}); the room stays 2D this session`);
            this._held.set(true);
            this.interrupted.set(true);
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
