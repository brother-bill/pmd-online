import { DestroyRef, Injectable, computed, inject } from '@angular/core';
import { MediaMatcher } from '@angular/cdk/layout';
import { UI_PHONE_LAYOUT_QUERY } from '../../../shared/config/ui-scale.config';
import { trackMediaQuery } from '../../../shared/components/hover-detail/pmd-pointer-media.service';
import { DungeonTurnStore } from '../../../shared/lib/dungeon/turn-system';

/**
 * Is this screen a phone (`UI_PHONE_LAYOUT_QUERY`), and what folds away on
 * one while a dungeon scene is scripted?
 *
 * One service, read by everything the boss scene's picture is made of: the
 * story box picks its compact layout from `phone`, the dungeon HUD folds its
 * corners on `hudFolded`, and the scene's camera (`BossSceneCamera`) frames
 * around exactly what those two leave on screen. Reading one signal is what
 * keeps the three from disagreeing for a frame — the camera never waits on
 * the HUD's fade to measure a corner that is going away.
 *
 * Through `MediaMatcher`, so a spec says "this is a phone" with
 * `FakeMediaMatcher` instead of stubbing `window.matchMedia`.
 */
@Injectable({ providedIn: 'root' })
export class PhoneLayoutService {
    private readonly store = inject(DungeonTurnStore);

    /** The screen is a phone, either way up (or a window that small). */
    readonly phone = trackMediaQuery(inject(MediaMatcher), inject(DestroyRef), UI_PHONE_LAYOUT_QUERY);

    /**
     * The dungeon HUD's corners (status panel, minimap, party rail) are
     * folded away: a phone, on a floor, during a scripted scene. On a phone
     * they cover half the canvas's height at their legibility floor, and
     * nothing in them is any use while the scene holds the input.
     */
    readonly hudFolded = computed(
        () => this.phone() && this.store.dungeonActive() && this.store.cutsceneActive(),
    );
}
