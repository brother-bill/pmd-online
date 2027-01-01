import { Injectable, computed, inject, signal } from '@angular/core';
import { DungeonTurnStore } from '../../lib/turn-system';

/**
 * Whether the dungeon HUD's arrange mode is up (doc 116 §7). The HUD draws it
 * (`HudArrangeModeComponent`) and shows the pieces it moves open while it is.
 * Only the Dev tools hub opens it until doc 116's step 5.
 */
@Injectable({ providedIn: 'root' })
export class HudArrangeService {
    private readonly store = inject(DungeonTurnStore);
    private readonly asked = signal(false);

    /** A floor going down or a scripted scene takes the mode off the screen. */
    readonly on = computed(() => this.asked() && this.ready());

    /** False off a floor, and during a scene. */
    open(): boolean {
        this.asked.set(this.ready());
        return this.asked();
    }

    close(): void {
        this.asked.set(false);
    }

    private ready(): boolean {
        return this.store.dungeonActive() && !this.store.cutsceneActive();
    }
}
