import { Injectable, effect, inject, signal, untracked } from '@angular/core';

import { isOutdoorRoom } from '../../../shared/lib/home/yard-ground';
import { FullViewHost } from '../full-view/full-view-host';
import { HOME_3D_DEVICE } from './home-3d-capability';
import { Home3dOverlayService } from './home-3d-overlay.service';
import { HomeEditorStore } from './home-editor.store';
import { HomeRendererPreferenceService } from './home-renderer-preference.service';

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

    constructor() {
        super();
        effect(() => {
            // The room the scene is drawing, not the editor's: for a visitor
            // that is the host's room, never their own (doc 58 §1.6). The
            // yard stays 2D; a friend-plot slot's view is yard-shaped, and is
            // the one outdoor room walk mode draws (read-only, doc 22 §6.4).
            const room = this.overlay.sceneRoom();
            const indoorsOrLot = !!room && (!isOutdoorRoom(room) || this.overlay.sceneLot() !== null);
            const show = indoorsOrLot && this.inside() && this.capable() && this.overlay.enabled()
                && this.preference.renderer() === '3d' && !this.editor.open()
                && !this.overlay.isOpen() && !this.lost();
            untracked(() => {
                if (show && !this.isOpen()) void this.open();
                else if (!show && this.isOpen()) void this.close();
            });
        });
    }

    /** Called after the room has published its frame; never for the yard (a slot's view is not the yard). */
    enterRoom(): void {
        this.capable.set(this.device() === null);
        this.recover();
        this.inside.set(true);
    }

    /** Await disposal and loop restoration before handing off the room scene. */
    leaveRoom(): Promise<void> {
        this.inside.set(false);
        this.recover();
        return this.close();
    }

    /** J / L3 in the room: to the OTHER view than the one on screen, stored. After a lost context that is 3D. */
    toggle(): void {
        if (!this.inside() || !this.capable() || !this.overlay.enabled() || this.editor.open()) return;
        const showing3d = this.preference.renderer() === '3d' && !this.lost();
        this.recover();
        this.preference.setRenderer(showing3d ? '2d' : '3d');
    }

    /** The walk chip's "2D view": an explicit choice, so it is stored. */
    to2d(): void {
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
