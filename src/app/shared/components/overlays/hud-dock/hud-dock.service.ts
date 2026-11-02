import { Injectable, computed, signal } from '@angular/core';
import type { Signal, TemplateRef } from '@angular/core';

/** One registered dock item: a template rendered by `app-hud-dock`. */
export interface HudDockEntry {
    /** Registration order, the tie-break between two equal `order`s. */
    readonly id: number;
    readonly template: TemplateRef<unknown>;
    /** Lower is nearer the corner; the lowest is the corner item. */
    readonly order: Signal<number>;
}

/**
 * The custom property `app-hud-dock` publishes on `#game-container`: how far,
 * in real CSS px, the dock reaches into the game view from the edge it is
 * anchored to (its inset from that edge plus its own height). 0 when the dock
 * is empty or sits outside the canvas box (a portrait phone docks it under
 * the canvas strip).
 *
 * Screen px, because the dock is screen space. A design-space panel (inside
 * `.overlay-wrapper`, which is scaled by `--ui-scale`) reserves it as
 * `calc(var(--hud-dock-block-size, 0px) / var(--ui-scale, 1))`.
 */
export const HUD_DOCK_BLOCK_SIZE_VAR = '--hud-dock-block-size';

/**
 * The bottom-right HUD dock's registry (#3112).
 *
 * The chat pill, the house's Decorate/Residents buttons and the 3D walk
 * view's "2D view" button each used to place themselves in the same corner,
 * by three different rules in three different coordinate spaces, and they
 * overlapped. Now each declares its button where its logic lives, with
 * `<ng-template appHudDockItem [dockOrder]="n">`, and the ONE dock mounted
 * in `phaser-game.component.html` lays them out.
 *
 * Orders in use, so a new item picks a free slot rather than guessing:
 * 0 the chat's resting form (the corner), 10 the 3D walk views' toggle —
 * the room's "2D view" (`Home3dWalkHostComponent`), or the camp's "2D view"
 * and, in 2D, its "3D view (preview)" (`Camp3dWalkHostComponent`); a room
 * and its camp are never up at once — 20 the house's Decorate, 21 its
 * Residents.
 */
@Injectable({ providedIn: 'root' })
export class HudDockService {
    private nextId = 0;
    private readonly entries = signal<readonly HudDockEntry[]>([]);

    /** Corner first: ascending `order`, then registration order. */
    readonly items = computed(() =>
        [...this.entries()].sort((a, b) => a.order() - b.order() || a.id - b.id),
    );

    /** What `HUD_DOCK_BLOCK_SIZE_VAR` holds, for a reader in TypeScript. */
    readonly blockSize = signal(0);

    /** Adds `template` to the dock; the returned function takes it out again. */
    register(template: TemplateRef<unknown>, order: Signal<number>): () => void {
        const entry: HudDockEntry = { id: this.nextId++, template, order };
        this.entries.update(list => [...list, entry]);
        return () => this.entries.update(list => list.filter(item => item !== entry));
    }
}
