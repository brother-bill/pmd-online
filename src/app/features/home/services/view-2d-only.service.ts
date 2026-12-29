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

/** Where a player's choice of the simple camp is kept: per device, as the video settings are, and never in the save. */
export const SIMPLE_CAMP_STORAGE_KEY = 'pmd:simple-camp';

function storedSimple(): boolean {
    try {
        return localStorage.getItem(SIMPLE_CAMP_STORAGE_KEY) === '1';
    } catch {
        /* Storage blocked: 3D, until the player says otherwise this session. */
        return false;
    }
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
 * **The simple camp by choice** (owner 2026-12-29, player report "a bit
 * laggy … I personally miss the 2D option"): Settings → Video offers the
 * same mode to everyone (`choose`). It is both surfaces at once, it is no
 * failure (no notice, nothing to report), and going back is the same switch,
 * or the camp's "3D view".
 *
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
    private readonly _simple = signal(storedSimple());
    /** The player chose the simple camp on this device. */
    readonly simple = this._simple.asReadonly();
    /** The camp's 3D cannot be had now, whatever the player chose: what the notice is about. */
    readonly campForced = computed(() => view2dOnly(this.cannot(), this.campHeld()));
    /** The same of the room's. */
    readonly roomForced = computed(() => view2dOnly(this.cannot(), this.roomHeld()));
    /** The camp (the outdoor plot, its yard, a visited camp) is drawn as the one default camp. */
    readonly camp = computed(() => this._simple() || this.campForced());
    /** The room (a tent, a cabin) is drawn as the default room. */
    readonly room = computed(() => this._simple() || this.roomForced());
    /** Nothing is customizable: either surface is 2D-only. */
    readonly locked = computed(() => this.camp() || this.room());

    /** Settings → Video: the simple camp, or 3D again. A failure of this session is forgiven with it: the player asks for 3D anew. */
    choose(simple: boolean): void {
        this._simple.set(simple);
        if (!simple) {
            this.campHeld.set(false);
            this.roomHeld.set(false);
        }
        try {
            if (simple) localStorage.setItem(SIMPLE_CAMP_STORAGE_KEY, '1');
            else localStorage.removeItem(SIMPLE_CAMP_STORAGE_KEY);
        } catch {
            /* Storage full or blocked: the choice lasts for this session. */
        }
    }

    /** The device cannot draw 3D at all (no retry to offer). */
    cannotDraw(): boolean {
        return this.cannot();
    }
}
