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
    readonly interrupted = signal(false);

    constructor() {
        super();
        effect(() => {
            const room = this.editor.room();
            const show = !!room && !isOutdoorRoom(room) && this.inside() && this.capable() && this.overlay.enabled()
                && this.preference.renderer() === '3d' && !this.editor.open()
                && !this.overlay.isOpen() && !this.interrupted();
            untracked(() => {
                if (show && !this.isOpen()) void this.open();
                else if (!show && this.isOpen()) void this.close();
            });
        });
    }

    /** Called after the room has published its frame; never for the yard. */
    enterRoom(): void {
        this.capable.set(this.device() === null);
        this.interrupted.set(false);
        this.inside.set(true);
    }

    /** Await disposal and loop restoration before handing off the room scene. */
    leaveRoom(): Promise<void> {
        this.inside.set(false);
        this.interrupted.set(false);
        return this.close();
    }

    toggle(): void {
        if (!this.inside() || !this.capable() || !this.overlay.enabled() || this.editor.open()) return;
        this.interrupted.set(false);
        this.preference.setRenderer(this.preference.renderer() === '3d' ? '2d' : '3d');
    }

    to2d(): void {
        this.preference.setRenderer('2d');
        this.interrupted.set(false);
        void this.close();
    }

    contextLost(): void {
        this.preference.setRenderer('2d');
        this.interrupted.set(true);
        void this.close();
    }
}
