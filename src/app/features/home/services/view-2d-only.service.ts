import { Injectable, InjectionToken, computed, inject, signal, type Provider } from '@angular/core';

import type { RoomLayout } from '../../../shared/lib/home-layout/placement';
import { HOME_3D_DEVICE } from './home-3d-capability';

/**
 * Can this device NOT draw the home's 3D views at all? A token so the unit
 * suite, whose jsdom has no WebGL, plays like a device that can: its default
 * says "it can". The app provides the real answer once
 * (`provideHome2dOnlyDevice`, in `app.config.ts`), off `HOME_3D_DEVICE`.
 */
export const HOME_DEVICE_CANNOT_DRAW_3D = new InjectionToken<() => boolean>('HOME_DEVICE_CANNOT_DRAW_3D', {
    providedIn: 'root',
    factory: () => () => false,
});

/**
 * The app's answer to `HOME_DEVICE_CANNOT_DRAW_3D`: `HOME_3D_DEVICE` asked
 * once, on first read (it makes a trial WebGL context), and kept for the page.
 */
export function provideHome2dOnlyDevice(): Provider {
    return {
        provide: HOME_DEVICE_CANNOT_DRAW_3D,
        useFactory: () => {
            const device = inject(HOME_3D_DEVICE);
            let cannot: boolean | undefined;
            return () => (cannot ??= device() !== null);
        },
    };
}

/**
 * THE rule of 2D-only mode (owner 2026-12-21: "if a person's device can't
 * handle the 3D part of our game, we just have a single default 2D base
 * camp that they can't customize"): a surface is 2D-only when the device
 * cannot draw 3D at all, or when that surface's 3D failed this session (the
 * walk service's `held`). The 3D furniture has no 2D art, so 2D cannot show
 * a player's real camp or room.
 */
export function view2dOnly(cannotDraw: boolean, held: boolean): boolean {
    return cannotDraw || held;
}

/**
 * The default room of the same size (`view2dOnly`): nothing placed, no
 * wallpaper, no floor. What the 2D view draws in place of a room or a yard;
 * never written anywhere, so the save keeps every piece.
 */
export function plainRoom(room: RoomLayout): RoomLayout {
    return { id: room.id, w: room.w, h: room.h, placed: [] };
}

/**
 * 2D-only mode, in one place (`view2dOnly`), for every reader: the plot
 * scene (the default camp, no pieces, no picker), the editor store (no
 * Decorate), the walk hosts (the notice) and the town's ground rows.
 *
 * A leaf on purpose: the walk services keep their failure holds HERE
 * (`campHeld`, `roomHeld`), so the editor store can read the mode without
 * importing the walk services, which import the store.
 *
 * Only what is drawn and offered changes. Nothing here writes the save.
 */
@Injectable({ providedIn: 'root' })
export class View2dOnlyService {
    private readonly cannot = inject(HOME_DEVICE_CANNOT_DRAW_3D);
    /** The camp's 3D failed this session (`Camp3dWalkService.held`). */
    readonly campHeld = signal(false);
    /** The room's 3D failed this session (`Home3dWalkService.held`). */
    readonly roomHeld = signal(false);
    /** The camp (the outdoor plot, its yard, a visited camp) is drawn as the one default camp. */
    readonly camp = computed(() => view2dOnly(this.cannot(), this.campHeld()));
    /** The room (a tent, a cabin, a slot's view) is drawn as the default room. */
    readonly room = computed(() => view2dOnly(this.cannot(), this.roomHeld()));
    /** Nothing is customizable: either surface is 2D-only. */
    readonly locked = computed(() => this.camp() || this.room());

    /** The device cannot draw 3D at all (no retry to offer). */
    cannotDraw(): boolean {
        return this.cannot();
    }
}
