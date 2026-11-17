import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';

import { isOutdoorRoom } from '../../../shared/lib/home-draw/yard-ground';
import { FullViewHost } from '../../../core/services/full-view/full-view-host';
import { HOME_3D_DEVICE } from './home-3d-capability';
import { Home3dOverlayService } from './home-3d-overlay.service';
import { HomeEditorStore } from './home-editor.store';
import { HomeRendererPreferenceService, type HomeRenderer } from './home-renderer-preference.service';

/** Non-modal room renderer. The scene still owns every movement and verb. */
@Injectable({ providedIn: 'root' })
export class Home3dWalkService extends FullViewHost {
    private readonly editor = inject(HomeEditorStore);
    private readonly overlay = inject(Home3dOverlayService);
    private readonly preference = inject(HomeRendererPreferenceService);
    private readonly device = inject(HOME_3D_DEVICE);
    private readonly inside = signal(false);
    private readonly capable = signal(false);
    /** A lost context keeps walk mode closed for the rest of this room visit. */
    private readonly lost = signal(false);
    /** The lost-context alert is up. */
    readonly interrupted = signal(false);
    /** The renderer carried in through the door for this visit, or null to follow the preference. */
    private readonly visitRenderer = signal<HomeRenderer | null>(null);
    /** Carried by a door that has not reached `enterRoom` yet. */
    private pendingCarry: HomeRenderer | null = null;

    constructor() {
        super();
        effect(() => {
            const show = this.shows();
            untracked(() => {
                if (show && !this.isOpen()) void this.open();
                else if (!show && this.isOpen()) void this.close();
            });
        });
    }

    /**
     * The renderer this visit shows: a choice carried in through the door
     * (`carryThroughDoor`), else the stored preference (3D by default). A
     * player walking the camp in 3D walks into the room in 3D, whatever an
     * older press stored for the room (owner 2026-11-04: "it switches from
     * 3d to 2d"); a press of the toggle in here is a new choice, and wins.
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
            && !this.overlay.isOpen() && !this.lost();
    }

    /** Called after the room has published its frame; never for the yard (a slot's view is not the yard). */
    enterRoom(): void {
        if (this.pendingCarry !== null) {
            this.visitRenderer.set(this.pendingCarry);
            this.pendingCarry = null;
        }
        this.capable.set(this.device() === null);
        this.recover();
        this.inside.set(true);
    }

    /**
     * Await disposal and loop restoration before handing off the room scene.
     * `endVisit` is the way OUT of the house: the choice carried in through
     * the door goes with it. A door between rooms keeps it.
     */
    leaveRoom(endVisit = false): Promise<void> {
        if (endVisit) {
            this.visitRenderer.set(null);
            this.pendingCarry = null;
        }
        this.inside.set(false);
        this.recover();
        return this.close();
    }

    /** J / L3 in the room: to the OTHER view than the one on screen, stored. After a lost context that is 3D. */
    toggle(): void {
        if (!this.inside() || !this.capable() || !this.overlay.enabled() || this.editor.open()) return;
        const showing3d = this.renderer() === '3d' && !this.lost();
        this.recover();
        this.visitRenderer.set(null);
        this.preference.setRenderer(showing3d ? '2d' : '3d');
    }

    /** The walk chip's "2D view": an explicit choice, so it is stored. */
    to2d(): void {
        this.visitRenderer.set(null);
        this.preference.setRenderer('2d');
        this.recover();
        void this.close();
    }

    /**
     * The device lost the context. Walk mode stays closed until the player
     * leaves the room or presses the toggle, and nothing is stored (doc 56
     * section 4): a backgrounded phone tab is not a choice, and storing 2D
     * here turned walk mode and the 3D editor off on that device for good.
     */
    contextLost(): void {
        this.lost.set(true);
        this.interrupted.set(true);
        void this.close();
    }

    /** The alert's button: the alert goes, the room stays 2D for this visit, nothing is stored. */
    dismissInterruption(): void {
        this.interrupted.set(false);
    }

    private recover(): void {
        this.lost.set(false);
        this.interrupted.set(false);
    }
}
